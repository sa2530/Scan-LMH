"""อ่านเลข B/L ด้วย "แม่แบบหน้าตาตัวอักษร" (glyph) ที่เรียนจากหน้าที่ตรงกับ portal เป๊ะแล้ว

ฟอนต์ในกรอบ B/L NO. เป็นแบบเดียวกันทุกใบและกว้างเท่ากันทุกตัว จึงตัดทีละตัว (16 ช่อง) แล้วเทียบกับแม่แบบ
ผลที่ได้เป็นแค่ "อีกตัวเลือกหนึ่ง" ฝั่ง Node ยังต้องให้ตรงกับ portal เป๊ะจึงจะถือว่าตรง ไม่เดา

ใช้: python glyph_read.py <request.json>
request = {"templates": "<ไฟล์ .npz>", "train": [{"file","page","rect","truth"}], "read": [{"file","page","rect"}]}
คืน JSON: [{"file","page","read"}]  (read = ข้อความ 16 ตัว หรือ null ถ้าตัดตัวอักษรไม่ได้ 16 ช่องพอดีหรือยังไม่มีแม่แบบ)
แม่แบบเป็นแค่เวกเตอร์ภาพตัวอักษรตัวเดียว เก็บในเครื่อง (ไม่อัปโหลด) และไม่มีข้อมูลที่ระบุตัวบุคคลได้
"""
import sys, json, collections
from pathlib import Path
import numpy as np, cv2, pypdfium2 as pdfium

CW, CH = 20, 28          # ขนาดภาพตัวอักษรหลังย่อ
MAX_PER_CLASS = 300      # เก็บตัวอย่างล่าสุดไม่เกินนี้ต่อชนิดตัวอักษร
MAX_TRAIN_PAGES = 40     # เรียนเพิ่มต่อรอบไม่เกินกี่หน้า (กันช้า)
K = 3

_docs = {}


def render(file, page):
    if file not in _docs:
        _docs[file] = pdfium.PdfDocument(file)
    return np.ascontiguousarray(_docs[file][page - 1].render(scale=4).to_numpy())


def cells(file, page, rect):
    """ตัดกรอบเลข B/L เป็น 16 ช่อง คืน array (16, CW*CH) หรือ None ถ้าตัดไม่ลงตัว"""
    if not rect:
        return None
    img = render(file, page)
    H, W = img.shape[:2]
    x0, y0, x1, y1 = rect[0] * W, rect[1] * H, rect[2] * W, rect[3] * H
    h = y1 - y0
    crop = img[max(0, int(y0 - .35 * h)): int(y1 + .35 * h), max(0, int(x0 - .6 * h)): int(x1 + .6 * h)]
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    _, bw = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    cnts, _ = cv2.findContours(bw, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes = [cv2.boundingRect(c) for c in cnts]
    boxes = [b for b in boxes if b[3] > 0.45 * h and b[2] > 0.08 * h and b[3] < 1.6 * h]
    boxes.sort(key=lambda b: b[0])
    merged = []
    for b in boxes:  # ตัวอักษรที่ขาดเป็นสองชิ้นซ้อนกันตามแนวนอน รวมเป็นชิ้นเดียว
        if merged and b[0] < merged[-1][0] + merged[-1][2] * 0.5:
            a = merged[-1]
            x, y = min(a[0], b[0]), min(a[1], b[1])
            xe, ye = max(a[0] + a[2], b[0] + b[2]), max(a[1] + a[3], b[1] + b[3])
            merged[-1] = (x, y, xe - x, ye - y)
        else:
            merged.append(b)
    if len(merged) != 16:  # ไม่ใช่ 16 ชิ้นพอดี = ไม่เดา ไม่อ่านด้วยวิธีนี้
        return None
    ctr = np.array([b[0] + b[2] / 2 for b in merged])
    pitch = float(np.median(np.diff(ctr)))
    top, bot = min(b[1] for b in merged), max(b[1] + b[3] for b in merged)
    out = []
    for c in ctr:
        cell = bw[top:bot, max(0, int(round(c - pitch / 2))): max(1, int(round(c + pitch / 2)))]
        if cell.size == 0:
            return None
        v = cv2.GaussianBlur(cv2.resize(cell, (CW, CH), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0, (3, 3), 0)
        v -= v.mean()
        n = np.linalg.norm(v)
        out.append((v / (n if n else 1)).ravel())
    return np.array(out, dtype=np.float32)


def load(path):
    p = Path(path)
    if not p.exists():
        return np.zeros((0, CW * CH), np.float32), np.array([], dtype='<U1')
    d = np.load(p, allow_pickle=False)
    return d['X'].astype(np.float32), d['y']


def save(path, X, y):
    # เก็บเฉพาะตัวอย่างล่าสุดของแต่ละชนิด
    keep = []
    for c in sorted(set(y.tolist())):
        idx = np.where(y == c)[0]
        keep.extend(idx[-MAX_PER_CLASS:].tolist())
    keep.sort()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, X=X[keep].astype(np.float16), y=y[keep])


def read(X, y, vecs):
    out = []
    for v in vecs:
        s = X @ v
        idx = np.argsort(-s)[:K]
        votes = collections.defaultdict(float)
        for j in idx:
            votes[str(y[j])] += float(s[j])
        out.append(max(votes, key=votes.get))
    return ''.join(out)


def main():
    req = json.load(open(sys.argv[1], encoding='utf-8'))
    tpl = req['templates']
    X, y = load(tpl)
    newX, newY, trained = [], [], 0
    for t in req.get('train', [])[:MAX_TRAIN_PAGES]:
        truth = t.get('truth') or ''
        if len(truth) != 16:
            continue
        try:
            c = cells(t['file'], t['page'], t.get('rect'))
        except Exception:
            c = None
        if c is None:
            continue
        newX.append(c)
        newY.extend(list(truth))
        # ตัวที่ผู้ใช้ชี้ให้จำเป็นพิเศษ: ใส่ซ้ำเพิ่ม (extra = {"idx": [ตำแหน่ง 0-15], "times": จำนวนครั้ง})
        ex = t.get('extra') or {}
        for i in ex.get('idx', []):
            for _ in range(min(int(ex.get('times', 2)), 5)):
                newX.append(c[i:i + 1])
                newY.append(truth[i])
        trained += 1
    if newX:
        X = np.vstack([X, *newX]) if len(X) else np.vstack(newX)
        y = np.concatenate([y, np.array(newY, dtype='<U1')]) if len(y) else np.array(newY, dtype='<U1')
        save(tpl, X, y)
    res = []
    for t in req.get('read', []):
        got = None
        if len(X) >= 500:  # แม่แบบน้อยเกินไปยังไม่เชื่อถือ
            try:
                c = cells(t['file'], t['page'], t.get('rect'))
                got = read(X, y, c) if c is not None else None
            except Exception:
                got = None
        res.append({'file': t['file'], 'page': t['page'], 'read': got})
    sys.stdout.write(json.dumps(res))


if __name__ == '__main__':
    main()
