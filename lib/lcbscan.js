// หน้า "เอกสารสแกนแหลมฉบัง": จดหมายที่สแกนเข้ามาจาก FAXIMILE = เอกสารถูกสแกนที่แหลมฉบังแล้ว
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

  // เทียบเลข B/L ที่ OCR อ่านได้ทีละแผ่น (ทุกแบบที่อ่านได้) กับรายการจาก portal API (ถ้ามี) ยืนยันเฉพาะเลขที่ตรงเป๊ะ ไม่แก้เลขให้เอง
  const matched = (scan.items || []).map((m) => {
    const r = m.bl ? matchBl([m.bl, ...(m.bl_alts || [])], master, m.bl_glyph) : null;
    if (!r) return m;
    return { ...m, bl: r.bl, bl_read: m.bl, bl_status: r.status, bl_near: r.near, bl_alts: r.alts, bl_fix: r.fix, bl_from: r.from, bl_via: r.via };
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
    // ผลเทียบกับ portal: verified = เลขนี้ตรงกับ portal เป๊ะ ไม่ต้องดูความชัดของ OCR อีก; unsure = ไม่ตรง ให้คนตรวจกับต้นฉบับ (ไม่เดาเลข)
    const unsure = list.filter((m) => m.bl_status === 'unsure');
    const corrected = list.filter((m) => m.bl_status === 'corrected'); // แก้ตามกฎที่สอน (J แทน 1 / 0 แทนตัวที่ OCR สลับ) แล้วตรงกับ portal เป๊ะ
    const status = list.some((m) => m.bl_status === 'verified') ? 'verified' : (corrected.length ? 'corrected' : (unsure.length ? 'unsure' : ''));
    const notes = status === 'corrected'
      ? [corrected[0].bl_via === 'glyph'
        ? `OCR อ่านได้ ${corrected[0].bl_from || corrected[0].bl_read} ไม่ตรง portal · อ่านซ้ำเทียบแม่แบบหน้าตาตัวอักษรที่เรียนจากใบที่ยืนยันแล้ว ได้ ${bl} ตรงกับ portal เป๊ะ · ดูภาพต้นฉบับเทียบได้`
        : `แก้ตามกฎที่สอน: OCR อ่านได้ ${corrected[0].bl_from || corrected[0].bl_read} แก้เป็น ${bl} (${(corrected[0].bl_fix || []).join(', ')}) แล้วตรงกับ portal เป๊ะ · ดูภาพต้นฉบับเทียบได้`]
      : [];
    if (!bl) checks.push('ไม่พบเลข B/L ในเอกสาร ไม่แน่ใจ ตรวจกับต้นฉบับ');
    else if (status === 'unsure') {
      const at = `แผ่นที่ ${[...new Set(unsure.filter((m) => mailOf(m) === mailOf(latest)).map((m) => m.page).filter(Boolean))].sort((x, y) => x - y).join(', ') || '-'} · ${thaiDate(latest.received)}${latest.received_time ? ` ${latest.received_time} น.` : ''}`;
      const alts = [...new Set(unsure.flatMap((m) => m.bl_alts || []))].slice(0, 3);
      const near = [...new Set(unsure.flatMap((m) => m.bl_near || []))].slice(0, 3);
      checks.push(`ไม่แน่ใจเลข B/L (${at}) OCR อ่านได้ ${bl}${alts.length ? ` / อ่านอีกแบบได้ ${alts.join(', ')}` : ''}${near.length ? ` · ใกล้เคียงใน portal (ยังไม่ยืนยัน): ${near.join(', ')}` : ' · ไม่พบเลขใกล้เคียงใน portal'} ตรวจกับต้นฉบับ`);
    }
    // ไม่มีผลเทียบ portal: ถ้าแผ่นใดแผ่นหนึ่งของ B/L เดียวกันอ่านได้ชัด (ไม่ติดธง) ถือว่าเลขนี้ยืนยันแล้ว ติดธงเมื่ออ่านไม่ชัดทุกแผ่นเท่านั้น
    else if (!status && list.every((m) => (m.low_confidence || []).includes('bl'))) checks.push('ไม่แน่ใจเลข B/L (อ่านไม่ชัด) ตรวจกับต้นฉบับ');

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
      // หน้าที่ไม่แน่ใจของจดหมายล่าสุด (ไว้ให้หน้าเว็บดึงภาพต้นฉบับมาตรวจ) ไม่เกิน 4 แผ่น
      notes,
      check_pages: status === 'unsure' || status === 'corrected' || (!status && checks.length) ? list.filter((m) => mailOf(m) === mailOf(latest) && m.page && (status === 'corrected' ? m.bl_status === 'corrected' : (m.bl_status === 'unsure' || !m.bl_status))).map((m) => ({ id: m.id, sheet: m.page })).slice(0, 4) : [],
      portal_status: status || null, // verified ตรงกับ portal เป๊ะ | corrected แก้ตามกฎแล้วตรง portal | unsure ไม่แน่ใจ
      portal_read_as: status === 'unsure' ? [...new Set(unsure.flatMap((m) => [m.bl_read, ...(m.bl_alts || [])]))].slice(0, 4) : [],
      portal_near: status === 'unsure' ? [...new Set(unsure.flatMap((m) => m.bl_near || []))].slice(0, 3) : [],
    };
  }).sort((a, b) => (b.received.localeCompare(a.received)) || String(b.scanned_at_label).localeCompare(String(a.scanned_at_label)) || a.id.localeCompare(b.id));

  return {
    title: 'เอกสารสแกนแหลมฉบัง',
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
          unsure: items.filter((i) => i.portal_status === 'unsure').length,
        }
      : { enabled: false },
    latest_label: items.length ? thaiDate(mails[0].received) : null,
    items,
  };
}

module.exports = { buildLcbScan };
