import io
import os
import json
import math
import re
import base64
from pathlib import Path

import fitz  # PyMuPDF
from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, Header, Request, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

import clientinfo
import mailer
import pdf_tools
import users

app = FastAPI(title="PDFMitro API", version="1.0.0")

# Largest request body accepted, so one oversized upload cannot exhaust the server's memory.
MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "100"))


class UploadLimit:
    """Turn away requests whose declared size is over the limit, before reading any of the body."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            length = dict(scope["headers"]).get(b"content-length", b"")
            if length.isdigit() and int(length) > MAX_UPLOAD_MB * 1024 * 1024:
                response = JSONResponse(
                    status_code=413,
                    content={"detail": f"That upload is too large. The limit is {MAX_UPLOAD_MB} MB in total."},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


# Added before CORS so that CORS wraps it and the browser can read the error message.
app.add_middleware(UploadLimit)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Convert-Note"],  # short message some conversions send with the file
)

TEMP_DIR = Path("temp")
TEMP_DIR.mkdir(exist_ok=True)

# Saved signatures live in data/signatures/<user id>/, one folder per account,
# next to data/users.xlsx. They are only ever served through the API below,
# to the logged-in user who owns them.
SIGNATURE_DIR = Path(os.environ.get("SIGNATURE_DIR", users.DATA_DIR / "signatures"))
SIGNATURE_DIR.mkdir(parents=True, exist_ok=True)

SIGNATURE_EXTS = {"png", "jpg", "jpeg"}  # PyMuPDF cannot read WebP
SIGNATURE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _-]{0,49}$")


# ── Static signature settings (same values as the Colab script) ──────────────
SIG_WIDTH  = 90    # points
SIG_HEIGHT = 40    # points
MARGIN_X   = 20    # points: from left
MARGIN_Y   = 20    # points: from bottom


def default_signature_rect(page: "fitz.Page") -> "fitz.Rect":
    """Where the signature goes by default (same maths as the Colab script)."""
    page_height = page.rect.height
    return fitz.Rect(
        MARGIN_X,
        page_height - SIG_HEIGHT - MARGIN_Y,
        MARGIN_X + SIG_WIDTH,
        page_height - MARGIN_Y,
    )


MIN_SIG_WIDTH = 15  # points; smallest size a user can shrink the signature to


def place_signature_at(
    page: "fitz.Page",
    x: float,
    y: float,
    signature: bytes,
    width: float = SIG_WIDTH,
    height: float = SIG_HEIGHT,
) -> None:
    """
    Put the signature in the box (x, y, width, height), measured in points on
    the page as it is displayed (origin top-left, page rotation applied).
    """
    view = page.rect  # displayed page size
    # Keep the box's proportions while fitting it between the minimum and the page size
    scale = min(1.0, view.width / width, view.height / height)
    scale = max(scale, MIN_SIG_WIDTH / width)
    width, height = width * scale, height * scale
    x = min(max(x, 0), max(view.width - width, 0))
    y = min(max(y, 0), max(view.height - height, 0))
    visible = fitz.Rect(x, y, x + width, y + height)
    # insert_image works in unrotated page space; convert, and turn the
    # image with the page so it still reads upright on rotated pages.
    page.insert_image(visible * page.derotation_matrix, stream=signature, rotate=page.rotation)  # pyrefly: ignore[missing-attribute]  (PyMuPDF adds this method at import time)


def add_signature_to_pdf(
    input_pdf: bytes,
    signature: bytes,
    positions: dict[int, tuple[float, float, float, float]] | None = None,
) -> bytes:
    """
    Stamp the signature image on the bottom-left corner of every page.

    Same logic as the Colab script; the only difference is that the PDF and
    the signature arrive as bytes (uploads) instead of file paths.

    `positions` optionally maps a zero-based page index to a custom
    (x, y, width, height) chosen by the user; every other page is signed
    exactly as before.
    """
    positions = positions or {}
    # Open the PDF
    doc = fitz.open(stream=input_pdf, filetype="pdf")

    # Signature image size
    sig_width = SIG_WIDTH
    sig_height = SIG_HEIGHT

    for page in doc:
        # User moved the signature on this page
        if page.number in positions:
            x, y, w, h = positions[page.number]
            place_signature_at(page, x, y, signature, w, h)
            continue

        # Get page dimensions
        page_height = page.rect.height

        # Position: bottom-left corner (with margin)
        margin_x = MARGIN_X
        margin_y = MARGIN_Y

        # Define rectangle where image will be placed
        rect = fitz.Rect(
            margin_x,
            page_height - sig_height - margin_y,
            margin_x + sig_width,
            page_height - margin_y,
        )

        # Insert image
        page.insert_image(rect, stream=signature)

    # Save output
    output_buffer = io.BytesIO()
    doc.save(output_buffer)
    doc.close()
    return output_buffer.getvalue()


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "message": "PDFMitro API is running",
        "signature_settings": {
            "sig_width":  SIG_WIDTH,
            "sig_height": SIG_HEIGHT,
            "margin_x":   MARGIN_X,
            "margin_y":   MARGIN_Y,
            "position":   "bottom-left",
        },
    }



# Plain (non-async) endpoints: FastAPI runs them in worker threads, so signing or
# rendering a large PDF does not hold up everyone else's requests.
@app.post("/sign-pdf")
def sign_pdf(
    pdf: UploadFile = File(..., description="Input PDF file"),
    signature: UploadFile = File(..., description="Signature image (PNG/JPG)"),
    positions: str = Form(
        "{}",
        description='Optional per-page boxes, e.g. {"3": {"x": 400, "y": 700, "w": 120, "h": 53}} '
        "(zero-based page index; points from the top-left of the displayed page; "
        "w/h default to the standard signature size)",
    ),
):
    """Accept a PDF and a signature image, stamp every page, return signed PDF."""
    try:
        raw = json.loads(positions or "{}")
        page_positions = {
            int(k): (
                float(v["x"]),
                float(v["y"]),
                float(v.get("w", SIG_WIDTH)),
                float(v.get("h", SIG_HEIGHT)),
            )
            for k, v in raw.items()
        }
        if any(
            not all(math.isfinite(n) for n in box) or box[2] <= 0 or box[3] <= 0
            for box in page_positions.values()
        ):
            raise ValueError
    except (ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(status_code=400, detail="Invalid signature positions.")

    # Validate PDF
    if not pdf.filename or not pdf.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a PDF.")

    # Validate signature image
    sig_ext = (signature.filename or "").lower().rsplit(".", 1)[-1]
    if sig_ext not in {"png", "jpg", "jpeg", "webp", "gif", "tiff", "bmp"}:
        raise HTTPException(
            status_code=400,
            detail="Signature must be an image file (PNG, JPG, WEBP, etc.).",
        )

    pdf_bytes = pdf.file.read()
    signature_bytes = signature.file.read()

    try:
        signed_bytes = add_signature_to_pdf(pdf_bytes, signature_bytes, page_positions)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to sign PDF: {str(exc)}")

    safe_name = (pdf.filename or "document").replace(" ", "_").replace(".pdf", "")
    download_name = f"{safe_name}_signed.pdf"

    return StreamingResponse(
        io.BytesIO(signed_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{download_name}"'},
    )


@app.post("/preview-pdf")
def preview_pdf(
    pdf: UploadFile = File(..., description="PDF to preview"),
    page_number: int = Form(0, description="Zero-based page index to render"),
    dpi: int = Form(150, description="Render DPI"),
):
    """Render a single PDF page as a base64 PNG for preview."""
    pdf_bytes = pdf.file.read()

    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        total_pages = len(doc)
        if page_number >= total_pages:
            page_number = total_pages - 1
        page = doc[page_number]
        mat = fitz.Matrix(dpi / 72, dpi / 72)
        pix = page.get_pixmap(matrix=mat, alpha=False)
        png_bytes = pix.tobytes("png")
        page_width, page_height = page.rect.width, page.rect.height
        # Default signature spot, in displayed-page points
        default_rect = default_signature_rect(page) * page.rotation_matrix
        doc.close()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to render PDF: {str(exc)}")

    encoded = base64.b64encode(png_bytes).decode()
    return {
        "image": f"data:image/png;base64,{encoded}",
        "page": page_number,
        "total_pages": total_pages,
        "page_width": page_width,
        "page_height": page_height,
        "sig_width": SIG_WIDTH,
        "sig_height": SIG_HEIGHT,
        "default_x": default_rect.x0,
        "default_y": default_rect.y0,
    }


# ── Accounts ──────────────────────────────────────────────────────────────────
# Plain (non-async) endpoints: password hashing is slow on purpose, so it runs
# in a worker thread.
class RegisterBody(BaseModel):
    name: str
    email: str
    phone: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


class CheckBody(BaseModel):
    email: str = ""
    phone: str = ""


class VerifyBody(BaseModel):
    email: str
    code: str


class ResendBody(BaseModel):
    email: str


class ResetBody(BaseModel):
    email: str
    ticket: str
    password: str


def current_user(authorization: str | None = Header(None)) -> dict:
    """The logged-in user, from the "Authorization: Bearer <token>" header."""
    scheme, _, token = (authorization or "").partition(" ")
    user = users.user_from_token(token.strip()) if scheme.lower() == "bearer" else None
    if user is None:
        raise HTTPException(status_code=401, detail="Log in to use saved signatures.")
    return user


def _session(user: dict) -> dict:
    return {"token": users.make_token(user), "user": users.public(user)}


def _email_code(pending: dict, code: str) -> None:
    try:
        mailer.send_otp(pending["email"], pending["name"], code, users.OTP_MINUTES)
    except mailer.MailError as exc:
        print(f"Could not send verification email: {exc}")
        raise HTTPException(
            status_code=502,
            detail="We could not send the verification email. Check the address and try again.",
        )


def _code_sent(pending: dict) -> dict:
    return {
        "email": pending["email"],
        "expires_in": users.OTP_MINUTES * 60,
        "resend_in": users.OTP_RESEND_SECONDS,
    }


@app.post("/auth/register/check")
def check_registration(body: CheckBody):
    """Whether the email / phone number is already registered, so the form can say so before it is sent."""
    return users.taken(body.email, body.phone)


@app.post("/auth/register", status_code=202)
def register(body: RegisterBody):
    """Step 1: check the details and email a verification code. No account exists yet."""
    try:
        pending, code = users.start_registration(body.name, body.email, body.phone, body.password)
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    if code is not None:
        try:
            _email_code(pending, code)
        except HTTPException:
            users.cancel_registration(pending["email"])
            raise
    return _code_sent(pending)


@app.post("/auth/register/resend", status_code=202)
def resend_code(body: ResendBody):
    """Email a new code for a registration that is waiting to be verified."""
    try:
        pending, code = users.new_code(body.email)
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    _email_code(pending, code)
    return _code_sent(pending)


def _email_welcome(user: dict) -> None:
    try:
        mailer.send_welcome(user["email"], user["name"])
    except mailer.MailError as exc:
        # The account already exists; a missing welcome email must not undo that.
        print(f"Could not send welcome email: {exc}")


@app.post("/auth/register/verify", status_code=201)
def verify_registration(body: VerifyBody, background: BackgroundTasks):
    """Step 2: the emailed code is correct, so create the account, log in, and email a welcome."""
    try:
        user = users.finish_registration(body.email, body.code)
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    background.add_task(_email_welcome, user)  # sent after the response, so sign-up is not kept waiting
    return _session(user)


@app.post("/auth/login")
def login(body: LoginBody):
    try:
        return _session(users.authenticate(body.email, body.password))
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))


# ── Forgotten password ────────────────────────────────────────────────────────
def _email_reset_code(user: dict, code: str) -> None:
    try:
        mailer.send_reset_code(user["email"], user["name"], code, users.OTP_MINUTES)
    except mailer.MailError as exc:
        print(f"Could not send password reset email: {exc}")


def _record_password_change(user: dict, ip: str, user_agent: str) -> None:
    """After a password change: note when and on what device, in the workbook and in an email to the owner."""
    when = clientinfo.now_ist()
    device = clientinfo.device_name(user_agent)
    try:
        users.log_password_change(user, when, device, ip)
    except users.UserError as exc:
        print(f"Could not log password change: {exc}")
    try:
        mailer.send_password_changed(user["email"], user["name"], when, device)
    except mailer.MailError as exc:
        print(f"Could not send password changed email: {exc}")


@app.post("/auth/password/forgot", status_code=202)
def forgot_password(body: ResendBody, background: BackgroundTasks):
    """Step 1 (and "resend"): email a code. The answer is the same whether or not the account exists."""
    try:
        user, code = users.start_reset(body.email)
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    if user and code:
        # After the response, so the time taken does not reveal that the account exists either
        background.add_task(_email_reset_code, user, code)
    return _code_sent({"email": body.email.strip().lower()})


@app.post("/auth/password/verify")
def verify_reset_code(body: VerifyBody):
    """Step 2: the emailed code is correct, so allow one password change."""
    try:
        return {"ticket": users.verify_reset(body.email, body.code)}
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))


@app.post("/auth/password/reset")
def reset_password(body: ResetBody, request: Request, background: BackgroundTasks):
    """Step 3: set the new password, then log the change and email a confirmation."""
    try:
        user = users.finish_reset(body.email, body.ticket, body.password)
    except users.UserError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    ip = clientinfo.client_ip(request.client.host if request.client else None, request.headers)
    # After the response, so writing the log and sending the email do not keep the user waiting
    background.add_task(_record_password_change, user, ip, request.headers.get("user-agent", ""))
    return {"status": "ok"}


@app.get("/auth/me")
def me(user: dict = Depends(current_user)):
    """Who the stored token belongs to (401 if it is no longer valid)."""
    return users.public(user)


# ── Saved signatures (one private set per account) ────────────────────────────
def _user_signature_dir(user: dict) -> Path:
    return SIGNATURE_DIR / user["id"]


def _saved_signature_files(user: dict) -> list[Path]:
    folder = _user_signature_dir(user)
    if not folder.is_dir():
        return []
    return [
        f for f in folder.iterdir()
        if f.is_file() and f.suffix.lower().lstrip(".") in SIGNATURE_EXTS
    ]


@app.get("/signatures")
def list_signatures(user: dict = Depends(current_user)):
    """List the logged-in user's saved signatures, newest first."""
    files = sorted(_saved_signature_files(user), key=lambda f: f.stat().st_mtime, reverse=True)
    return [{"name": f.stem, "filename": f.name} for f in files]


