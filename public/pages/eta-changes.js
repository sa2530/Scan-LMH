(function () {
  const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
  const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  const MST = { 'ใหม่': 'mst--new', 'รอตรวจ': 'mst--check', 'ทำแล้ว': 'mst--done' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  const delta = (n) => (n == null ? '' : n > 0 ? `ช้ากว่าแผน ${n} วัน` : n < 0 ? `เร็วกว่าแผน ${-n} วัน` : 'ตรงแผน');

  function voyage(v, i) {
    const attn = v.state === 'needs_update';
    const links = v.links.map((l) => (l.available
      ? `<a class="lnk" href="${esc(l.href)}">${esc(l.label)}</a>`
      : `<span class="lnk" aria-disabled="true" title="หน้านี้ยังไม่มีในพอร์ทัล">${esc(l.label)}</span>`)).join('');

    const events = v.events.map((e) => `
      <li class="tl__item">
        <div class="tl__label">จดหมายรับ ${esc(e.received_label)}</div>
        <div class="tl__date">${e.new_eta_label ? `ETA ${esc(e.new_eta_label)}<span class="tl__delta">${esc(delta(e.delta_vs_plan))}</span>` : 'ไม่พบวันถึงในจดหมาย'}</div>
        <p class="tl__text">${esc(e.summary)}</p>
        <div class="tl__meta"><span class="mst ${MST[e.mail_status] || 'mst--check'}">${esc(e.mail_status)}</span><span>${esc(e.sender)}</span></div>
      </li>`).join('');

    return `
      <article class="card voy${attn ? ' card--attn' : ''}" style="--i:${i}" aria-label="${esc(v.vessel)} ${esc(v.voyage)}">
        <div class="voy__head">
          <h2 class="voy__name">${esc(v.vessel)}</h2>
          <span class="voy__sub">เที่ยว ${esc(v.voyage)}${v.route ? ` · ${esc(v.route)}` : ''} · ${v.mail_count} จดหมาย</span>
        </div>
        <div class="voy__chips">
          <span class="st ${attn ? 'st--flag' : 'st--ok'}">${attn ? FLAG : OK}${esc(v.state_label)}</span>
          ${v.delayed ? `<span class="st st--late">เลื่อน · ${esc(delta(v.latest_delta_vs_plan))}</span>` : ''}
        </div>
        <ol class="tl">
          ${v.plan_eta_label ? `<li class="tl__item tl__item--plan"><div class="tl__label">แผนเดิม (plan_eta)</div><div class="tl__date">${esc(v.plan_eta_label)}</div></li>` : ''}
          ${events}
          <li class="tl__item tl__item--now${attn ? ' is-attn' : ''}">
            <div class="tl__label">ETA ปัจจุบันในพอร์ทัล</div>
            <div class="tl__date">${esc(v.portal_eta_label || 'ไม่พบในตารางเรือ')}${v.portal_eta_label ? `<span class="tl__delta">${esc(delta(v.portal_delta_vs_plan))}</span>` : ''}</div>
          </li>
        </ol>
        ${v.reasons.length ? `<ul class="flags" aria-label="ธงต้องอัปเดต">${v.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        ${links ? `<div class="links">${links}</div>` : ''}
      </article>`;
  }

  fetch('/api/eta-changes')
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      $('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
      $('sums').innerHTML = `
        <div class="sum"><div class="sum__num">${d.voyage_count}</div><div class="sum__label">เที่ยวที่มีแจ้งเลื่อน (${d.window_days} วันล่าสุด)</div></div>
        <div class="sum"><div class="sum__num">${d.mail_count}</div><div class="sum__label">จดหมายเลื่อน ETA</div></div>
        <div class="sum${d.needs_update ? ' sum--attn' : ''}"><div class="sum__num">${d.needs_update}</div><div class="sum__label">เที่ยวที่ต้องอัปเดต</div></div>`;
      $('voyages').innerHTML = d.voyages.length ? d.voyages.map(voyage).join('') : '<p>ไม่มีจดหมายเลื่อน ETA</p>';
      $('foot').textContent = `ข้อมูล: ${d.source}`;
    })
    .catch(() => { $('voyages').innerHTML = '<p>อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</p>'; });
})();
