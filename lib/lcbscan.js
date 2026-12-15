// หน้า "เอกสารแสกนแหลมฉบัง": จดหมายที่สแกนเข้ามาจาก FAXIMILE = เอกสารถูกสแกนที่แหลมฉบังแล้ว
// รวมจดหมายหลายฉบับของ B/L เดียวกัน (เช่น หน้า 1/2 และ 2/2) เป็นแถวเดียว ค้นหาได้ด้วยเลข B/L
// ค่าที่ไม่พบหรืออ่านไม่ชัดจะติดธง "ต้องตรวจ" ไม่เดาค่า ไม่เขียนอะไรลงไฟล์
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAY_MS = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const mailOf = (m) => m.mail_id || m.id; // หลายแถวมาจากจดหมายฉบับเดียวกันได้ (PDF หลายหน้า)
const norm = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
const { matchBl } = require('./blmaster');
const READ_ERRORS = {
  PDF_RENDERER_MISSING: 'อ่านไฟล์ PDF ไม่ได้ ยังไม่ได้ติดตั้ง pypdfium2 สำหรับ OCR',
  IMAGE_UNREADABLE: 'เปิดไฟล์แนบเป็นรูปไม่ได้',
  OCR_FAILED: 'OCR อ่านไฟล์แนบไม่สำเร็จ',
};

function buildLcbScan(scan, { containers }, master = null) {
  const asOf = scan.as_of;
  const windowDays = scan.window_days || 7;
  const from = toMs(asOf) - (windowDays - 1) * DAY_MS;

  // เทียบเลข B/L ที่ OCR อ่านได้ทีละแผ่นกับรายการจาก portal API (ถ้ามี) แล้วแก้ให้ตรงก่อนรวมแถว
  const matched = (scan.items || []).map((m) => {
    const r = m.bl ? matchBl(m.bl, master) : null;
    if (!r) return m;
    return { ...m, bl: r.bl, bl_read: m.bl, bl_status: r.status, bl_near: r.near };
  });

  const mails = matched
    .filter((m) => toMs(m.received) >= from && toMs(m.received) <= toMs(asOf))
    .sort((a, b) => `${b.received} ${b.received_time || ''}`.localeCompare(`${a.received} ${a.received_time || ''}`));

  // รวมตาม B/L (จดหมายที่อ่าน B/L ไม่ได้ไม่รวมกับใคร)
  const groups = new Map();
  mails.forEach((m) => {
    const key = m.bl ? norm(m.bl) : `__${m.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });

  const items = [...groups.values()].map((list) => {
    const latest = list[0];
    const bl = (list.find((m) => m.bl) || {}).bl || '';

    // อ่านเฉพาะเลข B/L: ธงมีแค่ อ่านไฟล์ไม่ได้ / ไม่พบเลข / เลขอ่านไม่ชัด (ไม่เดาค่า)
    const checks = [];
    list.forEach((m) => { if (m.read_error) checks.push(READ_ERRORS[m.read_error] || 'อ่านไฟล์แนบไม่สำเร็จ'); });
    // ผลเทียบกับ portal: verified/corrected = เลขนี้มีจริงใน portal จึงไม่ต้องดูความชัดของ OCR อีก
    const stat = list.find((m) => m.bl_status === 'suggest' || m.bl_status === 'unmatched') || {};
    const status = list.some((m) => m.bl_status === 'verified') ? 'verified'
      : list.some((m) => m.bl_status === 'corrected') ? 'corrected' : (stat.bl_status || '');
    const readAs = [...new Set(list.filter((m) => m.bl_status === 'corrected').map((m) => m.bl_read))];
    if (!bl) checks.push('ไม่พบเลข B/L ในเอกสาร ตรวจกับต้นฉบับ');
    else if (status === 'unmatched') checks.push('ไม่พบเลข B/L นี้ใน portal (ขาเข้า LAEM CHABANG) ตรวจเลขกับต้นฉบับ');
    else if (status === 'suggest') checks.push(`เลขนี้ไม่ตรงกับ portal ใกล้เคียง ${(stat.bl_near || []).join(', ')} ตรวจกับต้นฉบับ`);
    // ไม่มีผลเทียบ portal: ถ้าแผ่นใดแผ่นหนึ่งของ B/L เดียวกันอ่านได้ชัด (ไม่ติดธง) ถือว่าเลขนี้ยืนยันแล้ว ติดธงเมื่ออ่านไม่ชัดทุกแผ่นเท่านั้น
    else if (!status && list.every((m) => (m.low_confidence || []).includes('bl'))) checks.push('อ่านเลข B/L ไม่ชัด ตรวจกับต้นฉบับ');

    return {
      id: latest.id,
      bl,
      scanned: true,
      scanned_label: 'ส่งไปแหลมฉบังแล้ว',
      sent_date_label: thaiDate(latest.received),
      sent_time_label: latest.received_time ? `${latest.received_time} น.` : '',
      scanned_at_label: `${thaiDate(latest.received)}${latest.received_time ? ` · ${latest.received_time} น.` : ''}`,
      received: latest.received,
      mail_count: new Set(list.map(mailOf)).size,
      // แผ่นที่ (หน้าที่ในไฟล์สแกน) ของจดหมายล่าสุด B/L เดียวกันอาจอยู่หลายแผ่น (ใบ D/O แยกตามตู้)
      sheets: [...new Set(list.filter((m) => mailOf(m) === mailOf(latest) && m.page).map((m) => m.page))].sort((a, b) => a - b),
      sheet: latest.page || 0,
      sheet_total: latest.page_count || 0,
      subjects: [...new Set(list.map((m) => m.subject))],
      sender: latest.sender,
      attachment: latest.attachment,
      checks,
      needs_check: checks.length > 0,
      portal_status: status || null, // verified ตรงกับ portal | corrected แก้ตาม portal | suggest | unmatched
      portal_read_as: status === 'verified' ? [] : readAs.slice(0, 3), // เลขที่ OCR อ่านได้ก่อนแก้ (โชว์ให้ตรวจย้อนได้)
    };
  }).sort((a, b) => (b.received.localeCompare(a.received)) || String(b.scanned_at_label).localeCompare(String(a.scanned_at_label)) || a.id.localeCompare(b.id));

  return {
    title: 'เอกสารแสกนแหลมฉบัง',
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    total: items.length,
    mail_count: new Set(mails.map(mailOf)).size,
    // ความคืบหน้าการ OCR (อ่านเบื้องหลัง): ผลที่เห็นอาจยังไม่ครบจนกว่า running จะเป็น false
    progress: scan.progress || { running: false, total: new Set(mails.map(mailOf)).size, done: new Set(mails.map(mailOf)).size },
    needs_check: items.filter((i) => i.needs_check).length,
    portal: master
      ? {
          enabled: true, count: master.count, fetched_at: master.fetched_at, from: master.from, to: master.to,
          verified: items.filter((i) => i.portal_status === 'verified').length,
          corrected: items.filter((i) => i.portal_status === 'corrected').length,
          suggest: items.filter((i) => i.portal_status === 'suggest').length,
          unmatched: items.filter((i) => i.portal_status === 'unmatched').length,
        }
      : { enabled: false },
    latest_label: items.length ? thaiDate(mails[0].received) : null,
    items,
  };
}

module.exports = { buildLcbScan };
