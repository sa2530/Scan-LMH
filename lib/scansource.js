// แหล่งข้อมูลหน้า "เอกสารแสกนแหลมฉบัง": classic Outlook (โฟลเดอร์ DO LCH) + OCR ในเครื่อง แล้วถอยไปใช้ไฟล์ DEMO data/scan-lcb.json ถ้าอ่านไม่ได้
// INBOX_SOURCE=demo บังคับใช้ไฟล์ DEMO (ตัวแปรเดียวกับหน้าอื่น)
// OCR ใช้เวลานาน (ไฟล์เดียวมีหลายสิบหน้า) จึงอ่านเบื้องหลังหลายตัวพร้อมกัน คืนผลที่อ่านเสร็จแล้วทันทีพร้อมความคืบหน้า
// ผลที่อ่านแล้วจำไว้ในหน่วยความจำเท่านั้น (ไม่เขียนลงดิสก์) เปิดใหม่ครั้งถัดไปอ่านเฉพาะจดหมายใหม่
const OK_TTL = 3 * 60 * 1000; // รอบเดิมเสร็จแล้ว ผ่านไป 3 นาทีค่อยตรวจจดหมายใหม่
const FAIL_TTL = 15 * 1000;
const DEFAULT_DAYS = 7;
const BATCH = 3; // จดหมายต่อหนึ่งชุด
const CONCURRENCY = 4; // จำนวนชุดที่อ่านพร้อมกัน

const REASONS = {
  OUTLOOK_UNAVAILABLE: 'เปิด classic Outlook ไม่ได้',
  OUTLOOK_READ_FAILED: 'อ่านจดหมายจาก classic Outlook ไม่สำเร็จ',
  FOLDER_NOT_FOUND: 'ไม่พบกล่องจดหมายหรือโฟลเดอร์ที่ตั้งค่าไว้ใน Outlook (SCAN_PLACES)',
  OCR_UNAVAILABLE: 'ไม่พบโมเดล OCR บนเครื่องนี้',
  NOT_WINDOWS: 'เครื่องนี้ไม่ใช่ Windows',
};

function createScanSource({ env, readData, scanner }) {
  const results = new Map(); // คีย์จดหมาย → { items, failed }
  const runs = new Map(); // days → รอบการอ่าน
  const forcedDemo = () => String(env.INBOX_SOURCE || 'outlook').toLowerCase() === 'demo';

  function demo(days, reason) {
    const done = { running: false, total: 0, done: 0 };
    return reason
      ? { ...readData('scan-lcb.json'), window_days: days, source: 'demo', source_text: `ไฟล์ DEMO data/scan-lcb.json (ใช้แทนเพราะ${reason})`, notice: reason, progress: done }
      : { ...readData('scan-lcb.json'), window_days: days, source: 'demo', source_text: 'ไฟล์ DEMO data/scan-lcb.json (ตั้งค่าให้ใช้ไฟล์ DEMO)', notice: null, progress: done };
  }

  function snapshot(r) {
    const items = []; let done = 0;
    r.mails.forEach((m) => { const x = results.get(m.id); if (x) { done += 1; items.push(...x.items); } });
    return {
      as_of: r.as_of, window_days: r.days, items, source: 'outlook', notice: null,
      source_text: `classic Outlook (จดหมายสแกนจาก FAXIMILE ${r.days} วันล่าสุด อ่านอย่างเดียว) อ่านไฟล์แนบด้วย OCR บนเครื่องนี้`,
      progress: { running: r.running, total: r.mails.length, done },
    };
  }

  async function process(r, todo) {
    const queue = [];
    for (let i = 0; i < todo.length; i += BATCH) queue.push(todo.slice(i, i + BATCH));
    const worker = async () => {
      while (queue.length) {
        const batch = queue.shift();
        try {
          const out = await scanner.readBatch(env, batch);
          batch.forEach((m) => results.set(m.id, out.get(m.id) || { failed: true, items: scanner.failedItems(m, 'OCR_FAILED') }));
        } catch (e) {
          console.warn(`Scan: อ่านชุดจดหมายไม่สำเร็จ (${e.message})`); // ไม่ลงรายละเอียดเอกสาร
          batch.forEach((m) => results.set(m.id, { failed: true, items: scanner.failedItems(m, 'OCR_FAILED') }));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    r.running = false;
  }

  function start(days) {
    const r = { days, at: Date.now(), as_of: scanner.localToday(), mails: [], running: true, error: null, fallback: null };
    r.listed = (async () => {
      try {
        r.mails = await scanner.listMails(env, days);
      } catch (err) {
        console.warn(`Scan: ใช้ไฟล์ DEMO แทน (${err.message})`);
        r.error = err.message; r.running = false;
        r.fallback = demo(days, REASONS[err.message] || 'อ่านจดหมายสแกนไม่สำเร็จ');
        return;
      }
      const todo = r.mails.filter((m) => { const x = results.get(m.id); return !x || x.failed; });
      if (!todo.length) { r.running = false; return; }
      process(r, todo).catch(() => { r.running = false; }); // ไม่รอ: ให้ผลทยอยออก
    })();
    return r;
  }

  async function getScan(days = DEFAULT_DAYS) {
    if (forcedDemo()) return demo(days, null);
    let r = runs.get(days);
    if (!r || (!r.running && Date.now() - r.at > (r.error ? FAIL_TTL : OK_TTL))) { r = start(days); runs.set(days, r); }
    await r.listed; // รอแค่รายชื่อจดหมาย (ไม่กี่วินาที) ไม่รอ OCR
    return r.error ? r.fallback : snapshot(r);
  }

  // ตรวจจดหมายใหม่ตามรอบเวลา (ค่าเริ่มต้น 15 นาที) ไม่ต้องรอให้มีคนเปิดหน้า: อ่านเฉพาะจดหมายที่ยังไม่เคยอ่าน
  function schedule(ms) {
    if (forcedDemo() || !(ms > 0)) return null;
    const timer = setInterval(() => {
      const r = runs.get(DEFAULT_DAYS);
      if (r && r.running) return; // รอบก่อนยังอ่านไม่เสร็จ ข้ามรอบนี้
      runs.set(DEFAULT_DAYS, start(DEFAULT_DAYS));
    }, ms);
    timer.unref();
    return timer;
  }

  return {
    getScan,
    schedule,
    warmUp: () => {
      if (forcedDemo()) return Promise.resolve();
      if (scanner.cleanStale) scanner.cleanStale(); // ก่อนเริ่มอ่าน ยังไม่มีงานค้างของรอบนี้
      return getScan(DEFAULT_DAYS).catch(() => {});
    },
    peekScan: () => {
      if (forcedDemo()) return demo(DEFAULT_DAYS, null);
      const r = runs.get(DEFAULT_DAYS);
      if (!r) return null;
      return r.error ? r.fallback : snapshot(r);
    },
  };
}

module.exports = { createScanSource, DEFAULT_DAYS };
