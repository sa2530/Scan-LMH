// แหล่งข้อมูลหน้า "เอกสารสแกนแหลมฉบัง": classic Outlook (โฟลเดอร์ DO LCH) + OCR ในเครื่อง แล้วถอยไปใช้ไฟล์ DEMO data/scan-lcb.json ถ้าอ่านไม่ได้
// INBOX_SOURCE=demo บังคับใช้ไฟล์ DEMO (ตัวแปรเดียวกับหน้าอื่น)
// OCR ใช้เวลานาน (ไฟล์เดียวมีหลายสิบหน้า) จึงอ่านเบื้องหลังหลายตัวพร้อมกัน คืนผลที่อ่านเสร็จแล้วทันทีพร้อมความคืบหน้า
// ผลที่อ่านแล้วจำไว้ในหน่วยความจำและเก็บลงไฟล์ในเครื่อง (local-data/scan-cache.json) เปิดหน้าเว็บ/เปิดโปรแกรมใหม่แล้วแสดงผลเดิมทันที
// แล้วตรวจอีเมลใหม่เบื้องหลัง อ่านเฉพาะจดหมายที่ยังไม่เคยอ่าน ไม่อ่านทั้งหมดซ้ำ
const fs = require('fs');
const path = require('path');
const CACHE_VERSION = 1;
const KEEP_DAYS = 62;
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

