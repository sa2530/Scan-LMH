// คำนวณข้อมูลหน้า "สรุปอีเมลวันนี้" จากไฟล์ใน data (ชุด DEMO) ไม่เขียนอะไรลงไฟล์
// กติกาด่วน (ใช้กับจดหมายที่ยังไม่ทำแล้วเท่านั้น):
//   1) มีคำว่า "ด่วน" ในหัวเรื่องหรือสรุป
//   2) เป็นจดหมายประเภท เลื่อน ETA
//   3) ตู้ที่เกี่ยวข้องเหลือฟรีไทม์ <= NEAR_FREE_TIME_DAYS วัน หรือเกินฟรีไทม์แล้ว
const KINDS = ['บุ๊คกิ้งใหม่', 'เลื่อน ETA', 'ขอ D/O'];
const NEAR_FREE_TIME_DAYS = 2;
const DAY_MS = 86400000;
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

function freeTimeReason(email, containers, demurrage, asOf) {
  if (!email.container) return null;
  const c = containers.find((x) => x.container === email.container);
  if (!c) return null;
  const rule = (demurrage.rules || []).find((r) => r.equipment === c.equipment);
  if (!rule || !c.gate_in) return null;
  const used = Math.round((toMs(asOf) - toMs(c.gate_in)) / DAY_MS);
  const left = rule.free_time_days - used;
  if (left > NEAR_FREE_TIME_DAYS) return null;
  if (left < 0) return `ตู้ ${c.container} เกินฟรีไทม์ ${-left} วัน`;
  if (left === 0) return `ตู้ ${c.container} ครบฟรีไทม์วันนี้`;
  return `ตู้ ${c.container} เหลือฟรีไทม์ ${left} วัน`;
}

function buildEmailsToday(inbox, containers, demurrage) {
  const asOf = inbox.as_of;
  const windowDays = inbox.window_days || 7;
  const days = Array.from({ length: windowDays }, (_, i) => toIso(toMs(asOf) - (windowDays - 1 - i) * DAY_MS));

  const mails = (inbox.items || [])
    .filter((m) => KINDS.includes(m.kind) && days.includes(m.received))
    .map((m) => {
      const open = m.status !== 'ทำแล้ว';
      const reasons = [];
      if (open) {
        if (/ด่วน/.test(`${m.subject} ${m.summary}`)) reasons.push('มีคำว่า ด่วน');
        if (m.kind === 'เลื่อน ETA') reasons.push('จดหมายเลื่อน ETA');
        const ft = freeTimeReason(m, containers, demurrage, asOf);
        if (ft) reasons.push(ft);
      }
      return {
        id: m.id, subject: m.subject, from: m.from, received: m.received,
        received_label: thaiDate(m.received), kind: m.kind, status: m.status,
        bl: m.bl, container: m.container, vessel: m.vessel, voyage: m.voyage,
        summary: m.summary, links: (m.links || []).map((l) => l.label),
        urgent: reasons.length > 0, reasons,
      };
    })
    // ของด่วนอยู่บนสุด จากนั้นใหม่ไปเก่า
    .sort((a, b) => (b.urgent - a.urgent) || b.received.localeCompare(a.received) || a.id.localeCompare(b.id));

  const total = mails.length;
  const kinds = KINDS.map((kind) => {
    const list = mails.filter((m) => m.kind === kind);
    return {
      kind,
      count: list.length,
      today: list.filter((m) => m.received === asOf).length,
      open: list.filter((m) => m.status !== 'ทำแล้ว').length,
      urgent: list.filter((m) => m.urgent).length,
      share: total ? list.length / total : 0,
      daily: days.map((d) => list.filter((m) => m.received === d).length),
    };
  });

  return {
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    days,
    total,
    today_count: mails.filter((m) => m.received === asOf).length,
    open_count: mails.filter((m) => m.status !== 'ทำแล้ว').length,
    urgent_count: mails.filter((m) => m.urgent).length,
    kinds,
    items: mails,
    source: 'ไฟล์ DEMO data/inbox-emails.json (ยังไม่ได้ดึงจาก classic Outlook)',
  };
}

module.exports = { buildEmailsToday, KINDS, NEAR_FREE_TIME_DAYS };
