"""OCR ไฟล์สแกน (รูป/TIF/PDF) บนเครื่องนี้ด้วยโมเดล OpenThai2.0-OCR-Text แล้วพิมพ์ JSON ออก stdout
ไม่เขียนไฟล์ ไม่ส่งออกอินเทอร์เน็ต  ใช้: python -I ocr_scan.py <โฟลเดอร์โมเดล> <ไฟล์> [<ไฟล์> ...]
PDF ต้องมี pypdfium2 (ถ้าไม่มีจะรายงาน PDF_RENDERER_MISSING ต่อไฟล์นั้น ไม่เดา)
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np

MAX_PAGES = 60  # อ่านสูงสุดต่อไฟล์ (ใบสแกนหนึ่งไฟล์อาจมี D/O หลายสิบหน้า)
TOP_FRACTION = float(os.environ.get("OCR_TOP_FRACTION", "0.22"))  # ต้องการแค่เลข B/L ซึ่งอยู่ส่วนบนของหน้า อ่านเฉพาะแถบบน
PDF_SCALE = float(os.environ.get("OCR_PDF_SCALE", "4"))  # วาดหน้า PDF ให้ละเอียดขึ้น ตัวเลขในกรอบ B/L อ่านแม่นขึ้น


def frames(path: Path):
    ext = path.suffix.lower()
    if ext == ".pdf":
        try:
            import pypdfium2 as pdfium
        except ImportError:
            raise RuntimeError("PDF_RENDERER_MISSING")
        pdf = pdfium.PdfDocument(str(path))
        for i in range(min(len(pdf), MAX_PAGES)):
            # pypdfium2 วาดเป็น BGR อยู่แล้ว ตรงกับที่ OpenCV/OCR ต้องการ ไม่ต้องพึ่ง Pillow
            yield np.ascontiguousarray(pdf[i].render(scale=PDF_SCALE).to_numpy())
        return
    if ext in {".tif", ".tiff"}:
        ok, pages = cv2.imreadmulti(str(path), flags=cv2.IMREAD_COLOR)
        if not ok:
            raise RuntimeError("IMAGE_UNREADABLE")
        yield from pages[:MAX_PAGES]
        return
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError("IMAGE_UNREADABLE")
    yield img


# อ่านแถบบนซ้ำหลายแบบ (ภาพเดิม / ขาว-ดำ / ขยาย / ย่อ) เพื่อให้ฝั่งตรวจเลือกเลขที่ตรงกับ portal ได้ ไม่เดาเอง
VARIANTS = [v for v in os.environ.get("OCR_VARIANTS", "otsu,up,down").split(",") if v]


def variant(img, name: str):
    if name == "otsu":
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        _, bw = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        return cv2.cvtColor(bw, cv2.COLOR_GRAY2BGR)
    if name == "up":
        return cv2.resize(img, None, fx=1.3, fy=1.3, interpolation=cv2.INTER_CUBIC)
    if name == "down":
        return cv2.resize(img, None, fx=0.75, fy=0.75, interpolation=cv2.INTER_AREA)
    return img


def read_lines(ocr, img):
    res = ocr.read(np.ascontiguousarray(img))
    return [{"text": l["text"], "confidence": round(float(l["confidence"]), 3)} for l in res.get("lines", [])]


def main() -> None:
    model = Path(sys.argv[1])
    sys.path.insert(0, str(model))
    from runtime.line_engine import LineOCR  # noqa: E402

    ocr = LineOCR(model, threads=1, runtime={"backend": "onnxruntime", "precision": "fp32"})
    out = []
    for arg in sys.argv[2:]:
        try:
            pages = []  # แยกรายหน้า: ไฟล์เดียวอาจมี D/O หลายใบ
            alts = {v: [] for v in VARIANTS}  # ผลอ่านซ้ำแบบอื่น ๆ ต่อหน้า (เรียงตรงกับ pages)
            for img in frames(Path(arg)):
                band = np.ascontiguousarray(img[: max(1, int(img.shape[0] * TOP_FRACTION))])
                pages.append(read_lines(ocr, band))
                for v in VARIANTS:
                    alts[v].append(read_lines(ocr, variant(band, v)))
            out.append({"file": arg, "ok": True, "pages": pages, "alts": [{"name": k, "pages": v} for k, v in alts.items()]})
        except Exception as e:  # noqa: BLE001 - รายงานรหัสสั้น ๆ ไม่ใส่เนื้อเอกสาร
            out.append({"file": arg, "ok": False, "error": str(e)[:60]})
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()
