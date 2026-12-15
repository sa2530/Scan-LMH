// รายการเลข B/L ขาเข้า LAEM CHABANG จาก portal API (เก็บบนเครื่องนี้ที่ local-data/bl-master.json)
// ใช้ตรวจเลขที่ OCR อ่านจากสแกน: ตรงเป๊ะ = ยืนยันแล้ว, ต่างจากเลขใน portal 1 ตัว (และมีเลขเดียวที่ใกล้) = แก้ตาม portal
// ต่าง 2 ตัวหรือมีหลายเลขใกล้เคียง = แนะนำให้คนตรวจ ไม่เจอเลย = ไม่พบใน portal ไม่เดาเลขเอง
// การดึงข้อมูลทำโดย scripts/sync_bl_master.py (อ่านที่ตั้งชุดเรียก API จากตัวแปร SVMS_KIT_DIR ไม่มีคีย์หรือที่อยู่ API ในโค้ด)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FILE = path.join(__dirname, '..', 'local-data', 'bl-master.json');
const SCRIPT = path.join(__dirname, '..', 'scripts', 'sync_bl_master.py');

let cache = { mtime: 0, master: null };
let syncing = null;

function loadMaster(file = FILE) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  if (cache.master && cache.mtime === st.mtimeMs && cache.file === file) return cache.master;
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = (d.items || []).map((x) => x.bl).filter(Boolean);
    cache = { file, mtime: st.mtimeMs, master: { set: new Set(list), list, count: list.length, fetched_at: d.fetched_at, port: d.port, from: d.from, to: d.to } };
    return cache.master;
  } catch { return null; }
}

// ระยะแก้ไข (Levenshtein) หยุดเมื่อเกิน max เพื่อไม่เสียเวลา
function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (a.length === b.length) { // ความยาวเท่ากัน: นับตำแหน่งที่ต่างก่อน (เร็ว) ถ้าไม่เกิน max ใช้ค่านี้ได้เลย เพราะต่างกันแบบเสียบ/ตกหล่นย่อมไม่น้อยกว่านี้เกินจริง
    let h = 0;
    for (let i = 0; i < a.length && h <= max; i++) if (a[i] !== b[i]) h++;
    if (h > max) return lev(a, b, max);
    return h;
  }
  return lev(a, b, max);
}
const PREV = new Int32Array(64), CUR = new Int32Array(64);
function lev(a, b, max) {
  if (a.length > 60 || b.length > 60) return max + 1;
  let prev = PREV, cur = CUR;
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let best = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b.charCodeAt(j - 1) ? 0 : 1));
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    const t = prev; prev = cur; cur = t;
  }
  return prev[b.length];
}

// คืน {status, bl, read, near} สถานะ: verified | corrected | suggest | unmatched
function matchBl(value, master) {
  const read = String(value || '').toUpperCase().replace(/\s+/g, '');
  if (!read || !master) return null;
  if (master.set.has(read)) return { status: 'verified', bl: read, read };
  master.memo = master.memo || new Map(); // ผลเทียบเลขเดิมซ้ำ (หน้าเว็บถามทุก 2.5 วินาที) ใช้ซ้ำได้จนกว่าจะโหลดรายการใหม่
  if (master.memo.has(read)) return master.memo.get(read);
  const out = matchSlow(read, master);
  master.memo.set(read, out);
  return out;
}
// ตัวอักษรที่ OCR สับสนกันบ่อยในเลข B/L (ต่างกันตัวเดียวถือว่าเป็นความผิดพลาดเล็ก ราคา 0.4) ตัวอื่นต่างกัน 1.0
const CONFUSE = {};
['0O', '0Q', '0D', '0A', '0C', '0R', '0E', '0U', '06', '08', '09', '68', '69', '89', '17', '1I', '1L', '25', '2Z', '5S', '35', '38', '49', '6G', '8B', 'AR', 'EH', 'CK'].forEach((p) => {
  CONFUSE[p] = 0.4; CONFUSE[p[1] + p[0]] = 0.4;
});
const TRAIL = 0.5; // ตัวอักษรเกินท้ายเลข (กรอบช่อง B/L ทำให้ OCR ต่อท้ายเกิน) ตัดทิ้งราคาถูกกว่าปกติ

// ระยะแก้ไขแบบถ่วงน้ำหนักตามความสับสนของ OCR
function wdist(a, b) {
  const la = a.length, lb = b.length;
  const D = [];
  for (let i = 0; i <= la; i++) { D.push(new Array(lb + 1).fill(0)); D[i][0] = i; }
  for (let j = 0; j <= lb; j++) D[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const sub = a[i - 1] === b[j - 1] ? 0 : (CONFUSE[a[i - 1] + b[j - 1]] || 1);
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + sub);
    }
  }
  let best = D[la][lb];
  for (let i = Math.max(0, la - 2); i < la; i++) best = Math.min(best, D[i][lb] + TRAIL * (la - i));
  return Math.round(best * 100) / 100;
}

function matchSlow(read, master) {
  const scored = [], one = [];
  for (const c of master.list) {
    const d = dist(read, c, 4);
    if (d > 4) continue; // กรองหยาบก่อน
    if (d === 1) one.push(c);
    const w = wdist(read, c);
    if (w <= 2.2) scored.push([w, c]);
  }
  // ต่างจากเลขใน portal แค่ตัวเดียวและมีเลขเดียวเท่านั้น = แก้ให้ตรง portal
  if (one.length === 1) return { status: 'corrected', bl: one[0], read };
  scored.sort((x, y) => x[0] - y[0]);
  if (!scored.length) return { status: 'unmatched', bl: read, read };
  const [w0, best] = scored[0];
  const w1 = scored.length > 1 ? scored[1][0] : Infinity;
  // แก้ให้เองเมื่อใกล้มาก (ไม่เกิน 1.2) และไม่มีเลขอื่นใกล้พอกัน (ห่างกันอย่างน้อย 0.5) นอกนั้นแค่แนะนำให้คนตรวจ
  if (w0 <= 1.2 && w1 - w0 >= 0.5) return { status: 'corrected', bl: best, read, score: w0 };
  return { status: 'suggest', bl: read, read, near: scored.slice(0, 3).map((x) => x[1]) };
}

// ดึงข้อมูลจาก portal API ใหม่ (รันทีละครั้ง) คืน promise ข้อความผลลัพธ์บรรทัดสุดท้าย
function sync(env = process.env) {
  if (!env.SVMS_KIT_DIR) return Promise.resolve('SKIP: ไม่ได้ตั้ง SVMS_KIT_DIR');
  if (syncing) return syncing;
  syncing = new Promise((resolve) => {
    execFile(env.SVMS_PYTHON || 'python', ['-X', 'utf8', SCRIPT], { env: { ...env, PYTHONIOENCODING: 'utf-8' }, timeout: 10 * 60 * 1000, windowsHide: true }, (err, out, errOut) => {
      syncing = null;
      const last = (s) => String(s || '').trim().split(/\r?\n/).pop();
      resolve(err ? `FAIL: ${last(errOut) || err.message}` : last(out));
    });
  });
  return syncing;
}

module.exports = { loadMaster, matchBl, sync, FILE };