@app.get("/signatures/{filename}")
def get_signature(filename: str, user: dict = Depends(current_user)):
    """Return one of the logged-in user's saved signature images."""
    match = next((f for f in _saved_signature_files(user) if f.name == filename), None)
    if match is None:
        raise HTTPException(status_code=404, detail="Signature not found.")
    return FileResponse(match, headers={"Cache-Control": "private, no-cache"})


@app.post("/signatures", status_code=201)
def save_signature(
    name: str = Form(..., description="Signature name, unique within the account"),
    signature: UploadFile = File(..., description="Signature image (PNG/JPG)"),
    user: dict = Depends(current_user),
):
    """Store a new signature image in the logged-in user's account."""
    name = name.strip()
    if not SIGNATURE_NAME_RE.match(name):
        raise HTTPException(
            status_code=400,
            detail="Name must be 1-50 characters: letters, numbers, spaces, - or _.",
        )

    ext = (signature.filename or "").lower().rsplit(".", 1)[-1]
    if ext not in SIGNATURE_EXTS:
        raise HTTPException(status_code=400, detail="Signature must be a PNG or JPG image.")
    if ext == "jpeg":
        ext = "jpg"

    # Names are unique regardless of case or file extension.
    if any(f.stem.lower() == name.lower() for f in _saved_signature_files(user)):
        raise HTTPException(status_code=409, detail=f'A signature named "{name}" already exists.')

    data = signature.file.read()
    try:
        fitz.Pixmap(data)  # make sure it really is an image PyMuPDF can place
    except Exception:
        raise HTTPException(status_code=400, detail="The file is not a readable image.")

    folder = _user_signature_dir(user)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{name}.{ext}"
    try:
        with open(path, "xb") as fh:  # "x" never overwrites an existing file
            fh.write(data)
    except FileExistsError:
        raise HTTPException(status_code=409, detail=f'A signature named "{name}" already exists.')

    return {"name": name, "filename": path.name}


