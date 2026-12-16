// อ่านจดหมายสแกนจากโฟลเดอร์ DO LCH ใน classic Outlook (ผู้ส่งชื่อ FAXIMILE ที่มีไฟล์แนบ) แล้ว OCR ไฟล์แนบบนเครื่องนี้
// ดึงเฉพาะ ชื่อเรือ เที่ยว เลข B/L Cnee แล้วทิ้งข้อความ OCR ทันที ไม่ส่งออกอินเทอร์เน็ต ไม่ลง log
// ไฟล์แนบถูกบันทึกชั่วคราวในโฟลเดอร์ใหม่ใต้โฟลเดอร์ชั่วคราวของระบบ (Outlook ต้องมีไฟล์ให้ OCR) แล้วลบทิ้งใน finally ทุกครั้ง
// ตำแหน่งจดหมาย: SCAN_PLACES = "กล่องจดหมาย|โฟลเดอร์;กล่องจดหมาย|โฟลเดอร์" (โฟลเดอร์ Inbox = กล่องจดหมายเข้า) ผู้ส่ง: SCAN_SENDER_NAME
// ค่าเริ่มต้น: กล่องจดหมายเข้า (Inbox) ของกล่องจดหมายหลัก ชื่อกล่องจดหมาย/โฟลเดอร์ของแต่ละเครื่องตั้งใน local-settings.cmd (ไม่ขึ้น GitHub)
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { extractBlPages } = require('./scanfields');
const { loadMaster, matchBl } = require('./blmaster');
const pageImages = require('./pageimages');

const ROOT = path.join(__dirname, '..');
const PS_SCRIPT = path.join(ROOT, 'scripts', 'read-scan-mail.ps1');
const OCR_SCRIPT = path.join(ROOT, 'scripts', 'ocr_scan.py');
const IMAGES_SCRIPT = path.join(ROOT, 'scripts', 'page_images.py');
const GLYPH_SCRIPT = path.join(ROOT, 'scripts', 'glyph_read.py');
const GLYPH_FILE = path.join(ROOT, 'local-data', 'glyphs.npz'); // แม่แบบตัวอักษร เก็บในเครื่องเท่านั้น (local-data ไม่ขึ้น GitHub)

// ตำแหน่งโมเดล OCR และ Python อ่านจากตัวแปรสภาพแวดล้อมก่อน ไม่งั้นใช้ชุดฝึกใน samples
const OCR_HOME = path.join(ROOT, 'samples', 'ocr-demo-work', 'ocr-demo');
const ocrModel = (env) => env.OCR_MODEL_DIR || path.join(OCR_HOME, 'model');
const ocrPython = (env) => env.OCR_PYTHON || path.join(OCR_HOME, '.venv', 'Scripts', 'python.exe');
const DEFAULT_PLACES = '|Inbox'; // ว่าง = กล่องจดหมายหลัก
const senderName = (env) => env.SCAN_SENDER_NAME || 'FAXIMILE';
const places = (env) => {
  const raw = env.SCAN_PLACES || DEFAULT_PLACES;
  return raw.split(';').map((p) => p.split('|').map((x) => x.trim())).filter((p) => p[1]).map(([store, folder]) => ({ store, folder }));
};

const run = (file, args, opts) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', ...opts }, (err, stdout, stderr) => {
    if (err) return reject(Object.assign(new Error(String(stderr || '').trim().split(/\s/)[0] || 'FAILED'), { cause: err }));
    resolve(String(stdout).replace(/^﻿/, ''));
  });
});

const pad = (n) => String(n).padStart(2, '0');
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const mailKey = (id) => `SC-${crypto.createHash('sha1').update(id).digest('hex').slice(0, 8)}`;
const psBase = (env, mode, p = {}) => {
  const a = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS_SCRIPT, '-Mode', mode, '-Sender', senderName(env)];
  if (p.folder) { if (p.store) a.push('-Store', p.store); a.push('-Folder', p.folder); }
  return a;
};

