// เชื่อม classic Outlook (Windows, COM) อ่านอย่างเดียว: ดึง Inbox 7 วันล่าสุด จัดประเภท และดึงเลขต่าง ๆ
// ข้อมูลจริงอยู่บนเครื่องเรา: เนื้อจดหมายผ่านแค่หน่วยความจำของเซิร์ฟเวอร์ ใช้ดึงเลขแล้วทิ้ง
// ไม่เขียนไฟล์ ไม่ส่งออกเน็ต ไม่ลง log ไม่ส่งเนื้อจดหมายไปหน้าเว็บ (หน้าเว็บได้เฉพาะหัวเรื่อง ผู้ส่ง วันที่ และเลขที่ดึงได้)
const { execFile } = require('child_process');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'read-outlook.ps1');
const DAYS = 7;
const EXTRACT_CHARS = 1500; // ใช้เนื้อช่วงต้นเท่านั้น เพื่อไม่ดึงเลขจากข้อความเก่าที่ถูกอ้างถึง

// กรองหัวเรื่องแบบกว้างใน PowerShell (ไม่สนตัวพิมพ์) แล้วจัดประเภทจริงที่นี่
const PREFILTER = 'D/O|delivery order|ETA|วันถึง|delay|reschedul|booking|บุ๊คกิ้ง|บุคกิ้ง|จองตู้|BKG|UPDATE|berth|เลื่อน|ปรับ';

// กติกาจัดประเภท (ปรับจากรูปแบบหัวเรื่องจริงในกล่องจดหมายของสายเรือ ดูหัวเรื่องเท่านั้น)
// 1) ขอ D/O  = หัวเรื่องมี D/O หรือ delivery order (งานปล่อย/แลก/จ่ายแลก D/O ทั้งหมดอยู่ในคิวเดียวกัน)
// 2) เลื่อน ETA = ประกาศอัปเดตตารางเรือ: "UPDATE SCHEDULE", "Update Berth Schedule", "Tentative berthing schedule"
//    หรือหัวเรื่องมีคำว่าเลื่อน/เปลี่ยน/ปรับ/delay ติดกับ ETA หรือ วันถึง
//    ไม่นับ "(ETA:LCH)" ที่เป็นแค่รหัสท่าในใบแจ้งค่าใช้จ่าย, "แจ้งเปลี่ยนท่านำเข้า" (เปลี่ยนท่า ไม่ใช่เปลี่ยน ETA)
//    และ "COASTAL SCHEDULE" / "SCHEDULE & CLOSING TIME" (ประกาศตารางทั่วไป)
// 3) บุ๊คกิ้ง = หัวเรื่องมี booking / BKG / บุ๊คกิ้ง / จองตู้
const RE_DO = /\bD\/O\b|\bD\.O\b|delivery\s+order/i;
const RE_BKG = /booking|บุ๊คกิ้ง|บุคกิ้ง|จองตู้|\bBKG\b/i;
const CHANGE = 'เลื่อน|ปรับ|เปลี่ยน|ยืนยัน|delay|reschedul|change|revis|postpone|advance';
const RE_ETA_CHANGE = new RegExp(`(?:\\bETA\\b|วันถึง)[^\\n]{0,30}?(?:${CHANGE})|(?:${CHANGE})[^\\n]{0,30}?(?:\\bETA\\b|วันถึง)`, 'i');
const RE_SCHEDULE_UPDATE = /UPDATE[D]?\s*SCHEDULE|UPDATE[D]?\s+BERTH\s+SCHEDULE|TENTATIVE\s+BERTHING\s+SCHEDULE|UPDATE[D]?\s+ETA/i;
const RE_ETA_PORT_ONLY = /\(\s*ETA\s*[: ]?\s*[A-Z]{3,5}(?:\/[A-Z]+)?\s*\)/i;
const RE_NOT_ETA = /เปลี่ยนท่า|COASTAL\s+SCHEDULE|CLOSING\s+TIME/i;

function classify(subject) {
  if (RE_DO.test(subject)) return 'ขอ D/O';
  const s = subject.replace(RE_ETA_PORT_ONLY, '');
  if (!RE_NOT_ETA.test(s) && (RE_SCHEDULE_UPDATE.test(s) || RE_ETA_CHANGE.test(s))) return 'เลื่อน ETA';
  if (RE_BKG.test(s)) return 'บุ๊คกิ้งใหม่';
  return null;
}

