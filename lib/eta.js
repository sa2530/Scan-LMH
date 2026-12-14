// หน้า "แจ้ง ETA เปลี่ยน": ใช้เฉพาะจดหมายประเภท เลื่อน ETA จัดกลุ่มตามเที่ยวเรือ เรียงตามวันที่รับ
// เทียบวันถึงล่าสุดในจดหมายกับ ETA ใน data/vessels.json ถ้าไม่ตรง = "ต้องอัปเดต"
// กติกา: ETA ช้ากว่า plan_eta = "เลื่อน" ไม่เขียนอะไรลงไฟล์ ไม่ส่งเนื้อจดหมายฉบับเต็ม
const KIND = 'เลื่อน ETA';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAY_MS = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const diffDays = (a, b) => Math.round((toMs(a) - toMs(b)) / DAY_MS);

function buildEtaChanges(inbox, { vessels }, isAvailable) {
  const asOf = inbox.as_of;
  const windowDays = inbox.window_days || 7;
  const from = toMs(asOf) - (windowDays - 1) * DAY_MS;

  const mails = (inbox.items || []).filter((m) => m.kind === KIND && toMs(m.received) >= from);

  const byVoyage = new Map();
  mails.forEach((m) => {
    const key = `${m.vessel}|${m.voyage}`;
    if (!byVoyage.has(key)) byVoyage.set(key, []);
    byVoyage.get(key).push(m);
  });

  const voyages = [...byVoyage.entries()].map(([key, list]) => {
    const [vesselName, voyageNo] = key.split('|');
    const v = vessels.find((x) => x.vessel === vesselName && x.voyage === voyageNo);
    // เหตุการณ์เรียงตามวันที่รับ (เก่า → ใหม่)
    const sorted = [...list].sort((a, b) => a.received.localeCompare(b.received) || a.id.localeCompare(b.id));
    // จดหมายที่อ่านวันถึงได้เท่านั้นที่ใช้เทียบ ถ้าไม่มีเลยใช้ฉบับล่าสุดแล้วแจ้งว่าอ่านวันไม่ได้
    const dated = sorted.filter((m) => m.event_date);
    const latest = dated.length ? dated[dated.length - 1] : sorted[sorted.length - 1];
    const plan = v ? v.plan_eta : null;

    const events = sorted.map((m) => ({
      id: m.id,
      received_label: thaiDate(m.received),
      subject: m.subject,
      summary: m.summary,
      sender: m.sender || m.from,
      mail_status: m.status,
      new_eta: m.event_date || null,
      new_eta_label: m.event_date ? thaiDate(m.event_date) : null,
      delta_vs_plan: plan && m.event_date ? diffDays(m.event_date, plan) : null,
    }));

    const reasons = [];
    if (!v) reasons.push(`ไม่พบ ${vesselName} เที่ยว ${voyageNo} ในตารางเรือ`);
    else if (!latest.event_date) reasons.push('อ่านวันถึงจากจดหมายไม่ได้ ต้องตรวจเอง');
    else if (v.eta !== latest.event_date) {
      reasons.push(`วันถึงล่าสุดในจดหมาย ${thaiDate(latest.event_date)} ไม่ตรงกับ ETA ใน data (${thaiDate(v.eta)})`);
    }

    const latestDelta = plan && latest.event_date ? diffDays(latest.event_date, plan) : null;
    const portalDelta = v ? diffDays(v.eta, v.plan_eta) : null;
    const needsUpdate = reasons.length > 0;

    return {
      vessel: vesselName,
      voyage: voyageNo,
      route: v ? `${v.pol} → ${v.pod}` : '',
      plan_eta_label: v ? thaiDate(v.plan_eta) : null,
      portal_eta_label: v ? thaiDate(v.eta) : null,
      portal_delta_vs_plan: portalDelta,
      latest_mail_eta_label: latest.event_date ? thaiDate(latest.event_date) : null,
      latest_delta_vs_plan: latestDelta,
      delayed: latestDelta != null && latestDelta > 0, // ETA ช้ากว่าแผน = เลื่อน
      events,
      mail_count: events.length,
      last_received: latest.received,
      state: needsUpdate ? 'needs_update' : 'in_sync',
      state_label: needsUpdate ? 'ต้องอัปเดต' : 'ตรงกับพอร์ทัล',
      reasons,
      links: [...new Map(list.flatMap((m) => m.links || []).map((l) => [`${l.href}|${l.label}`, {
        label: l.label,
        href: l.href,
        available: isAvailable(String(l.href).split('?')[0]),
      }])).values()],
    };
  }).sort((a, b) => (a.state === b.state ? 0 : a.state === 'needs_update' ? -1 : 1)
    || b.last_received.localeCompare(a.last_received) || a.vessel.localeCompare(b.vessel));

  return {
    as_of: asOf,
    as_of_label: thaiDate(asOf),
    window_days: windowDays,
    voyage_count: voyages.length,
    mail_count: mails.length,
    needs_update: voyages.filter((x) => x.state === 'needs_update').length,
    voyages,
    source: 'ไฟล์ DEMO data/inbox-emails.json เทียบกับ ETA และ plan_eta ใน data/vessels.json (ยังไม่ได้ดึงจาก classic Outlook)',
  };
}

module.exports = { buildEtaChanges };
