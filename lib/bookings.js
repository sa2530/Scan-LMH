// หน้า "ติดตาม Booking": ใช้เฉพาะจดหมายประเภท บุ๊คกิ้งใหม่ จากกล่องเดียวกัน แล้วเทียบกับ data
// สถานะ: ไม่มีใบ (B/L) หรือตู้ใน data หรือ B/L ไม่ตรงกับตู้ = "ต้องอัปเดต" ถ้ามีครบ = "มีในพอร์ทัลแล้ว"
// ไม่เขียนอะไรลงไฟล์ ไม่ส่งเนื้อจดหมายฉบับเต็ม
const KIND = 'บุ๊คกิ้งใหม่';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAY_MS = 86400000;
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

function buildBookings(inbox, { containers, vessels, rates }, isAvailable) {
  const asOf = inbox.as_of;
  const windowDays = inbox.window_days || 7;
  const from = Date.parse(`${asOf}T00:00:00Z`) - (windowDays - 1) * DAY_MS;

  const rows = (inbox.items || [])
    .filter((m) => m.kind === KIND && Date.parse(`${m.received}T00:00:00Z`) >= from)
    .map((m) => {
      const container = containers.find((c) => c.container === m.container);
      const blKnown = containers.some((c) => c.bl === m.bl);
      const reasons = [];
      if (!container) reasons.push(`ยังไม่มีตู้ ${m.container} ใน data`);
      if (!blKnown) reasons.push(`ยังไม่มีใบ B/L ${m.bl} ใน data`);
      if (container && blKnown && container.bl !== m.bl) reasons.push(`B/L ไม่ตรงกับตู้ใน data (${container.bl})`);

      // หมายเหตุเสริม ไม่เปลี่ยนสถานะ
      const notes = [];
      if (!vessels.some((v) => v.vessel === m.vessel && v.voyage === m.voyage)) {
        notes.push(`ไม่พบ ${m.vessel} เที่ยว ${m.voyage} ในตารางเรือ`);
      }
      if (!(rates.rows || []).some((r) => r.pol === m.pol && r.pod === m.pod && r.equipment === m.equipment)) {
        notes.push(`ยังไม่มีเรท ${m.pol}→${m.pod} ${m.equipment}`);
      }

      const needsUpdate = reasons.length > 0;
      return {
        id: m.id,
        received: m.received,
        received_label: thaiDate(m.received),
        bl: m.bl,
        container: m.container,
        vessel: m.vessel,
        voyage: m.voyage,
        pol: m.pol,
        pod: m.pod,
        equipment: m.equipment,
        mail_status: m.status,
        sender: m.sender || m.from,
        state: needsUpdate ? 'needs_update' : 'in_portal',
        state_label: needsUpdate ? 'ต้องอัปเดต' : 'มีในพอร์ทัลแล้ว',
        reasons,
        notes,
        links: (m.links || []).map((l) => ({
          label: l.label,
          href: l.href,
          available: isAvailable(String(l.href).split('?')[0]),
        })),
      };
    })
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'needs_update' ? -1 : 1)
      || b.received.localeCompare(a.received) || a.id.localeCompare(b.id));

  return {
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    total: rows.length,
    in_portal: rows.filter((r) => r.state === 'in_portal').length,
    needs_update: rows.filter((r) => r.state === 'needs_update').length,
    rows,
    source: 'ไฟล์ DEMO data/inbox-emails.json เทียบกับ containers / vessels / rates ใน data (ยังไม่ได้ดึงจาก classic Outlook)',
  };
}

module.exports = { buildBookings };