// รายชื่อจดหมายสแกนในช่วง days วันล่าสุด (เร็ว: ไม่เปิดเนื้อ ไม่บันทึกไฟล์) ใหม่ → เก่า
async function listMails(env, days) {
  if (process.platform !== 'win32') throw new Error('NOT_WINDOWS');
  if (!fs.existsSync(ocrPython(env)) || !fs.existsSync(path.join(ocrModel(env), 'det.onnx'))) throw new Error('OCR_UNAVAILABLE');
  // อ่านทุกตำแหน่งที่ตั้งไว้ ถ้าบางที่หาไม่เจอ (เช่นกล่องจดหมายไม่ได้เปิดอยู่) ข้ามที่นั้นไป ต่อเมื่อไม่ได้สักที่จึงถือว่าล้มเหลว
  const all = []; let firstError = null; let okCount = 0;
  for (const p of places(env)) {
    try {
      const out = await run('powershell.exe', [...psBase(env, 'list', p), '-Days', String(days)], { timeout: 120000 });
      all.push(...JSON.parse(out)); okCount += 1;
    } catch (e) {
      firstError = firstError || (['OUTLOOK_UNAVAILABLE', 'OUTLOOK_READ_FAILED', 'FOLDER_NOT_FOUND'].includes(e.message) ? e.message : 'OUTLOOK_READ_FAILED');
      console.warn(`Scan: อ่านตำแหน่ง ${p.folder} ไม่สำเร็จ (${e.message})`);
    }
  }
  if (!okCount) throw new Error(firstError || 'FOLDER_NOT_FOUND');
  const seen = new Set();
  return all.filter((m) => !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => `${b.received} ${b.time}`.localeCompare(`${a.received} ${a.time}`))
    .map((m) => ({ ...m, key: mailKey(m.id) }));
}

// แถวเดียวสำหรับจดหมายที่อ่านไม่สำเร็จ ให้คนเห็นและตรวจเอง ไม่ทิ้งเงียบ ๆ
const failedItems = (m, code) => [{
  id: `${m.key}-p1`, mail_id: m.key, subject: m.subject, sender: m.sender, received: m.received, received_time: m.time,
  attachment: '', page: 0, page_count: 0, bl: '', low_confidence: [], read_error: code,
}];

// ส่งออกไฟล์แนบของจดหมายชุดหนึ่ง → OCR → ดึงค่า → ลบไฟล์ชั่วคราว คืน Map(id จดหมาย → { items })
async function readBatch(env, mails) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lcb-scan-'));
  try {
    const exported = JSON.parse(await run('powershell.exe', [...psBase(env, 'export'), '-Ids', mails.map((m) => m.id).join(','), '-OutDir', dir], { timeout: 180000 }));
    const paths = exported.flatMap((e) => e.files.map((f) => f.path));
    let ocr = [];
    if (paths.length) ocr = JSON.parse(await run(ocrPython(env), ['-I', OCR_SCRIPT, ocrModel(env), ...paths], { timeout: 900000 }));
    const byPath = new Map(ocr.map((r) => [r.file, r]));
    const byId = new Map(exported.map((e) => [e.id, e.files]));

    const master = loadMaster();
    const imageJobs = [];
    const out = new Map();
    const pageRecs = []; // { file, page, rect, rec, item? } ทุกหน้าที่อ่านเลขได้ ใช้ทำแม่แบบตัวอักษรและอ่านซ้ำ
    const attach = [];   // ผูกผลอ่านจากแม่แบบเข้ากับแถวของหน้านั้น
    mails.forEach((m) => {
      const files = byId.get(m.id) || [];
      const base = { mail_id: m.key, subject: m.subject, sender: m.sender, received: m.received, received_time: m.time, attachment: files.map((f) => f.name).join(', ') };
      const records = [];
      let readError = files.length ? null : 'IMAGE_UNREADABLE';
      let pdfPages = 0;
      files.forEach((f) => {
        const r = byPath.get(f.path);
        if (!r || !r.ok) { readError = readError || (r && r.error) || 'OCR_FAILED'; return; }
        pdfPages += r.pages.length;
        const recs = extractBlPages(r.pages, r.alts || [], r.boxes || []);
        records.push(...recs);
        recs.forEach((rec) => { rec.file = f.path; rec.rect = (r.rects || [])[rec.page - 1] || null; pageRecs.push(rec); });
      });
      if (!records.length) {
        // อ่านไม่ได้หรือไม่พบข้อมูลสักช่อง: ยังโชว์แถวให้คนตรวจ
        out.set(m.id, { items: [{ id: `${m.key}-p1`, ...base, page: 0, page_count: pdfPages, bl: '', low_confidence: [], read_error: readError }] });
        return;
      }
      out.set(m.id, { items: records.map((rec) => { const it = { id: `${m.key}-p${rec.page}`, ...base, page: rec.page, page_count: pdfPages, bl: rec.bl, bl_alts: rec.bl_alts || [], low_confidence: rec.low_confidence, read_error: readError }; attach.push([rec, it]); return it; }) });
    });
    // แม่แบบหน้าตาตัวอักษร: เรียนจากหน้าที่ตรง portal เป๊ะ แล้วอ่านซ้ำหน้าที่ยังไม่ตรง (ช่วยเฉพาะตัวที่ OCR สลับ เช่น 0/6/9, J/S) ผลยังต้องตรง portal เป๊ะ
    const statusOf = (rec) => (master ? matchBl([rec.bl, ...(rec.bl_alts || [])], master) : null);
    await glyphPass(env, dir, pageRecs, statusOf, attach);
    // หน้าที่ยังไม่แน่ใจ (ไม่ตรง portal เป๊ะ / อ่านไม่ชัด): เก็บภาพให้คนตรวจ ต้องทำตอนนี้ก่อนไฟล์แนบถูกลบ
    const needByFile = new Map();
    pageRecs.forEach((rec) => {
      const mm = master ? matchBl([rec.bl, ...(rec.bl_alts || [])], master, rec.glyph) : null;
      const need = mm ? mm.status !== 'verified' : (rec.low_confidence || []).includes('bl');
      if (!need) return;
      const owner = attach.find(([x]) => x === rec);
      if (!owner) return;
      if (!needByFile.has(rec.file)) needByFile.set(rec.file, []);
      needByFile.get(rec.file).push({ page: rec.page, rect: rec.rect, id: owner[1].id });
    });
    needByFile.forEach((pages, file) => imageJobs.push({ file, pages }));
    await storeImages(env, dir, imageJobs);
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true }); // ลบไฟล์แนบชั่วคราวทิ้งทุกครั้ง แม้เกิดข้อผิดพลาด
  }
}

