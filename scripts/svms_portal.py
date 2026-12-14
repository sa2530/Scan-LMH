# ดึงข้อมูลเรือ/ตู้จาก SVMS portal API ผ่านชุด API ของสำนักงาน (อ่านอย่างเดียว) แล้วพิมพ์ JSON ออก stdout
# คีย์และอีเมลอยู่ใน .env ของชุด API เท่านั้น สคริปต์นี้ไม่เปิดอ่าน .env ไม่พิมพ์คีย์ ไม่เขียนไฟล์
# ที่ตั้งชุด API: ตัวแปร SVMS_KIT_DIR ถ้าไม่ตั้งใช้ ~/SinokorAPI/Thailand_HEUNG-A
# เรียกทีละคำสั่ง ไม่ขนาน (ตามกติกาของชุด API)
import datetime
import json
import os
import sys

KIT = os.environ.get("SVMS_KIT_DIR") or os.path.join(os.path.expanduser("~"), "SinokorAPI", "Thailand_HEUNG-A")
PORTS = ["THLCH", "THBKK"]
BACK_DAYS = 3      # เรือที่เข้าไปแล้ว 3 วันล่าสุด
FWD_DAYS = 10      # จนถึงอีก 10 วันข้างหน้า (ชุดนี้จำกัดช่วงสั้น ๆ เพื่อให้ API ตอบ)

sys.stdout.reconfigure(encoding="utf-8")


def fail(code):
    sys.stderr.write(code)
    sys.exit(2)


if not os.path.isdir(KIT):
    fail("SVMS_KIT_MISSING")
sys.path.insert(0, KIT)

try:
    from ovs_more import client
    api = client()
except Exception:
    fail("SVMS_KIT_ERROR")

today = datetime.date.today()
d_from = (today - datetime.timedelta(days=BACK_DAYS)).strftime("%Y%m%d")
d_to = (today + datetime.timedelta(days=FWD_DAYS)).strftime("%Y%m%d")

out = {"today": today.isoformat(), "from": d_from, "to": d_to, "ports": {}, "errors": []}


def safe(name, params):
    try:
        return api.call(name, params) or []
    except Exception as e:  # ไม่พิมพ์รายละเอียดที่อาจมีคีย์/ที่อยู่
        out["errors"].append(name)
        return []


for port in PORTS:
    sched = safe("port schedule", {"P_PORT_CD": port, "P_FROM_DT": d_from, "P_TO_DT": d_to})
    info = safe("schedule info", {"P_FROM_DT": d_from, "P_TO_DT": d_to, "P_POD_CD": port})
    nop = safe("import not pickup", {"P_NA_CD": "TH", "P_PORT_CD": port})
    out["ports"][port] = {
        "schedule": [
            {
                "vsl_cd": r.get("VSLCD"), "vsl_nm": r.get("VSLNM"), "vyg": r.get("VYG_BOUND"),
                "eta": r.get("ETA_DATE") or r.get("ETA_DT"), "etb": r.get("ETB_DATE"), "etd": r.get("ETD_DATE"),
                "ta": r.get("TA_DATE"), "td": r.get("TD_DATE"),
                "wharf": r.get("WHARF1"), "tmnl": r.get("TMNL"),
                "disc": r.get("LOC_CNTRDISC"), "load": r.get("LOC_CNTRLOAD"),
            }
            for r in sched
        ],
        "info": [
            {
                "vsl_cd": r.get("VSL_CD"), "vyg": r.get("VYG_BOUND"), "to_port": r.get("TO_PORT"),
                "eta": r.get("ETA_DATE"), "delay": r.get("CAL_ETA_DELAY"), "skip": r.get("SKIP_TAG"),
            }
            for r in info
        ],
        # ไม่ส่งชื่อผู้รับตู้/ลูกค้า เก็บเฉพาะข้อมูลตู้
        "notpickup": [
            {
                "cntr": r.get("CNTRNO"), "bl": r.get("BLNO"), "tpsz": r.get("TPSZ"), "loc": r.get("LOC"),
                "mvcd": r.get("MVCD"), "eq_date": r.get("EQ_DATE"), "staying": r.get("STAYING"),
                "free": r.get("FREE DAY"), "over": r.get("OVER DAY"),
            }
            for r in nop
        ],
    }

if len(out["errors"]) >= len(PORTS) * 3:
    fail("SVMS_ALL_FAILED")

sys.stdout.write(json.dumps(out, ensure_ascii=False))
