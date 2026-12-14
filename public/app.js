(function () {
  const ICONS = {
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    package: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    'file-check': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m9 15 2 2 4-4"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
  };
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function card(m, i) {
    const ready = m.ready;
    const attn = ready && m.stat && m.stat.attention > 0;
    const el = document.createElement(ready ? 'a' : 'div');
    el.className = 'card' + (ready ? '' : ' card--soon') + (attn ? ' card--attn' : '');
    el.style.setProperty('--i', i);
    if (ready) el.href = m.href;

    const badge = !ready
      ? '<span class="badge badge--soon">เร็ว ๆ นี้</span>'
      : attn ? `<span class="badge badge--attn">มีงานรอ ${m.stat.attention}</span>` : '';

    el.innerHTML = `
      <div class="card__top">
        <span class="icon-tile"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[m.icon] || ''}</svg></span>
        ${badge}
      </div>
      <h3 class="card__title">${esc(m.title)}</h3>
      <p class="card__desc">${esc(m.desc)}</p>
      <div class="card__stat">
        <span class="stat__num" ${m.stat.value == null ? '' : `data-to="${m.stat.value}"`}>${m.stat.value == null ? '–' : reduce ? m.stat.value : 0}</span>
        <span class="stat__unit">${esc(m.stat.unit)}</span>
        <span class="stat__label">${esc(m.stat.label)}</span>
      </div>
      ${ready ? `<span class="card__go">เปิดหน้า ${ARROW}</span>` : ''}`;
    return el;
  }

  // ตัวเลขนับขึ้น ถ้าผู้ใช้ขอลดการเคลื่อนไหวจะโชว์ค่าสุดท้ายทันที
  function countUp(root) {
    if (reduce) return;
    root.querySelectorAll('.stat__num[data-to]').forEach((n) => {
      const to = Number(n.dataset.to);
      const t0 = performance.now(), dur = 700;
      const step = (t) => {
        const p = Math.min((t - t0) / dur, 1);
        n.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  fetch('/api/home')
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      document.getElementById('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
      const main = document.getElementById('gridMain');
      const opt = document.getElementById('gridOpt');
      let i = 0;
      d.modules.forEach((m) => (m.group === 'optional' ? opt : main).appendChild(card(m, i++)));
      document.getElementById('foot').textContent = `ข้อมูล: ${d.source} · ${d.note}`;
      countUp(document.getElementById('main'));
    })
    .catch(() => {
      document.getElementById('gridMain').innerHTML =
        '<p>อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</p>';
    });
})();