# ── PDF tools: merge, compress, convert ───────────────────────────────────────
# These are plain (non-async) endpoints so FastAPI runs them in a worker thread
# and a large document does not block other requests.
def _pdf_download(data: bytes, filename: str) -> StreamingResponse:
    return StreamingResponse(
        io.BytesIO(data),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _read_uploads(files: list[UploadFile]) -> list[tuple[str, bytes]]:
    return [(f.filename or "file", f.file.read()) for f in files]


@app.post("/pdf-info")
def pdf_info(files: list[UploadFile] = File(..., description="PDFs to inspect")):
    """Page count of each uploaded PDF, in the order sent (pages is null if unreadable)."""
    info = []
    for f in files:
        try:
            doc = fitz.open(stream=f.file.read(), filetype="pdf")
            info.append({"pages": None if doc.needs_pass else len(doc)})
            doc.close()
        except Exception:
            info.append({"pages": None})
    return info


@app.post("/merge-pdfs")
def merge_pdfs(files: list[UploadFile] = File(..., description="PDFs to join, in order")):
    """Join two or more PDFs into one, in the order they were sent."""
    if len(files) < 2:
        raise HTTPException(status_code=400, detail="Add at least two PDFs to merge.")
    if any(not (f.filename or "").lower().endswith(".pdf") for f in files):
        raise HTTPException(status_code=400, detail="Only PDF files can be merged.")
    try:
        merged = pdf_tools.merge_pdfs(_read_uploads(files))
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to merge PDFs: {exc}")
    return _pdf_download(merged, "merged.pdf")


@app.post("/page-thumbnails")
def page_thumbnails(pdf: UploadFile = File(..., description="PDF to draw small page pictures of")):
    """
    Stream one JSON object per line: first {"total": n}, then {"image": data URI or null}
    for each page, so pictures appear as they are drawn and the PDF is uploaded only once.
    """
    name = pdf.filename or "document.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a PDF.")
    try:
        total, images = pdf_tools.page_thumbnails(pdf.file.read(), name)
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read PDF: {exc}")

    def lines():
        yield json.dumps({"total": total}) + "\n"
        for image in images:
            yield json.dumps({"image": image}) + "\n"

    return StreamingResponse(
        lines(),
        media_type="application/x-ndjson",
        headers={"X-Accel-Buffering": "no"},  # nginx: pass each line on straight away
    )


