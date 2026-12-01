"""
PDF tools used by the API: merge, reorder pages, compress and convert.

Every function takes and returns bytes. Problems the user can fix (wrong file
type, password-protected PDF, ...) are raised as ToolError with a message that
is safe to show in the UI.
"""
import base64
import io
import re
import shutil
import subprocess
import tempfile
import threading
import zipfile
from collections.abc import Iterator
from pathlib import Path

import fitz  # PyMuPDF


class ToolError(ValueError):
    """A problem with the uploaded files, with a user-facing message."""


def _open_pdf(data: bytes, name: str) -> "fitz.Document":
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception:
        raise ToolError(f'"{name}" is not a readable PDF.')
    if doc.needs_pass:
        raise ToolError(f'"{name}" is password-protected. Remove the password first.')
    return doc


# ── Merge ─────────────────────────────────────────────────────────────────────
def merge_pdfs(files: list[tuple[str, bytes]]) -> bytes:
    """Join PDFs into one, in the order given."""
    out = fitz.open()
    for name, data in files:
        src = _open_pdf(data, name)
        out.insert_pdf(src)
        src.close()
    # garbage=3 merges resources (fonts, images) that the inputs share
    result = out.tobytes(garbage=3, deflate=True)
    out.close()
    return result


# ── Reorder pages ─────────────────────────────────────────────────────────────
THUMB_SIZE = 360  # pixels, longest side


def reorder_pages(data: bytes, order: list[int], name: str = "document.pdf") -> bytes:
    """Rearrange a PDF's pages. `order` lists every zero-based page index once, in the new order."""
    doc = _open_pdf(data, name)
    try:
        if sorted(order) != list(range(len(doc))):
            raise ToolError("The new order must list every page of the PDF exactly once.")
        # Rearranges the pages inside the document, so bookmarks, links and form fields are kept
        doc.select(order)
        return doc.tobytes(garbage=3, deflate=True)
    finally:
        doc.close()


def page_thumbnails(data: bytes, name: str = "document.pdf") -> tuple[int, Iterator[str | None]]:
    """
    Page count, and a generator of one small JPEG (data URI) per page.
    A page that cannot be drawn yields None. The file is checked before this returns.
    """
    doc = _open_pdf(data, name)
    total = len(doc)

    def render() -> Iterator[str | None]:
        try:
            for i in range(total):
                try:
                    page = doc[i]
                    scale = THUMB_SIZE / max(page.rect.width, page.rect.height, 1)
                    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csRGB, alpha=False)  # pyrefly: ignore[missing-attribute]  (PyMuPDF adds this method at import time)
                    image = "data:image/jpeg;base64," + base64.b64encode(pix.tobytes("jpeg", jpg_quality=75)).decode()
                except Exception:
                    image = None
                yield image
        finally:
            doc.close()

    return total, render()


# ── Compress ──────────────────────────────────────────────────────────────────
# level -> (max image resolution in DPI, JPEG quality); None = lossless only
COMPRESS_LEVELS: dict[str, tuple[int, int] | None] = {
    "low": None,
    "medium": (150, 70),
    "high": (96, 50),
}


def _shrink_images(doc: "fitz.Document", max_dpi: int, quality: int) -> None:
    """Downscale and re-encode photos/scans that are larger than they need to be."""
    # For each image: the page it is on, and the largest size it is displayed at (points)
    usage: dict[int, tuple["fitz.Page", float, float]] = {}
    skip: set[int] = set()
    for page in doc:
        for img in page.get_images(full=True):
            xref, smask, bpc = img[0], img[1], img[4]
            # Leave transparent images and 1-bit scans alone: JPEG would damage or bloat them
            if smask or bpc == 1:
                skip.add(xref)
                continue
            try:
                rects = page.get_image_rects(xref)
            except Exception:
                rects = []
            for r in rects:
                _, w, h = usage.get(xref, (page, 0.0, 0.0))
                usage[xref] = (page, max(w, r.width), max(h, r.height))

    for xref, (page, w_pt, h_pt) in usage.items():
        if xref in skip or w_pt <= 0 or h_pt <= 0:
            continue
        try:
            pix = fitz.Pixmap(doc, xref)
            if pix.alpha or pix.colorspace is None:
                continue
            if pix.colorspace.n >= 4:  # CMYK -> RGB
                pix = fitz.Pixmap(fitz.csRGB, pix)

            # Pixels needed to show the image at max_dpi at its largest displayed size
            scale = min(1.0, (w_pt / 72 * max_dpi) / pix.width, (h_pt / 72 * max_dpi) / pix.height)
            if scale < 0.9:
                pix = fitz.Pixmap(pix, max(int(pix.width * scale), 1), max(int(pix.height * scale), 1), None)

            new_data = pix.tobytes("jpeg", jpg_quality=quality)
            old_size = len(doc.xref_stream_raw(xref))  # pyrefly: ignore[bad-argument-type]
            if len(new_data) < old_size * 0.9:  # only when it is a real saving
                page.replace_image(xref, stream=new_data)  # pyrefly: ignore[missing-attribute]  (PyMuPDF adds this method at import time)
        except Exception:
            continue  # an image we can't process is simply left as it is