// เรียนแม่แบบตัวอักษรจากหน้าที่ตรง portal เป๊ะ แล้วอ่านซ้ำหน้าที่ยังไม่ตรง ผลใส่ rec.glyph และ item.bl_glyph
// ถ้าทำไม่สำเร็จแค่ไม่มีตัวช่วย ไม่กระทบการอ่านปกติ
async function glyphPass(env, dir, pageRecs, statusOf, attach) {
  if (!GLYPH_SCRIPT || env.SCAN_GLYPH === '0') return;
  try {
    const train = [], read = [];
    pageRecs.forEach((rec) => {
      if (!rec.rect) return;
      const mm = statusOf(rec);
      if (!mm) return;
      if (mm.status === 'verified') { if (mm.bl.length === 16) train.push({ file: rec.file, page: rec.page, rect: rec.rect, truth: mm.bl }); }
      else read.push({ file: rec.file, page: rec.page, rect: rec.rect });
    });
    if (!train.length && !read.length) return;
    const reqFile = path.join(dir, 'glyph-request.json');
    fs.writeFileSync(reqFile, JSON.stringify({ templates: GLYPH_FILE, train, read }));
    const got = JSON.parse(await run(ocrPython(env), ['-I', GLYPH_SCRIPT, reqFile], { timeout: 300000 }));
    const by = new Map(got.map((g) => [`${g.file}|${g.page}`, g.read]));
    pageRecs.forEach((rec) => { const g = by.get(`${rec.file}|${rec.page}`); if (g) rec.glyph = g; });
    attach.forEach(([rec, item]) => { if (rec.glyph) item.bl_glyph = rec.glyph; });
  } catch (e) {
    console.warn(`Scan: อ่านเทียบแม่แบบตัวอักษรไม่สำเร็จ (${e.message})`);
  }
}

// ตัดภาพหน้าที่ไม่แน่ใจเก็บในหน่วยความจำ (ไม่เขียนลงดิสก์ถาวร) ถ้าตัดไม่สำเร็จ แค่ไม่มีภาพให้ดู ไม่กระทบการอ่านเลข
async function storeImages(env, dir, jobs) {
  if (!jobs.length) return;
  try {
    const reqFile = path.join(dir, 'images-request.json');
    fs.writeFileSync(reqFile, JSON.stringify(jobs.map((j) => ({ file: j.file, pages: j.pages.map(({ page, rect }) => ({ page, rect })) }))));
    const got = JSON.parse(await run(ocrPython(env), ['-I', IMAGES_SCRIPT, reqFile], { timeout: 300000 }));
    const idOf = new Map(jobs.flatMap((j) => j.pages.map((p) => [`${j.file}|${p.page}`, p.id])));
    got.forEach((g) => { const id = idOf.get(`${g.file}|${g.page}`); if (id && g.crop) pageImages.put(id, { crop: g.crop, full: g.full }); });
  } catch (e) {
    console.warn(`Scan: ตัดภาพหน้าที่ไม่แน่ใจไม่สำเร็จ (${e.message})`);
  }
}

// ลบโฟลเดอร์ชั่วคราวของเราที่ค้างจากรอบก่อน (เช่นปิดเซิร์ฟเวอร์ระหว่างอ่าน) เรียกตอนเริ่มเซิร์ฟเวอร์
function cleanStale() {
  try {
    fs.readdirSync(os.tmpdir()).filter((n) => /^lcb-scan-/.test(n)).forEach((n) => fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true }));
  } catch { /* ไม่เป็นไร */ }
}

module.exports = { listMails, readBatch, failedItems, localToday, cleanStale };
