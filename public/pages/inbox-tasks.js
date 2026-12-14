(function () {
  const ICONS = {
    'บุ๊คกิ้งใหม่': '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    'เลื่อน ETA': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    'ขอ D/O': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m9 15 2 2 4-4"/>',
  };
  const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  const STATUS = { 'ใหม่': 'st--new', 'รอตรวจ': 'st--check', 'ทำแล้ว': 'st--done' };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  let data = null;

  function fact(label, value) {
    return value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '';
  }

  function task(m, i) {
    const links = m.links.map((l) => (l.available
      ? `<a class="lnk" href="${esc(l.href)}">${esc(l.label)}</a>`
      : `<span class="lnk" aria-disabled="true" title="หน้านี้ยังไม่มีในพอร์ทัล">${esc(l.label)}</span>`)).join('');
    return `
      <article class="card task${m.needs_update ? ' card--attn' : ''}" style="--i:${i}" aria-label="${esc(m.subject)}">
        <div class="task__chips">
          <span class="st ${STATUS[m.status] || 'st--check'}">${esc(m.status)}</span>
          ${m.needs_update ? `<span class="st st--flag">${FLAG}ต้องอัปเดต</span>` : ''}
          <span class="task__date">${esc(m.received_label)}</span>
        </div>
        <h3 class="task__title">${esc(m.subject)}</h3>
        <p class="task__sum">${esc(m.summary)}</p>
        <dl class="facts">
          ${fact('B/L', m.bl)}
          ${fact('ตู้', m.container)}
          ${fact('เรือ', m.vessel ? `${m.vessel} ${m.voyage}` : '')}
          ${fact(m.kind === 'เลื่อน ETA' ? 'ETA ในจดหมาย' : 'วันที่', m.kind === 'เลื่อน ETA' ? m.event_label : m.received_label)}
          ${fact('ผู้ส่ง', m.sender)}
        </dl>
        ${m.flags.length ? `<ul class="flags" aria-label="ธงต้องอัปเดต">${m.flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
        ${links ? `<div class="links">${links}</div>` : ''}
      </article>`;
  }

  function render() {
    const only = $('onlyFlag').checked;
    let i = 0;
    $('groups').innerHTML = data.groups.map((g) => {
      const items = only ? g.items.filter((m) => m.needs_update) : g.items;
      return `
        <section class="group" aria-labelledby="g-${esc(g.kind)}">
          <div class="group__head">
            <span class="group__icon"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[g.kind] || ''}</svg></span>
            <h2 id="g-${esc(g.kind)}">${esc(g.kind)}</h2>
            <span class="group__count">${g.count} ฉบับ · ต้องอัปเดต ${g.needs_update}</span>
          </div>
          ${items.length
            ? `<div class="grid grid--tasks">${items.map((m) => task(m, i++)).join('')}</div>`
            : '<p class="group__empty">ไม่มีรายการ</p>'}
        </section>`;
    }).join('');
  }

  fetch('/api/inbox-tasks')
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      data = d;
      $('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
      $('sums').innerHTML = `
        <div class="sum"><div class="sum__num">${d.total}</div><div class="sum__label">จดหมายงานที่กรองแล้ว (${d.window_days} วันล่าสุด)</div></div>
        <div class="sum${d.needs_update ? ' sum--attn' : ''}"><div class="sum__num">${d.needs_update}</div><div class="sum__label">ต้องอัปเดต (ข้อมูลไม่ตรงกับ data)</div></div>
        <div class="sum"><div class="sum__num">${d.open}</div><div class="sum__label">ยังไม่ทำแล้ว</div></div>`;
      $('foot').textContent = `ข้อมูล: ${d.source}`;
      render();
    })
    .catch(() => { $('groups').innerHTML = '<p>อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</p>'; });

  $('onlyFlag').addEventListener('change', () => data && render());
})();