def compress_pdf(data: bytes, level: str = "medium", name: str = "document.pdf") -> bytes:
    """
    Make a PDF smaller.
      low    - lossless clean-up only (no visible change)
      medium - also reduces images to 150 DPI
      high   - reduces images to 96 DPI at lower quality
    Returns the original bytes when nothing smaller can be produced.
    """
    if level not in COMPRESS_LEVELS:
        raise ToolError("Unknown compression level.")
    result = _compress_with(data, COMPRESS_LEVELS[level], name)
    return result if len(result) < len(data) else data


def _compress_with(data: bytes, settings: tuple[int, int] | None, name: str) -> bytes:
    """One compression pass: optional image reduction, then a lossless clean-up."""
    doc = _open_pdf(data, name)
    if settings:
        _shrink_images(doc, *settings)
    result = doc.tobytes(garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1)
    doc.close()
    return result


# Image settings (max DPI, JPEG quality) from gentlest to strongest, for target-size compression
TARGET_LADDER: list[tuple[int, int]] = [
    (220, 85),
    (180, 78),
    (150, 70),
    (120, 62),
    (96, 50),
    (80, 42),
    (66, 34),
    (50, 26),
]


def compress_pdf_to_size(data: bytes, target_bytes: int, name: str = "document.pdf") -> bytes:
    """
    Compress to at most `target_bytes`, keeping the best quality that fits.
    If the target cannot be reached, returns the smallest version that could be made
    (the caller can compare its size with the target).
    """
    if target_bytes <= 0:
        raise ToolError("Enter a target size greater than zero.")
    if len(data) <= target_bytes:
        return data  # already small enough: leave it untouched

    # Lossless first: if that fits, nothing visible changes
    best = _compress_with(data, None, name)
    if len(best) <= target_bytes:
        return best

    # Binary search for the gentlest ladder step that fits (size shrinks as steps get stronger)
    lo, hi = 0, len(TARGET_LADDER) - 1
    fitting: bytes | None = None
    while lo <= hi:
        mid = (lo + hi) // 2
        out = _compress_with(data, TARGET_LADDER[mid], name)
        if len(out) < len(best):
            best = out
        if len(out) <= target_bytes:
            fitting = out
            hi = mid - 1  # fits: try a gentler step
        else:
            lo = mid + 1  # too big: go stronger
    if fitting is not None:
        return fitting

    # Target not reachable: make sure the strongest step was tried, return the smallest result
    strongest = _compress_with(data, TARGET_LADDER[-1], name)
    if len(strongest) < len(best):
        best = strongest
    return best if len(best) < len(data) else data


# ── Convert to PDF ────────────────────────────────────────────────────────────
IMAGE_EXTS = {"png", "jpg", "jpeg", "bmp", "gif", "tif", "tiff"}  # MuPDF cannot read WebP
MUPDF_EXTS = {"txt", "html", "htm", "svg", "xps", "epub"}  # opened directly by MuPDF
OFFICE_EXTS = {"docx", "xlsx", "pptx", "doc", "xls", "ppt", "odt", "ods", "odp", "rtf", "csv"}
MUPDF_OFFICE_EXTS = {"docx", "xlsx", "pptx"}  # basic built-in fallback without LibreOffice
CONVERTIBLE_EXTS = IMAGE_EXTS | MUPDF_EXTS | OFFICE_EXTS | {"pdf"}

A4_SHORT, A4_LONG = 595.0, 842.0


