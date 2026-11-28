import io
import os
import json
import math
import re
import base64
from pathlib import Path

import fitz  # PyMuPDF
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

import pdf_tools

app = FastAPI(title="PDF Signature API", version="1.0.0")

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

# Saved signatures live in frontend/public/signature.
# Locally that is resolved relative to this file; in Docker the folder is
# mounted into the container and SIGNATURE_DIR points at it.
SIGNATURE_DIR = Path(
    os.environ.get(
        "SIGNATURE_DIR",
        Path(__file__).resolve().parent.parent / "frontend" / "public" / "signature",
    )
)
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
    page.insert_image(visible * page.derotation_matrix, stream=signature, rotate=page.rotation)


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
        "message": "PDF Signature API is running",
        "signature_settings": {
            "sig_width":  SIG_WIDTH,
            "sig_height": SIG_HEIGHT,
            "margin_x":   MARGIN_X,
            "margin_y":   MARGIN_Y,
            "position":   "bottom-left",
        },
    }



@app.post("/sign-pdf")
async def sign_pdf(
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

    pdf_bytes = await pdf.read()
    signature_bytes = await signature.read()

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
async def preview_pdf(
    pdf: UploadFile = File(..., description="PDF to preview"),
    page_number: int = Form(0, description="Zero-based page index to render"),
    dpi: int = Form(150, description="Render DPI"),
):
    """Render a single PDF page as a base64 PNG for preview."""
    pdf_bytes = await pdf.read()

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


# ── Saved signatures ──────────────────────────────────────────────────────────
def _saved_signature_files() -> list[Path]:
    return [
        f for f in SIGNATURE_DIR.iterdir()
        if f.is_file() and f.suffix.lower().lstrip(".") in SIGNATURE_EXTS
    ]


@app.get("/signatures")
async def list_signatures():
    """List saved signatures, newest first."""
    files = sorted(_saved_signature_files(), key=lambda f: f.stat().st_mtime, reverse=True)
    return [{"name": f.stem, "filename": f.name} for f in files]


@app.get("/signatures/{filename}")
async def get_signature(filename: str):
    """Return one saved signature image."""
    match = next((f for f in _saved_signature_files() if f.name == filename), None)
    if match is None:
        raise HTTPException(status_code=404, detail="Signature not found.")
    return FileResponse(match, headers={"Cache-Control": "no-cache"})


@app.post("/signatures", status_code=201)
async def save_signature(
    name: str = Form(..., description="Unique signature name"),
    signature: UploadFile = File(..., description="Signature image (PNG/JPG)"),
):
    """Store a new signature image under a unique, user-chosen name."""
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
    if any(f.stem.lower() == name.lower() for f in _saved_signature_files()):
        raise HTTPException(status_code=409, detail=f'A signature named "{name}" already exists.')

    data = await signature.read()
    try:
        fitz.Pixmap(data)  # make sure it really is an image PyMuPDF can place
    except Exception:
        raise HTTPException(status_code=400, detail="The file is not a readable image.")

    path = SIGNATURE_DIR / f"{name}.{ext}"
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
