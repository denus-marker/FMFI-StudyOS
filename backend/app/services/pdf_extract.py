"""Run in an isolated subprocess. Never execute PDF actions or embedded content."""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from pypdf import PdfReader


def read(path):
    with open(path, "rb") as source:
        signature = source.read(5)
    if signature != b"%PDF-":
        raise ValueError("Файл не является PDF (неверная сигнатура).")
    reader = PdfReader(path, strict=True)
    if reader.is_encrypted:
        raise ValueError("Зашифрованный PDF: сохраните копию без пароля.")
    if not 1 <= len(reader.pages) <= 1000:
        raise ValueError("Допустимо от 1 до 1000 страниц.")
    return reader


def extract(path):
    reader = read(path)
    tesseract = shutil.which("tesseract")
    languages = []
    if tesseract:
        try:
            result = subprocess.run(
                [tesseract, "--list-langs"], capture_output=True, text=True, timeout=10
            )
            languages = [x for x in ("slk", "eng") if x in result.stdout.splitlines()]
        except (OSError, subprocess.TimeoutExpired):
            languages = []
    pages = []
    for number, page in enumerate(reader.pages, 1):
        text = ""
        quality = "good"
        ocr = "not_needed"
        try:
            text = page.extract_text() or ""
            images = bool(page.images)
        except Exception:
            images = True
            quality = "partial"
        if len(text.strip()) < 30:
            ocr = "unavailable"
            quality = "unreadable"
            if tesseract and languages:
                try:
                    import pypdfium2 as pdfium

                    with tempfile.TemporaryDirectory() as temp:
                        pdf = pdfium.PdfDocument(path)
                        item = pdf[number - 1]
                        scale = min(2, 2000 / max(item.get_size()))
                        image = item.render(scale=scale).to_pil()
                        png = Path(temp) / "page.png"
                        image.save(png)
                        item.close()
                        pdf.close()
                        result = subprocess.run(
                            [tesseract, str(png), "stdout", "-l", "+".join(languages)],
                            capture_output=True,
                            text=True,
                            timeout=45,
                        )
                        if result.returncode:
                            raise ValueError("OCR failed")
                        text = result.stdout
                        ocr = "done" if "slk" in languages else "done_eng_only"
                        quality = "ocr" if len(text.strip()) >= 30 else "unreadable"
                except Exception:
                    ocr = "failed"
        if len(text) > 200000:
            text = text[:200000]
            quality = "partial"
        pages.append(
            dict(
                page_number=number,
                text=text,
                has_images=images,
                ocr_status=ocr,
                quality_status=quality,
            )
        )
    return pages


if __name__ == "__main__":
    try:
        result = (
            {"pages_count": len(read(sys.argv[2]).pages)}
            if sys.argv[1] == "validate"
            else {"pages": extract(sys.argv[2])}
        )
        print(json.dumps(result))
    except Exception as error:
        print(json.dumps({"error": str(error)[:500]}))
        sys.exit(1)