@app.post("/reorder-pdf-pages")
def reorder_pdf_pages(
    pdf: UploadFile = File(..., description="PDF whose pages to rearrange"),
    order: str = Form(..., description="JSON list of every zero-based page index in its new order, e.g. [2, 0, 1]"),
):
    """Rearrange the pages of a PDF."""
    name = pdf.filename or "document.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a PDF.")
    try:
        pages = json.loads(order)
    except (ValueError, RecursionError):
        pages = None
    if not isinstance(pages, list) or any(type(n) is not int for n in pages):
        raise HTTPException(status_code=400, detail="Invalid page order.")
    try:
        result = pdf_tools.reorder_pages(pdf.file.read(), pages, name)
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to reorder pages: {exc}")
    return _pdf_download(result, "reordered.pdf")


@app.post("/compress-pdf-size")
def compress_pdf_size(
    pdf: UploadFile = File(..., description="PDF to make smaller"),
    level: str = Form("medium", description="low | medium | high"),
    target_bytes: int | None = Form(
        None,
        description="Optional size to aim for, in bytes. When given, `level` is ignored and the "
        "best quality that fits is used; if it cannot be reached, the smallest possible file is returned.",
    ),
):
    """Reduce a PDF's file size. Returns the original file if it cannot be made smaller."""
    name = pdf.filename or "document.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a PDF.")
    try:
        data = pdf.file.read()
        if target_bytes is not None:
            result = pdf_tools.compress_pdf_to_size(data, target_bytes, name)
        else:
            result = pdf_tools.compress_pdf(data, level, name)
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to compress PDF: {exc}")
    return _pdf_download(result, "compressed.pdf")


