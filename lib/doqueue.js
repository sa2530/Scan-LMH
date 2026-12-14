// หน้า "คิวขอ D/O": ใช้เฉพาะจดหมายประเภท ขอ D/O จัดเป็นคิวที่ทำงานได้
// ร่างตอบกลับเป็นข้อความร่างที่แสดงในหน้าเท่านั้น ไม่มีการส่ง (Send) ไม่เขียนอะไรลงไฟล์
const { NEAR_FREE_TIME_DAYS } = require('./emails');

const KIND = 'ขอ D/O';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAY_MS = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const STATUS_ORDER = { 'ใหม่': 0, 'รอตรวจ': 1, 'ทำแล้ว': 2 };

function freeTime(container, demurrage, asOf) {
  if (!container || !container.gate_in) return null;
  const rule = (demurrage.rules || []).find((r) => r.equipment === container.equipment);
  if (!rule) return null;
  const used = Math.round((toMs(asOf) - toMs(container.gate_in)) / DAY_MS);
  const left = rule.free_time_days - used;
  const text = left < 0 ? `เกินฟรีไทม์ ${-left} วัน` : left === 0 ? 'ครบฟรีไทม์วันนี้' : `เหลือฟรีไทม์ ${left} วัน`;
  return {
    free_days: rule.free_time_days,
    used,
    left,
    text,
    gate_in_label: thaiDate(container.gate_in),
    near: left <= NEAR_FREE_TIME_DAYS,
  };
}

function fallbackDraft(m) {
  return `เรียน ฝ่ายเอกสาร ได้รับคำขอ D/O ของตู้ ${m.container} ใบ ${m.bl} แล้ว จะตรวจสถานะตู้ในพอร์ทัลก่อนดำเนินการ ชุดนี้เป็น DEMO เท่านั้น`;
}

function buildDoQueue(inbox, { containers, vessels, demurrage }, isAvailable) {
  const asOf = inbox.as_of;
  const windowDays = inbox.window_days || 7;
  const from = toMs(asOf) - (windowDays - 1) * DAY_MS;

  const items = (inbox.items || [])
    .filter((m) => m.kind === KIND && toMs(m.received) >= from)
    .map((m) => {
      const open = m.status !== 'ทำแล้ว';
      const c = containers.find((x) => x.container === m.container);
      const blKnown = containers.some((x) => x.bl === m.bl);
      const checks = [];
      if (!c) checks.push(`ตู้ ${m.container} ยังไม่มีใน data`);
      if (!blKnown) checks.push(`B/L ${m.bl} ยังไม่มีใน data`);
      if (c && blKnown && c.bl !== m.bl) checks.push(`B/L ในจดหมาย ${m.bl} ไม่ตรงกับตู้ใน data (${c.bl})`);
      if (!vessels.some((v) => v.vessel === m.vessel && v.voyage === m.voyage)) {
        checks.push(`ไม่พบ ${m.vessel} เที่ยว ${m.voyage} ในตารางเรือ`);
      }

      const ft = freeTime(c, demurrage, asOf);
      const urgentReasons = [];
      if (open) {
        if (/ด่วน/.test(`${m.subject} ${m.summary}`)) urgentReasons.push('มีคำว่า ด่วน');
        if (ft && ft.near) urgentReasons.push(`ตู้ ${m.container} ${ft.text}`);
      }

      return {
        id: m.id,
        subject: m.subject,
        status: m.status,
        open,
        sender: m.sender || m.from,
        bl: m.bl,
        container: m.container,
        equipment: (c && c.equipment) || m.equipment,
        vessel: m.vessel,
        voyage: m.voyage,
        pol: m.pol,
        pod: m.pod,
        received: m.received,
        received_label: thaiDate(m.received),
        summary: m.summary,
        container_status: c ? c.status : null,
        container_note: c ? c.note : null,
        free_time: ft,
        checks,
        needs_update: checks.length > 0,
        urgent: urgentReasons.length > 0,
        urgent_reasons: urgentReasons,
        draft_reply: m.draft_reply || fallbackDraft(m),
        links: (m.links || []).map((l) => ({
          label: l.label,
          href: l.href,
          available: isAvailable(String(l.href).split('?')[0]),
        })),
      };
    })
    // คิว: ด่วนที่ยังไม่เสร็จขึ้นก่อน แล้วใหม่ → รอตรวจ → ทำแล้ว ใหม่ไปเก่า
    .sort((a, b) => (b.urgent - a.urgent)
      || (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
      || b.received.localeCompare(a.received) || a.id.localeCompare(b.id));

  const count = (s) => items.filter((x) => x.status === s).length;
  return {
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    total: items.length,
    new_count: count('ใหม่'),
    check_count: count('รอตรวจ'),
    done_count: count('ทำแล้ว'),
    urgent_count: items.filter((x) => x.urgent).length,
    items,
    source: 'ไฟล์ DEMO data/inbox-emails.json เทียบกับ containers / demurrage / vessels ใน data (ยังไม่ได้ดึงจาก classic Outlook)',
  };
}

module.exports = { buildDoQueue };