const MONTHS = {
  'ม.ค.': 1, 'มกราคม': 1, jan: 1, january: 1, 'ก.พ.': 2, 'กุมภาพันธ์': 2, feb: 2, february: 2,
  'มี.ค.': 3, 'มีนาคม': 3, mar: 3, march: 3, 'เม.ย.': 4, 'เมษายน': 4, apr: 4, april: 4,
  'พ.ค.': 5, 'พฤษภาคม': 5, may: 5, 'มิ.ย.': 6, 'มิถุนายน': 6, jun: 6, june: 6,
  'ก.ค.': 7, 'กรกฎาคม': 7, jul: 7, july: 7, 'ส.ค.': 8, 'สิงหาคม': 8, aug: 8, august: 8,
  'ก.ย.': 9, 'กันยายน': 9, sep: 9, sept: 9, september: 9, 'ต.ค.': 10, 'ตุลาคม': 10, oct: 10, october: 10,
  'พ.ย.': 11, 'พฤศจิกายน': 11, nov: 11, november: 11, 'ธ.ค.': 12, 'ธันวาคม': 12, dec: 12, december: 12,
};
const pad = (n) => String(n).padStart(2, '0');
function iso(y, m, d) {
  if (y > 2400) y -= 543; // พ.ศ. → ค.ศ.
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
const MONTH_WORDS = Object.keys(MONTHS).map((k) => k.replace(/\./g, '\\.')).join('|');
const DATE_PATTERNS = [
  [/(\d{4})-(\d{1,2})-(\d{1,2})/, (m) => iso(+m[1], +m[2], +m[3])],
  [/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (m) => iso(+m[3], +m[2], +m[1])], // วัน/เดือน/ปี
  [new RegExp(`(\\d{1,2})\\s*(${MONTH_WORDS})\\s*(\\d{4})`, 'i'), (m) => iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1])],
  [new RegExp(`\\b(${MONTH_WORDS})\\s*[/-]\\s*(\\d{1,2})\\s*[/-]\\s*(\\d{4})`, 'i'), (m) => iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2])], // NOV/19/2026
];
function firstDate(win) {
  let best = null;
  DATE_PATTERNS.forEach(([re, fn]) => {
    const m = re.exec(win);
    if (m && (best === null || m.index < best.index)) {
      const v = fn(m);
      if (v) best = { index: m.index, value: v };
    }
  });
  return best ? best.value : null;
}
// วันที่ ETA: หาหลังคำว่า ETA / วันถึง ("ETA BKK (...) ON 19/11/2026") ถ้าไม่พบ ลองหาก่อนคำนั้น ("NOV/19/2026 ... VESSEL ETA LCH")
function etaDate(text) {
  const anchors = [...text.matchAll(/\bETA\b|วันถึง/gi)];
  for (const a of anchors) {
    const d = firstDate(text.slice(a.index, a.index + 120));
    if (d) return d;
  }
  for (const a of anchors) {
    const d = firstDate(text.slice(Math.max(0, a.index - 40), a.index));
    if (d) return d;
  }
  return null;
}