function createScanSource({ env, readData, scanner, cacheFile }) {
  const results = new Map(); // คีย์จดหมาย → { items, failed }
  let checkedAt = null; // เวลาที่ตรวจรายชื่ออีเมลสำเร็จครั้งล่าสุด

  // ผลที่เก็บไว้จากรอบก่อน (ไฟล์เสีย/เวอร์ชันไม่ตรง = เริ่มใหม่ ไม่กระทบการทำงาน)
  if (cacheFile) {
    try {
      const j = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (j && j.v === CACHE_VERSION && Array.isArray(j.results)) {
        j.results.forEach(([id, x]) => { if (id && x && Array.isArray(x.items)) results.set(id, { items: x.items }); });
        checkedAt = j.checked_at || null;
        console.log(`Scan: โหลดผลที่อ่านไว้แล้ว ${results.size} ฉบับจากไฟล์ในเครื่อง (จะอ่านเฉพาะจดหมายใหม่)`);
      }
    } catch { /* ยังไม่มีไฟล์ หรืออ่านไม่ได้ */ }
  }
  let saveTimer = null;
  function save() {
    if (!cacheFile) return;
    try {
      const cut = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      const rows = [];
      results.forEach((x, id) => {
        if (x.failed) return; // อ่านไม่สำเร็จ ไม่เก็บ ให้ลองใหม่รอบหน้า
        if (x.items.every((it) => it.received && it.received < cut)) { results.delete(id); return; } // เก่าเกิน ไม่เก็บ
        rows.push([id, { items: x.items }]);
      });
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const tmp = `${cacheFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: CACHE_VERSION, saved_at: new Date().toISOString(), checked_at: checkedAt, results: rows }));
      fs.renameSync(tmp, cacheFile);
    } catch (e) {
      console.warn(`Scan: เก็บผลลงไฟล์ไม่สำเร็จ (${e.message})`);
    }
  }
  const saveSoon = () => { if (cacheFile && !saveTimer) saveTimer = setTimeout(() => { saveTimer = null; save(); }, 1500); };
  const runs = new Map(); // days → รอบการอ่าน
  const forcedDemo = () => String(env.INBOX_SOURCE || 'outlook').toLowerCase() === 'demo';

  function demo(days, reason) {
    const done = { running: false, total: 0, done: 0 };
    return reason
      ? { ...readData('scan-lcb.json'), window_days: days, source: 'demo', source_text: `ไฟล์ DEMO data/scan-lcb.json (ใช้แทนเพราะ${reason})`, notice: reason, progress: done }
      : { ...readData('scan-lcb.json'), window_days: days, source: 'demo', source_text: 'ไฟล์ DEMO data/scan-lcb.json (ตั้งค่าให้ใช้ไฟล์ DEMO)', notice: null, progress: done };
  }

  // ภาพรวมที่ตอบหน้าเว็บทันที: ผลที่อ่านไว้แล้ว + ความคืบหน้าเฉพาะจดหมายใหม่ที่กำลังอ่าน
  function snapshot(r) {
    r = r || { mails: [], days: DEFAULT_DAYS, as_of: scanner.localToday(), phase: 'listing', todo: [], finished: 0 };
    const items = []; let done = 0;
    if (r.have) r.mails.forEach((m) => { const x = results.get(m.id); if (x) { done += 1; items.push(...x.items); } });
    else results.forEach((x) => { done += 1; items.push(...x.items); }); // ยังไม่ได้รายชื่อรอบนี้ (เพิ่งเปิดโปรแกรม): ใช้ผลที่เก็บไว้
    const reading = r.phase === 'reading';
    return {
      as_of: r.as_of, window_days: r.days, items, source: 'outlook', notice: null,
      warn: r.error ? `อ่านอีเมลใหม่ไม่ได้ตอนนี้ (${REASONS[r.error] || 'อ่านจดหมายสแกนไม่สำเร็จ'}) แสดงผลที่อ่านไว้ล่าสุด` : null,
      checked_at: checkedAt,
      source_text: `classic Outlook (จดหมายสแกนจาก FAXIMILE อ่านอย่างเดียว) อ่านไฟล์แนบด้วย OCR บนเครื่องนี้`,
      progress: reading ? { running: true, total: r.todo.length, done: Math.min(r.finished, r.todo.length) } : { running: false, total: done, done },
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
          r.finished += batch.length; saveSoon();
        } catch (e) {
          console.warn(`Scan: อ่านชุดจดหมายไม่สำเร็จ (${e.message})`); // ไม่ลงรายละเอียดเอกสาร
          batch.forEach((m) => results.set(m.id, { failed: true, items: scanner.failedItems(m, 'OCR_FAILED') }));
          r.finished += batch.length;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    r.running = false; r.phase = 'done'; save();
  }

  // prev = รอบก่อนของช่วงวันเดียวกัน: ใช้รายชื่อจดหมายเดิมตอบหน้าเว็บไปก่อนระหว่างตรวจอีเมลใหม่ (ไม่ทำให้หน้าเว็บต้องรอ)
  function start(days, prev) {
    const r = { days, at: Date.now(), as_of: scanner.localToday(), mails: prev ? prev.mails : [], have: Boolean(prev && prev.have), running: true, phase: 'listing', todo: [], finished: 0, error: null, fallback: null };
    r.listed = (async () => {
      try {
        r.mails = await scanner.listMails(env, days); r.have = true;
        checkedAt = new Date().toISOString();
      } catch (err) {
        console.warn(`Scan: อ่านรายชื่อจดหมายไม่สำเร็จ (${err.message})`);
        r.error = err.message; r.running = false; r.phase = 'done';
        r.fallback = demo(days, REASONS[err.message] || 'อ่านจดหมายสแกนไม่สำเร็จ');
        return;
      }
      r.todo = r.mails.filter((m) => { const x = results.get(m.id); return !x || x.failed; });
      if (!r.todo.length) { r.running = false; r.phase = 'done'; save(); return; }
      r.phase = 'reading';
      process(r, r.todo).catch(() => { r.running = false; r.phase = 'done'; }); // ไม่รอ: ให้ผลทยอยออก
    })();
    return r;
  }

  // ตอบทันทีจากผลที่อ่านไว้แล้ว (ช่วง 7 วันปกติ) ส่วนการตรวจอีเมลใหม่ทำเบื้องหลัง; ช่วงย้อนหลังนานกว่านั้น หรือยังไม่เคยมีผลเลย จึงรอรายชื่อจดหมายก่อน
  async function getScan(days = DEFAULT_DAYS) {
    if (forcedDemo()) return demo(days, null);
    let r = runs.get(days);
    if (!r || (!r.running && Date.now() - r.at > (r.error ? FAIL_TTL : OK_TTL))) { r = start(days, r); runs.set(days, r); }
    const instant = days === DEFAULT_DAYS && results.size > 0;
    if (!instant) await r.listed; // รอแค่รายชื่อจดหมาย (ไม่กี่วินาที) ไม่รอ OCR
    if (r.error) return instant ? snapshot(r) : r.fallback;
    return snapshot(r);
  }

  // ตรวจจดหมายใหม่ตามรอบเวลา (ค่าเริ่มต้น 15 นาที) ไม่ต้องรอให้มีคนเปิดหน้า: อ่านเฉพาะจดหมายที่ยังไม่เคยอ่าน
  function schedule(ms) {
    if (forcedDemo() || !(ms > 0)) return null;
    const timer = setInterval(() => {
      const r = runs.get(DEFAULT_DAYS);
      if (r && r.running) return; // รอบก่อนยังอ่านไม่เสร็จ ข้ามรอบนี้
      runs.set(DEFAULT_DAYS, start(DEFAULT_DAYS, r));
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
      if (!r) return results.size ? snapshot(null) : null;
      return r.error && !results.size ? r.fallback : snapshot(r);
    },
  };
}

module.exports = { createScanSource, DEFAULT_DAYS };
