// หน้า "กล่องงานจากอีเมล": จัดกลุ่มตามประเภท ดึง B/L เรือ วันที่ ผู้ส่ง
// แล้วเทียบกับไฟล์ใน data ถ้าไม่ตรงติดธง "ต้องอัปเดต" ไม่เขียนอะไรลงไฟล์ ไม่ส่งเนื้อจดหมายฉบับเต็ม
const KINDS = ['บุ๊คกิ้งใหม่', 'เลื่อน ETA', 'ขอ D/O'];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const DAY_MS = 86400000;

function checkFlags(m, { containers, vessels, rates }) {
  const flags = [];
  const container = m.container ? containers.find((c) => c.container === m.container) : null;
  const blKnown = m.bl ? containers.some((c) => c.bl === m.bl) : false;
  const vessel = vessels.find((v) => v.vessel === m.vessel && v.voyage === m.voyage);

  if (m.kind === 'บุ๊คกิ้งใหม่' || m.kind === 'ขอ D/O') {
    if (m.container && !container && m.bl && !blKnown) {
      flags.push(`ยังไม่มีใบ B/L ${m.bl} และตู้ ${m.container} ใน data`);
    } else {
      if (m.container && !container) flags.push(`ตู้ ${m.container} ยังไม่มีใน data`);
      if (m.bl && !blKnown) flags.push(`B/L ${m.bl} ยังไม่มีใน data`);
    }
    if (container && m.bl && container.bl !== m.bl) {
      flags.push(`B/L ในจดหมาย ${m.bl} ไม่ตรงกับตู้ใน data (${container.bl})`);
    }
    if (!vessel) flags.push(`ไม่พบ ${m.vessel} เที่ยว ${m.voyage} ในตารางเรือ`);
  }

  if (m.kind === 'บุ๊คกิ้งใหม่') {
    const hasRate = (rates.rows || []).some((r) => r.pol === m.pol && r.pod === m.pod && r.equipment === m.equipment);
    if (!hasRate) flags.push(`ยังไม่มีเรท ${m.pol}→${m.pod} ${m.equipment} ใน data`);
  }

  if (m.kind === 'เลื่อน ETA') {
    if (!vessel) flags.push(`ไม่พบ ${m.vessel} เที่ยว ${m.voyage} ในตารางเรือ`);
    else if (vessel.eta !== m.event_date) {
      flags.push(`วันถึงในจดหมาย ${thaiDate(m.event_date)} ไม่ตรงกับ ETA ใน data (${thaiDate(vessel.eta)})`);
    }
  }
  return flags;
}

function buildInboxTasks(inbox, data, isAvailable) {
  const asOf = inbox.as_of;
  const windowDays = inbox.window_days || 7;
  const from = Date.parse(`${asOf}T00:00:00Z`) - (windowDays - 1) * DAY_MS;

  const mails = (inbox.items || [])
    .filter((m) => KINDS.includes(m.kind) && Date.parse(`${m.received}T00:00:00Z`) >= from)
    .map((m) => {
      const flags = checkFlags(m, data);
      return {
        id: m.id,
        subject: m.subject,
        kind: m.kind,
        status: m.status,
        sender: m.sender || m.from,
        bl: m.bl,
        container: m.container,
        vessel: m.vessel,
        voyage: m.voyage,
        received: m.received,
        received_label: thaiDate(m.received),
        event_label: m.event_date ? thaiDate(m.event_date) : '',
        summary: m.summary,
        flags,
        needs_update: flags.length > 0,
        links: (m.links || []).map((l) => ({
          label: l.label,
          href: l.href,
          available: isAvailable(String(l.href).split('?')[0]),
        })),
      };
    });

  const groups = KINDS.map((kind) => {
    const items = mails
      .filter((m) => m.kind === kind)
      .sort((a, b) => (b.needs_update - a.needs_update) || b.received.localeCompare(a.received) || a.id.localeCompare(b.id));
    return { kind, count: items.length, needs_update: items.filter((m) => m.needs_update).length, items };
  });

  return {
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    total: mails.length,
    needs_update: mails.filter((m) => m.needs_update).length,
    open: mails.filter((m) => m.status !== 'ทำแล้ว').length,
    groups,
    source: 'ไฟล์ DEMO data/inbox-emails.json เทียบกับ containers / vessels / rates ใน data (ยังไม่ได้ดึงจาก classic Outlook)',
  };
}

module.exports = { buildInboxTasks };