function extract(text) {
  const container = (text.match(/\b[A-Z]{4}\d{7}\b/) || [])[0] || '';

  // เลข B/L รูปแบบสายเรือ เช่น H + ตัวอักษร 3-5 ตัว + ตัวเลข 9-12 ตัว (ตัวอย่างในโปรเจกต์: HASLS21261100079)
  let bl = (text.match(/\bH[A-Z]{3,5}\d{9,12}\b/) || [])[0] || '';
  if (!bl) bl = (text.match(/\bBL-[A-Z0-9-]{4,}\b/i) || [])[0] || '';
  if (!bl) {
    const labeled = text.match(/\b(?:B\/L|BL|Bill of Lading)\s*(?:No\.?|Number|#|เลขที่)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{5,})/i);
    if (labeled && /\d/.test(labeled[1])) bl = labeled[1].toUpperCase();
  }

  // เลขเที่ยว: "V.2611S", "voy 2611S", "เที่ยว DY-046" หรือรูปแบบรหัสเที่ยวเดี่ยว ๆ เช่น 2611S
  let voyage = (text.match(/(?:\bvoy(?:age)?\.?|\bV\.?|เที่ยว)\s*(\d{3,4}[A-Z]?|[A-Z]{1,3}-?\d{2,4}[A-Z]?)(?![A-Za-z0-9])/i) || [])[1] || '';
  if (!voyage) voyage = (text.match(/\b[A-Z]{2,3}-\d{3,4}\b/) || [])[0] || '';
  if (!voyage) voyage = (text.match(/(?<![A-Za-z0-9])\d{4}[SNEW](?![A-Za-z0-9])/) || [])[0] || '';
  voyage = voyage.toUpperCase();

  let vessel = '';
  const mv = text.match(/\bM\/?V\.?\s*([A-Z][A-Za-z0-9-]*(?:\s+[A-Z][A-Za-z0-9-]*){0,3})/);
  if (mv) {
    vessel = mv[1].trim().replace(/\s+V$/, '');
    if (voyage) vessel = vessel.replace(new RegExp(`\\s*\\b${voyage.split('-')[0]}\\b.*$`), '').trim();
    vessel = vessel ? `MV ${vessel}` : '';
  }

  let pol = ''; let pod = '';
  const route = text.match(/จาก\s*([A-Z]{3,5})\s*ไป\s*([A-Z]{3,5})/)
    || text.match(/\bFROM\s+([A-Z]{5})\s+TO\s+([A-Z]{5})\b/)
    || text.match(/\b([A-Z]{3,5})\s*(?:→|->|–)\s*([A-Z]{3,5})\b/);
  if (route) { pol = route[1]; pod = route[2]; }

  const eq = text.match(/(?<![0-9])(20|40)\s*'?\s*(GP|HC|HQ|DC|RF|OT|FR)\b/i);
  const equipment = eq ? `${eq[1]}${eq[2].toUpperCase()}` : '';

  return { container, bl, voyage, vessel, pol, pod, equipment, eta: etaDate(text) };
}

const DRAFTS = {
  'ขอ D/O': (f) => `เรียน ฝ่ายเอกสาร ได้รับคำขอ D/O${f.container ? ` ของตู้ ${f.container}` : ''}${f.bl ? ` ใบ ${f.bl}` : ''} แล้ว จะตรวจสถานะตู้ในพอร์ทัลก่อนดำเนินการ`,
  'เลื่อน ETA': (f) => `เรียน ฝ่ายปฏิบัติการ ได้รับแจ้ง ETA ของ ${f.vessel || 'เรือ'}${f.voyage ? ` เที่ยว ${f.voyage}` : ''} แล้ว จะตรวจตารางในพอร์ทัลก่อนอัปเดต`,
  'บุ๊คกิ้งใหม่': (f) => `เรียน ฝ่ายบุ๊คกิ้ง ได้รับคำขอจอง${f.bl ? ` ${f.bl}` : ''}${f.container ? ` ตู้ ${f.container}` : ''} แล้ว จะตรวจกับข้อมูลในพอร์ทัลก่อนบันทึก`,
};

function links(f) {
  const out = [];
  if (f.container) out.push({ label: f.container, href: `/lookup?q=${encodeURIComponent(f.container)}` });
  if (f.bl) out.push({ label: f.bl, href: `/lookup?q=${encodeURIComponent(f.bl)}` });
  if (f.voyage) out.push({ label: `ตารางเรือ ${f.voyage}`, href: '/schedule' });
  return out;
}

// แปลงจดหมายดิบ (อยู่ในหน่วยความจำ) เป็นรายการแบบเดียวกับ data/inbox-emails.json โดยไม่เก็บเนื้อจดหมาย
function toItems(raw) {
  const items = [];
  raw.forEach((m) => {
    const subject = String(m.subject || '');
    const kind = classify(subject);
    if (!kind) return;
    const f = extract(`${subject}\n${String(m.body || '').slice(0, EXTRACT_CHARS)}`);
    const summary = [
      f.bl && `B/L ${f.bl}`, f.container && `ตู้ ${f.container}`,
      f.vessel && `${f.vessel}${f.voyage ? ` ${f.voyage}` : ''}`,
      f.pol && f.pod && `${f.pol}→${f.pod}`, f.equipment,
    ].filter(Boolean).join(' · ') || 'ไม่พบเลขที่ดึงได้ในจดหมาย';
    items.push({
      id: `EM-OL-${pad(items.length + 1)}`,
      subject,
      from: m.sender,
      sender: m.sender,
      received: m.received,
      kind,
      // ธงเสร็จแล้วใน Outlook = ทำแล้ว, ยังไม่อ่าน = ใหม่, นอกนั้น = รอตรวจ
      status: m.flag === 1 ? 'ทำแล้ว' : m.unread ? 'ใหม่' : 'รอตรวจ',
      bl: f.bl,
      container: f.container,
      vessel: f.vessel,
      voyage: f.voyage,
      event_date: kind === 'เลื่อน ETA' ? (f.eta || '') : m.received,
      pol: f.pol,
      pod: f.pod,
      equipment: f.equipment,
      summary,
      links: links(f),
      draft_reply: DRAFTS[kind](f),
    });
  });
  return items;
}

function readRaw() {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('NOT_WINDOWS'));
    execFile('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT,
      '-Days', String(DAYS), '-Max', '1000', '-Pattern', PREFILTER,
    ], { windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || '').trim().split(/\s/)[0] || 'OUTLOOK_FAILED'));
      try {
        resolve(JSON.parse(String(stdout).replace(/^﻿/, '')));
      } catch (e) {
        reject(new Error('OUTLOOK_BAD_OUTPUT'));
      }
    });
  });
}

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// คืนรูปแบบเดียวกับ data/inbox-emails.json (as_of, window_days, items)
async function readOutlookInbox() {
  const raw = await readRaw();
  return { as_of: localToday(), window_days: DAYS, items: toItems(raw), scanned_matches: raw.length };
}

module.exports = { readOutlookInbox, classify, extract, toItems };