def find_libreoffice() -> str | None:
    for exe in ("soffice", "libreoffice"):
        path = shutil.which(exe)
        if path:
            return path
    for candidate in (
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _image_to_pdf(data: bytes, name: str) -> "fitz.Document":
    """One page per image, A4 width (or A4 length for landscape), height to match."""
    try:
        pix = fitz.Pixmap(data)
        w, h = pix.width, pix.height
    except Exception:
        raise ToolError(f'"{name}" is not a readable image.')
    page_w = A4_LONG if w > h else A4_SHORT
    doc = fitz.open()
    page = doc.new_page(width=page_w, height=page_w * h / w)  # pyrefly: ignore[missing-attribute]  (PyMuPDF adds this method at import time)
    page.insert_image(page.rect, stream=data)
    return doc


def _mupdf_to_pdf(data: bytes, ext: str, name: str) -> "fitz.Document":
    try:
        src = fitz.open(stream=data, filetype=ext)
        if src.is_reflowable:  # text / HTML / Word: lay out on A4 instead of MuPDF's small default page
            src.layout(width=A4_SHORT, height=A4_LONG, fontsize=11)
        pdf = fitz.open(stream=src.convert_to_pdf(), filetype="pdf")
        src.close()
    except Exception:
        raise ToolError(f'Could not convert "{name}".')
    if len(pdf) == 0:
        raise ToolError(f'"{name}" has no content to convert.')
    return pdf


# LibreOffice starts much faster with a settings profile it has used before, so all
# conversions share one profile. They are run one at a time: two LibreOffice
# processes cannot use the same profile at once.
_LO_PROFILE = Path(tempfile.gettempdir()) / "oxbow-pdf-tools-libreoffice-profile"
_LO_LOCK = threading.Lock()


def _safe_stem(name: str) -> str:
    """The file name without extension, reduced to characters that are safe on disk."""
    return re.sub(r"[^A-Za-z0-9._ -]", "_", name.rsplit(".", 1)[0]).strip(" .")[:80] or "document"


def _run_libreoffice(soffice: str, data: bytes, in_name: str, convert_to: str, out_ext: str,
                     infilter: str | None = None, label: str = "") -> bytes:
    """
    Convert one file with LibreOffice and return the output file's bytes.
    `in_name` is the temporary input file name (its extension tells LibreOffice the type).
    """
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / in_name
        src.write_bytes(data)
        out_dir = Path(tmp) / "out"  # separate folder: the output may have the same name as the input
        out_dir.mkdir()
        cmd = [soffice, f"-env:UserInstallation={_LO_PROFILE.as_uri()}", "--headless", "--norestore"]
        if infilter:
            cmd.append(f"--infilter={infilter}")
        cmd += ["--convert-to", convert_to, "--outdir", str(out_dir), str(src)]
        try:
            with _LO_LOCK:
                subprocess.run(cmd, check=True, timeout=300, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return (out_dir / f"{src.stem}.{out_ext}").read_bytes()
        except subprocess.TimeoutExpired:
            raise ToolError(f'Converting "{label or in_name}" took too long.')
        except Exception:
            raise ToolError(f'Could not convert "{label or in_name}".')


def _libreoffice_to_pdf(soffice: str, data: bytes, ext: str, name: str) -> "fitz.Document":
    # Keep the original file name (made safe): spreadsheets print it in their page header
    pdf_bytes = _run_libreoffice(soffice, data, f"{_safe_stem(name)}.{ext}", "pdf", "pdf", label=name)
    return fitz.open(stream=pdf_bytes, filetype="pdf")


def convert_to_pdf(files: list[tuple[str, bytes]]) -> bytes:
    """Convert images / text / office documents to PDF and join them, in order."""
    soffice = find_libreoffice()
    out = fitz.open()
    for name, data in files:
        ext = name.lower().rsplit(".", 1)[-1] if "." in name else ""
        if ext == "pdf":
            part = _open_pdf(data, name)
        elif ext in IMAGE_EXTS:
            part = _image_to_pdf(data, name)
        elif ext in MUPDF_EXTS:
            part = _mupdf_to_pdf(data, ext, name)
        elif ext in OFFICE_EXTS:
            if soffice:
                part = _libreoffice_to_pdf(soffice, data, ext, name)
            elif ext in MUPDF_OFFICE_EXTS:
                part = _mupdf_to_pdf(data, ext, name)  # basic layout only
            else:
                raise ToolError(f'"{name}": .{ext} files need LibreOffice installed on the server.')
        else:
            raise ToolError(f'"{name}": .{ext or "?"} files are not supported.')
        out.insert_pdf(part)
        part.close()

    buf = io.BytesIO()
    out.save(buf, garbage=3, deflate=True)
    out.close()
    return buf.getvalue()


# ── Convert from PDF ──────────────────────────────────────────────────────────
# Each converter returns (file bytes, file extension, media type, note-or-None).
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

FROM_PDF_TARGETS = ("jpg", "docx", "pptx", "xlsx", "pdfa")


def from_pdf_capabilities() -> dict:
    """What this server can do, for the UI."""
    has_lo = find_libreoffice() is not None
    return {
        "targets": {"jpg": True, "docx": True, "xlsx": True, "pptx": True, "pdfa": has_lo},
        "pptx_mode": "editable" if has_lo else "images",
    }


def pdf_to_jpg(data: bytes, name: str, dpi: int = 150):
    """One JPG per page. A single page comes back as a .jpg, several as a .zip."""
    doc = _open_pdf(data, name)
    if len(doc) == 0:
        raise ToolError(f'"{name}" has no pages.')
    stem = _safe_stem(name)
    images = [page.get_pixmap(dpi=dpi, alpha=False).tobytes("jpeg", jpg_quality=88) for page in doc]
    doc.close()
    if len(images) == 1:
        return images[0], "jpg", "image/jpeg", None
    width = len(str(len(images)))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:  # JPGs are already compressed
        for i, img in enumerate(images, 1):
            z.writestr(f"{stem}-page-{str(i).zfill(width)}.jpg", img)
    return buf.getvalue(), "zip", "application/zip", f"{len(images)} JPG images in a ZIP file."


def pdf_to_docx(data: bytes, name: str):
    """Editable Word document (text, tables and images are rebuilt from the page layout)."""
    _open_pdf(data, name).close()  # readable and not password-protected
    import logging

    from pdf2docx import Converter

    logging.getLogger().setLevel(logging.WARNING)  # pdf2docx logs every page at INFO
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "input.pdf"
        out = Path(tmp) / "output.docx"
        src.write_bytes(data)
        try:
            cv = Converter(str(src))
            try:
                cv.convert(str(out))
            finally:
                cv.close()
            return out.read_bytes(), "docx", DOCX_TYPE, None
        except Exception:
            raise ToolError(f'Could not convert "{name}" to Word.')


def pdf_to_xlsx(data: bytes, name: str):
    """
    One sheet per page. Tables found on the page become rows and columns;
    a page with no table gets its text, one line per row.
    """
    import openpyxl

    doc = _open_pdf(data, name)
    wb = openpyxl.Workbook()
    wb.remove(wb.active)  # pyrefly: ignore[bad-argument-type]
    tables_found = 0
    for page in doc:
        ws = wb.create_sheet(f"Page {page.number + 1}")
        try:
            tables = page.find_tables().tables
        except Exception:
            tables = []
        for tab in tables:
            for row in tab.extract():
                ws.append([_cell_value(c) for c in row])
            ws.append([])  # blank row between tables
            tables_found += 1
        if not tables:
            for line in page.get_text().splitlines():
                if line.strip():
                    ws.append([line.strip()])
    doc.close()
    buf = io.BytesIO()
    wb.save(buf)
    note = None if tables_found else "No tables were found, so the text was placed one line per row."
    return buf.getvalue(), "xlsx", XLSX_TYPE, note


def _cell_value(text):
    """Numbers become real numbers so they can be summed in Excel; everything else stays text."""
    if text is None:
        return None
    s = str(text).strip()
    plain = s.replace(",", "")
    if re.fullmatch(r"-?\d+", plain) and len(plain.lstrip("-")) <= 15:
        return int(plain)
    if re.fullmatch(r"-?\d+\.\d+", plain):
        return float(plain)
    return s


def pdf_to_pptx(data: bytes, name: str):
    """
    With LibreOffice: editable slides (each page's text and shapes).
    Without it: one slide per page showing the page as a picture.
    """
    doc = _open_pdf(data, name)
    soffice = find_libreoffice()
    if soffice:
        doc.close()
        out = _run_libreoffice(soffice, data, "input.pdf", "pptx", "pptx", infilter="impress_pdf_import", label=name)
        return out, "pptx", PPTX_TYPE, None

    from pptx import Presentation
    from pptx.util import Emu

    prs = Presentation()
    first = doc[0].rect
    prs.slide_width, prs.slide_height = Emu(int(first.width * 12700)), Emu(int(first.height * 12700))
    for page in doc:
        slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank layout
        img = page.get_pixmap(dpi=150, alpha=False).tobytes("jpeg", jpg_quality=88)
        slide.shapes.add_picture(io.BytesIO(img), 0, 0, prs.slide_width, prs.slide_height)  # pyrefly: ignore[bad-argument-type]
    doc.close()
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue(), "pptx", PPTX_TYPE, "Each slide shows the page as a picture, so the text is not editable."


def pdf_to_pdfa(data: bytes, name: str):
    """PDF/A-2b (the archival PDF standard), produced by LibreOffice."""
    _open_pdf(data, name).close()
    soffice = find_libreoffice()
    if not soffice:
        raise ToolError("PDF/A conversion needs LibreOffice installed on the server.")
    out = _run_libreoffice(
        soffice, data, "input.pdf",
        'pdf:draw_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"2"}}', "pdf",
        infilter="draw_pdf_import", label=name,
    )
    return out, "pdf", "application/pdf", None


def convert_from_pdf(data: bytes, target: str, name: str = "document.pdf"):
    """Dispatch to the converter for `target`; returns (bytes, extension, media type, note)."""
    converters = {"jpg": pdf_to_jpg, "docx": pdf_to_docx, "xlsx": pdf_to_xlsx, "pptx": pdf_to_pptx, "pdfa": pdf_to_pdfa}
    if target not in converters:
        raise ToolError("Unknown output format.")
    return converters[target](data, name)
