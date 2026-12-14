(function () {
  const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
  const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  function row(r) {
    const attn = r.state === 'needs_update';
    const notes = [
      ...r.reasons.map((t) => `<li class="why">${esc(t)}</li>`),
      ...r.notes.map((t) => `<li class="minor">${esc(t)}</li>`),
    ].join('');
    const links = r.links.map((l) => (l.available
      ? `<a class="lnk" href="${esc(l.href)}">${esc(l.label)}</a>`
      : `<span class="lnk" aria-disabled="true" title="หน้านี้ยังไม่มีในพอร์ทัล">${esc(l.label)}</span>`)).join('');
    return `
      <tr class="${attn ? 'is-attn' : ''}">
        <td><span class="st ${attn ? 'st--flag' : 'st--ok'}">${attn ? FLAG : OK}${esc(r.state_label)}</span></td>
        <td class="mono">${esc(r.received_label)}</td>
        <td class="mono">${esc(r.bl)}</td>
        <td class="mono">${esc(r.container)}</td>
        <td>${esc(r.vessel)}</td>
        <td class="mono">${esc(r.voyage)}</td>
        <td>${esc(r.pol)}</td>
        <td>${esc(r.pod)}</td>
        <td>${esc(r.equipment)}</td>
        <td>${notes ? `<ul class="notes">${notes}</ul>` : '<span class="dash">—</span>'}</td>
        <td>${links ? `<div class="links">${links}</div>` : '<span class="dash">—</span>'}</td>
      </tr>`;
  }

  fetch('/api/bookings')
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      $('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
      $('sums').innerHTML = `
        <div class="sum"><div class="sum__num">${d.total}</div><div class="sum__label">บุ๊คกิ้งจากจดหมาย (${d.window_days} วันล่าสุด)</div></div>
        <div class="sum"><div class="sum__num">${d.in_portal}</div><div class="sum__label">มีในพอร์ทัลแล้ว</div></div>
        <div class="sum${d.needs_update ? ' sum--attn' : ''}"><div class="sum__num">${d.needs_update}</div><div class="sum__label">ต้องอัปเดต</div></div>`;
      $('rows').innerHTML = d.rows.length
        ? d.rows.map(row).join('')
        : '<tr><td colspan="11">ไม่มีจดหมายบุ๊คกิ้งใหม่</td></tr>';
      $('foot').textContent = `ข้อมูล: ${d.source}`;
    })
    .catch(() => { $('rows').innerHTML = '<tr><td colspan="11">อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</td></tr>'; });
})();
