# -*- coding: utf-8 -*-
"""ดึงรายการเลข B/L ขาเข้า LAEM CHABANG (THLCH) จาก SVMS portal API ไว้บนเครื่องนี้ เพื่อใช้ตรวจเลขที่ OCR อ่านจากสแกน
- ที่ตั้งชุดเรียก API อ่านจากตัวแปรสภาพแวดล้อม SVMS_KIT_DIR (คีย์อยู่ในชุดนั้น ไม่มีคีย์หรือที่อยู่ API ในโค้ดนี้)
- เก็บเฉพาะ เลข B/L, วัน ETD, วัน ETA ลง local-data/bl-master.json (โฟลเดอร์นี้อยู่ใน .gitignore ข้อมูลจริงอยู่บนเครื่องนี้เท่านั้น)
ใช้: python scripts/sync_bl_master.py [FROM=20261101] [TO=วันนี้+14]
"""
import datetime, json, os, sys, tempfile

kit = os.environ.get("SVMS_KIT_DIR", "")
if not kit or not os.path.isdir(kit):
    print("NO_KIT: ตั้ง SVMS_KIT_DIR เป็นโฟลเดอร์ชุดเรียก portal API ใน local-settings.cmd", file=sys.stderr); sys.exit(2)
sys.path.insert(0, kit); sys.path.insert(0, os.path.join(kit, "examples"))
from ovs_more import client  # noqa: E402
from _th import windows, ymd  # noqa: E402

PORT = os.environ.get("BL_MASTER_PORT", "THLCH")
fr = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("BL_MASTER_FROM", "20261101")
to = sys.argv[2] if len(sys.argv) > 2 else ymd(datetime.date.today() + datetime.timedelta(days=14))

api = client()
items, seen, calls = [], set(), 0
for a, b in windows(fr, to):
    rows = api.call("bl list", {"P_IO": "I", "P_FROM_DT": a, "P_TO_DT": b}); calls += 1
    for r in rows:
        bl = (r.get("HHBLNO") or "").strip().upper()
        if r.get("HHDISCCD") == PORT and bl and bl not in seen:
            seen.add(bl); items.append({"bl": bl, "etd": r.get("HHETD"), "eta": r.get("HHETA")})
items.sort(key=lambda x: (x["eta"] or "", x["bl"]))

out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "local-data")
os.makedirs(out_dir, exist_ok=True)
doc = {"fetched_at": datetime.datetime.now().isoformat(timespec="seconds"), "port": PORT, "from": fr, "to": to, "count": len(items), "items": items}
fd, tmp = tempfile.mkstemp(dir=out_dir, suffix=".tmp")
with os.fdopen(fd, "w", encoding="utf-8") as f: json.dump(doc, f, ensure_ascii=False)
os.replace(tmp, os.path.join(out_dir, "bl-master.json"))
print("OK %s %s-%s: %d B/L (%d calls)" % (PORT, fr, to, len(items), calls))