@app.get("/convert-to-pdf/formats")
def convert_formats():
    """File types the converter accepts, and whether office files get full-fidelity conversion."""
    return {
        "extensions": sorted(pdf_tools.CONVERTIBLE_EXTS),
        "office_converter": "libreoffice" if pdf_tools.find_libreoffice() else "basic",
    }


@app.post("/convert-to-pdf")
def convert_to_pdf(files: list[UploadFile] = File(..., description="Files to convert, in order")):
    """Convert images, text and office documents into a single PDF, in the order sent."""
    if not files:
        raise HTTPException(status_code=400, detail="Add at least one file to convert.")
    try:
        result = pdf_tools.convert_to_pdf(_read_uploads(files))
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to convert: {exc}")
    return _pdf_download(result, "converted.pdf")


@app.get("/convert-from-pdf/formats")
def convert_from_pdf_formats():
    """Which output formats this server can produce."""
    return pdf_tools.from_pdf_capabilities()


@app.post("/convert-from-pdf")
def convert_from_pdf(
    pdf: UploadFile = File(..., description="PDF to convert"),
    target: str = Form(..., description="jpg | docx | pptx | xlsx | pdfa"),
):
    """Convert a PDF to JPG images, Word, PowerPoint, Excel or PDF/A."""
    name = pdf.filename or "document.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a PDF.")
    try:
        data, ext, media_type, note = pdf_tools.convert_from_pdf(pdf.file.read(), target, name)
    except pdf_tools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to convert: {exc}")
    headers = {"Content-Disposition": f'attachment; filename="converted.{ext}"'}
    if note:
        headers["X-Convert-Note"] = note
    return StreamingResponse(io.BytesIO(data), media_type=media_type, headers=headers)
