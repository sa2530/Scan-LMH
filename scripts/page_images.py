"""ตัดภาพจากไฟล์สแกนให้คนตรวจเอง (เฉพาะหน้าที่ไม่แน่ใจ) พิมพ์ JSON ออก stdout ไม่เขียนไฟล์ ไม่ส่งออกอินเทอร์เน็ต
ใช้: python -I page_images.py <ไฟล์คำขอ.json>   (ไฟล์คำขอเป็น JSON: [{"file": พาธ, "pages": [{"page": n, "rect": [x0,y0,x1,y1] หรือ null}]}])
คืน [{"file", "page", "crop": base64 JPEG ของบริเวณช่อง B/L NO., "full": base64 JPEG ของทั้งหน้า (ย่อ)}]
"""
from __future__ import annotations

import base64
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np

CROP_SCALE = 3.0  # วาดหน้า PDF ละเอียดพอให้อ่านตัวเลขในภาพตัดได้ชัด
FULL_SCALE = 1.4  # ทั้งหน้าย่อให้เล็กลง (ไฟล์ไม่ใหญ่)


def b64(img, quality):
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""


def crop_region(img, rect):
    h, w = img.shape[:2]
    if rect:  # เจอกรอบ B/L: ตัดรอบกรอบ เผื่อให้เห็นป้าย B/L NO. ด้านบนและแถว D/O NO. ด้านล่าง
        x0, y0, x1, y1 = rect[0] * w, rect[1] * h, rect[2] * w, rect[3] * h
        lh = max(y1 - y0, 1.0)
        return img[max(0, int(y0 - 1.6 * lh)): min(h, int(y1 + 2.6 * lh)), max(0, int(x0 - 3.0 * lh)): min(w, int(x1 + 1.5 * lh))]
    # หาตำแหน่งไม่เจอ: ตัดมุมบนขวาของหน้า (ที่อยู่กรอบ B/L ของฟอร์มนี้) ไม่เอาฝั่งซ้ายที่เป็นชื่อผู้ส่ง/ผู้รับ
    return img[: int(h * 0.14), int(w * 0.5):]


def render_pdf(path, wanted):
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(str(path))
    for n in wanted:
        if 1 <= n <= len(pdf):
            page = pdf[n - 1]
            yield n, np.ascontiguousarray(page.render(scale=CROP_SCALE).to_numpy())


def render_other(path, wanted):
    ext = path.suffix.lower()
    if ext in {".tif", ".tiff"}:
        ok, pages = cv2.imreadmulti(str(path), flags=cv2.IMREAD_COLOR)
        pages = pages if ok else []
    else:
        im = cv2.imread(str(path), cv2.IMREAD_COLOR)
        pages = [im] if im is not None else []
    for n in wanted:
        if 1 <= n <= len(pages):
            yield n, pages[n - 1]


def main() -> None:
    req = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = []
    for item in req:
        path = Path(item["file"])
        rects = {int(p["page"]): p.get("rect") for p in item["pages"]}
        try:
            gen = render_pdf(path, sorted(rects)) if path.suffix.lower() == ".pdf" else render_other(path, sorted(rects))
            for n, img in gen:
                full = cv2.resize(img, None, fx=FULL_SCALE / CROP_SCALE, fy=FULL_SCALE / CROP_SCALE, interpolation=cv2.INTER_AREA) if path.suffix.lower() == ".pdf" else img
                gray = cv2.cvtColor(full, cv2.COLOR_BGR2GRAY)
                out.append({"file": str(path), "page": n, "crop": b64(cv2.cvtColor(cv2.cvtColor(crop_region(img, rects.get(n)), cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR), 80), "full": b64(gray, 60)})
        except Exception as e:  # noqa: BLE001 - ไม่ใส่เนื้อเอกสารในข้อความผิดพลาด
            out.append({"file": str(path), "error": str(e)[:60]})
    sys.stdout.buffer.write(json.dumps(out).encode("utf-8"))


if __name__ == "__main__":
    main()
