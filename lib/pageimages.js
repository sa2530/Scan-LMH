// ภาพหน้าที่ไม่แน่ใจ (ภาพตัดช่อง B/L NO. + ภาพทั้งหน้าย่อ) ให้คนตรวจกับต้นฉบับ
// เก็บในหน่วยความจำเท่านั้น (ไม่เขียนลงดิสก์) จำกัดจำนวนหน้า เก่าสุดหลุดก่อน หายไปเมื่อปิดโปรแกรม
const MAX_PAGES = 400;
const store = new Map(); // id หน้า → { crop: Buffer, full: Buffer }

function put(id, { crop, full }) {
  store.delete(id);
  store.set(id, { crop: crop ? Buffer.from(crop, 'base64') : null, full: full ? Buffer.from(full, 'base64') : null });
  while (store.size > MAX_PAGES) store.delete(store.keys().next().value);
}
const get = (id, kind) => (store.get(id) || {})[kind] || null;
const has = (id, kind) => Boolean(get(id, kind));

module.exports = { put, get, has, size: () => store.size };
