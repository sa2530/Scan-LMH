// รายการเลข B/L ขาเข้า LAEM CHABANG จาก portal API (เก็บบนเครื่องนี้ที่ local-data/bl-master.json)
// ใช้ตรวจเลขที่ OCR อ่านจากสแกน: ตรงเป๊ะกับ portal = ยืนยันแล้ว นอกนั้น = ไม่แน่ใจ (โชว์เลขใกล้เคียงให้คนตรวจกับต้นฉบับ ไม่แก้เลขเอง)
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

// กฎที่สอนจากต้นฉบับ (ตัวที่ OCR สลับกันเป็นประจำ) ใช้สร้างตัวเลือกเพิ่ม แล้วต้องตรงกับ portal เป๊ะเพียงเลขเดียวเท่านั้นจึงยอมรับ
// รูปแบบ B/L ของสายเรือ: HASL + ตัวอักษรรหัสท่า 1 ตัว + ตัวเลข 11 ตัว (ยาว 16 ตัวเท่านั้น ตกหล่น/เกินตัวไม่แก้ให้)
const PORT_FIX = { 1: 'J' }; // ตัวที่ 5 เป็นตัวอักษรเสมอ OCR อ่าน J เป็นเลข 1
const ZERO_LOOKALIKES = new Set(['6', '9', '8', 'A', 'E', 'O', 'R']); // ในส่วนตัวเลข OCR มักอ่านเลข 0 เป็นตัวเหล่านี้
const MAX_FIXES = 3;

// คืนทุกตัวเลือกที่แก้ได้ไม่เกิน MAX_FIXES ตำแหน่ง: [{ value, fixes: ['1→J (ตัวที่ 5)', ...] }] (ไม่รวมเลขเดิม)
function ruleCandidates(read) {
  if (read.length !== 16 || !read.startsWith('HASL')) return [];
  const spots = []; // ตำแหน่งที่แก้ได้ พร้อมตัวที่แก้เป็น
  for (let i = 4; i < 16; i++) {
    if (i === 4 && PORT_FIX[read[i]]) spots.push([i, PORT_FIX[read[i]]]);
    else if (i > 4 && ZERO_LOOKALIKES.has(read[i])) spots.push([i, '0']);
  }
  const out = [];
  const walk = (k, chars, fixes) => {
    if (k === spots.length) { if (fixes.length) out.push({ value: chars.join(''), fixes }); return; }
    walk(k + 1, chars, fixes);
    if (fixes.length < MAX_FIXES) {
      const [i, to] = spots[k]; const was = chars[i];
      chars[i] = to; walk(k + 1, chars, [...fixes, `${was}→${to} (ตัวที่ ${i + 1})`]); chars[i] = was;
    }
  };
  walk(0, read.split(''), []);
  return out;
}

// เลขที่แก้ตามกฎแล้วตรงกับ portal: เลือกเลขที่ต้องแก้ "น้อยตำแหน่งที่สุด" จากทุกแบบที่ OCR อ่านได้ และต้องชนะแบบไม่เสมอ
// (ถ้ามีหลายเลขที่แก้เท่ากัน = ไม่รู้ว่าเลขไหน คืน null)
function ruleFix(reads, master) {
  const found = new Map();
  for (const r of reads) {
    for (const c of ruleCandidates(r)) {
      if (!master.set.has(c.value)) continue;
      const prev = found.get(c.value);
      if (!prev || c.fixes.length < prev.fixes.length) found.set(c.value, { bl: c.value, from: r, fixes: c.fixes });
    }
  }
  const ranked = [...found.values()].sort((a, b) => a.fixes.length - b.fixes.length);
  return ranked.length && (ranked.length === 1 || ranked[0].fixes.length < ranked[1].fixes.length) ? ranked[0] : null;
}

// นโยบาย "ไม่เดา": ยืนยันเฉพาะเลขที่ตรงกับ portal เป๊ะ (ลองทุกแบบที่ OCR อ่านได้) นอกนั้นคืน unsure พร้อมเลขใกล้เคียงใน portal เป็นข้อมูลประกอบ ไม่แทนที่เลขที่อ่านได้
// values = เลขที่อ่านได้ของแผ่นเดียว (แบบหลักก่อน แล้วแบบอ่านซ้ำ) คืน { status: 'verified'|'unsure', bl, read, alts, near }
// glyph = ผลอ่านจากแม่แบบหน้าตาตัวอักษร (scripts/glyph_read.py) ใช้เป็นตัวช่วยเท่านั้น: ต้องตรง portal เป๊ะจึงรับ และไม่นับเป็น "อ่านตรง" (ขึ้นป้ายแก้/ช่วยอ่าน)
function matchBl(values, master, glyph) {
  const reads = [...new Set((Array.isArray(values) ? values : [values]).map((v) => String(v || '').toUpperCase().replace(/\s+/g, '')).filter(Boolean))];
  if (!reads.length || !master) return null;
  const exact = reads.filter((r) => master.set.has(r));
  if (exact.length === 1) return { status: 'verified', bl: exact[0], read: reads[0], alts: reads.filter((r) => r !== exact[0]) };
  master.memo = master.memo || new Map(); // ผลเทียบซ้ำ (หน้าเว็บถามทุก 2.5 วินาที) ใช้ซ้ำได้จนกว่าจะโหลดรายการใหม่
  const g = glyph && master.set.has(String(glyph).toUpperCase()) ? String(glyph).toUpperCase() : null;
  const key = reads.join('|') + '#' + (g || '');
  if (master.memo.has(key)) return master.memo.get(key);
  let near;
  if (exact.length === 0 || (exact.length > 1 && g && exact.includes(g))) {
    const fx = exact.length === 0 ? ruleFix(reads, master) : null;
    let out = null;
    if (g && (!fx || fx.bl === g)) out = { status: 'corrected', via: 'glyph', bl: g, read: reads[0], from: reads[0], fix: ['อ่านเทียบแม่แบบหน้าตาตัวอักษร'], alts: reads.filter((r) => r !== g) };
    else if (!g && fx) out = { status: 'corrected', via: 'rule', bl: fx.bl, read: reads[0], from: fx.from, fix: fx.fixes, alts: reads.filter((r) => r !== fx.bl) };
    // กฎกับแม่แบบได้คนละเลข = ไม่รู้ว่าเลขไหน ปล่อยเป็นไม่แน่ใจ
    if (out) { master.memo.set(key, out); return out; }
  }
  if (exact.length > 1) near = exact; // อ่านได้หลายแบบและตรงกับ portal คนละเลข = ไม่แน่ใจว่าเป็นเลขไหน
  else {
    const scored = new Map();
    for (const r of reads) {
      for (const c of master.list) {
        if (dist(r, c, 4) > 4) continue; // กรองหยาบก่อน
        const w = wdist(r, c);
        if (w <= 2.2 && (!scored.has(c) || scored.get(c) > w)) scored.set(c, w);
      }
    }
    near = [...scored.entries()].sort((a, b) => a[1] - b[1]).slice(0, 3).map((x) => x[0]);
  }
  const out = { status: 'unsure', bl: reads[0], read: reads[0], alts: reads.slice(1), near };
  master.memo.set(key, out);
  return out;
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

module.exports = { loadMaster, matchBl, ruleCandidates, sync, FILE };
