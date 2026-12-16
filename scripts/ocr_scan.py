"""OCR ไฟล์สแกน (รูป/TIF/PDF) บนเครื่องนี้ด้วยโมเดล OpenThai2.0-OCR-Text แล้วพิมพ์ JSON ออก stdout
ไม่เขียนไฟล์ ไม่ส่งออกอินเทอร์เน็ต  ใช้: python -I ocr_scan.py <โฟลเดอร์โมเดล> <ไฟล์> [<ไฟล์> ...]
PDF ต้องมี pypdfium2 (ถ้าไม่มีจะรายงาน PDF_RENDERER_MISSING ต่อไฟล์นั้น ไม่เดา)
"""
from __future__ import annotations

import json
import os
import re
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


def read_lines(ocr, img, with_box=False):
    res = ocr.read(np.ascontiguousarray(img))
    keep = ("text", "confidence", "box") if with_box else ("text", "confidence")
    return [{k: (round(float(l[k]), 3) if k == "confidence" else l[k]) for k in keep if k in l} for l in res.get("lines", [])]


# อ่านบริเวณ "B/L NO." ซ้ำเป็นตัวเลือกเสริมเท่านั้น: ทดสอบกับจดหมายจริงแล้ว การอ่านครอปเดี่ยว ๆ แม่นน้อยกว่าอ่านทั้งแถบบน (ตัวเลข 0 มักกลายเป็น 9/6)
# จึงห้ามใช้เป็นเลขหลัก แต่บางใบที่แถบบนอ่านเพี้ยน ครอปกว้างอ่านถูก ใช้เสริมให้เทียบกับ portal ได้  หาตำแหน่งจากป้าย "B/L NO." ที่ OCR เจอ
BOX_SCALES = [float(x) for x in os.environ.get("OCR_BOX_SCALES", "1,1.5").split(",") if x]
LABEL_BL = re.compile(r"B\s*[/\\I|l]?\s*L\s*N[O0]", re.I)
LABEL_DO = re.compile(r"D\s*[/\\I|l]\s*O\s*N[O0]", re.I)


def _rect(box):
    xs = [p[0] for p in box]
    ys = [p[1] for p in box]
    return min(xs), min(ys), max(xs), max(ys)


def find_bl_box(lines, width=None):
    """คืน (x0, y0, x1, y1) ของข้อความเลข B/L ในหน้าเดียว หรือ None ถ้าหาไม่เจอ (ไม่เดา)"""
    def alnum(t):
        return sum(c.isalnum() for c in t)

    def looks_value(t):
        t = re.sub(r"[\s.,]", "", t)
        return len(t) >= 10 and re.match(r"^[A-Za-z]{3,6}[A-Za-z0-9]{6,}$", t) is not None

    for l in lines:
        if "box" in l and LABEL_BL.search(l["text"]) and not LABEL_DO.search(l["text"]):
            lx0, ly0, lx1, ly1 = _rect(l["box"])
            h = max(ly1 - ly0, 1.0)
            cands = []
            for c in lines:
                if c is l or "box" not in c or not looks_value(c["text"]):
                    continue
                cx0, cy0, cx1, cy1 = _rect(c["box"])
                cy = (cy0 + cy1) / 2
                if cx0 >= lx0 - 0.5 * h and ly0 - 0.4 * h <= cy <= ly1 + 1.3 * h:  # อยู่ขวา/ใต้ป้ายในกรอบเดียวกัน ไม่ใช่แถว D/O NO. ที่อยู่ต่ำกว่า
                    cands.append((alnum(c["text"]), (cx0, cy0, cx1, cy1)))
            if cands:
                return max(cands, key=lambda t: t[0])[1]
    # หาป้าย B/L NO. ไม่เจอ (OCR อ่านป้ายเพี้ยน): ใช้บรรทัดที่หน้าตาเป็นเลข B/L ฝั่งขวาของหน้า บรรทัดบนสุด (แถว D/O NO. อยู่ต่ำกว่า)
    if width:
        vals = [c for c in lines if "box" in c and looks_value(c["text"]) and _rect(c["box"])[0] > 0.45 * width]
        if vals:
            return _rect(min(vals, key=lambda c: _rect(c["box"])[1])["box"])
    return None


def box_reads(ocr, img, strip_lines):
    """อ่านกรอบเลข B/L ซ้ำหลายขนาด คืนรายการข้อความ (ว่างถ้าหาไม่เจอ)"""
    r = find_bl_box(strip_lines, img.shape[1])
    if not r:
        return []
    x0, y0, x1, y1 = r
    h = max(y1 - y0, 1.0)
    H, W = img.shape[:2]
    crop = img[max(0, int(y0 - 1.5 * h)): min(H, int(y1 + 1.5 * h)), max(0, int(x0 - 3.0 * h)): min(W, int(x1 + 3.0 * h))]  # ครอปกว้าง: มีบริบทรอบเลข อ่านแม่นกว่าครอปแคบ
    if crop.size == 0:
        return []
    out = []
    for sc in BOX_SCALES:
        im = crop if sc == 1 else cv2.resize(crop, None, fx=sc, fy=sc, interpolation=cv2.INTER_CUBIC)
        out += [l["text"] for l in read_lines(ocr, im) if re.match(r"^\s*HAS", l["text"])]
    return out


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
            boxes = []  # ผลอ่านเฉพาะกรอบเลข B/L ต่อหน้า (เรียงตรงกับ pages)
            rects = []  # ตำแหน่งกรอบเลข B/L ต่อหน้า (สัดส่วน 0-1 ของหน้า หรือ None) ใช้ตัดภาพให้คนตรวจ
            for img in frames(Path(arg)):
                band = np.ascontiguousarray(img[: max(1, int(img.shape[0] * TOP_FRACTION))])
                strip = read_lines(ocr, band, with_box=True)
                boxes.append(box_reads(ocr, img, strip))
                rr = find_bl_box(strip, img.shape[1])
                rects.append([round(rr[0] / img.shape[1], 4), round(rr[1] / img.shape[0], 4), round(rr[2] / img.shape[1], 4), round(rr[3] / img.shape[0], 4)] if rr else None)
                pages.append([{"text": l["text"], "confidence": l["confidence"]} for l in strip])
                for v in VARIANTS:
                    alts[v].append(read_lines(ocr, variant(band, v)))
            out.append({"file": arg, "ok": True, "pages": pages, "alts": [{"name": k, "pages": v} for k, v in alts.items()], "boxes": boxes, "rects": rects})
        except Exception as e:  # noqa: BLE001 - รายงานรหัสสั้น ๆ ไม่ใส่เนื้อเอกสาร
            out.append({"file": arg, "ok": False, "error": str(e)[:60]})
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()
