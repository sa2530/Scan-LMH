// ภาพหน้าที่ไม่แน่ใจ (ภาพตัดช่อง B/L NO. + ภาพทั้งหน้าย่อ) ให้คนตรวจกับต้นฉบับ
// ภาพทั้งหน้า (มีชื่อลูกค้า/ที่อยู่) เก็บในหน่วยความจำเท่านั้น หายไปเมื่อปิดโปรแกรม จำกัดจำนวนหน้า เก่าสุดหลุดก่อน
// ภาพตัดเฉพาะช่อง B/L NO. เก็บลงโฟลเดอร์ในเครื่อง (local-data/scan-crops) ด้วย เพื่อเปิดโปรแกรมใหม่แล้วยังดูได้โดยไม่ต้องอ่านจดหมายซ้ำ
const fs = require('fs');
const path = require('path');
const MAX_PAGES = 400;
const KEEP_MS = 62 * 24 * 3600 * 1000;
const ID_OK = /^SC-[0-9a-f]{8}-p\d{1,3}$/;
const store = new Map(); // id หน้า → { crop: Buffer, full: Buffer }
let dir = null;

function init(folder) {
  dir = folder || null;
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const old = Date.now() - KEEP_MS;
    fs.readdirSync(dir).forEach((n) => {
      const f = path.join(dir, n);
      try { if (fs.statSync(f).mtimeMs < old) fs.rmSync(f, { force: true }); } catch { /* ข้าม */ }
    });
  } catch (e) {
    console.warn(`ภาพหน้า: เก็บลงดิสก์ไม่ได้ (${e.message}) จะเก็บในหน่วยความจำอย่างเดียว`);
    dir = null;
  }
}

const fileOf = (id) => (dir && ID_OK.test(id) ? path.join(dir, `${id}.jpg`) : null);

function put(id, { crop, full }) {
  store.delete(id);
  const cropBuf = crop ? Buffer.from(crop, 'base64') : null;
  store.set(id, { crop: cropBuf, full: full ? Buffer.from(full, 'base64') : null });
  while (store.size > MAX_PAGES) store.delete(store.keys().next().value);
  const f = fileOf(id);
  if (f && cropBuf) { try { fs.writeFileSync(f, cropBuf); } catch { /* เก็บลงดิสก์ไม่ได้ ก็ยังอยู่ในหน่วยความจำ */ } }
}

function get(id, kind) {
  const mem = (store.get(id) || {})[kind];
  if (mem) return mem;
  if (kind !== 'crop') return null; // ภาพทั้งหน้าไม่เก็บลงดิสก์
  const f = fileOf(id);
  if (!f) return null;
  try { return fs.readFileSync(f); } catch { return null; }
}
const has = (id, kind) => {
  if ((store.get(id) || {})[kind]) return true;
  const f = kind === 'crop' ? fileOf(id) : null;
  return Boolean(f && fs.existsSync(f));
};

module.exports = { init, put, get, has, size: () => store.size };
