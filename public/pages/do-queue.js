// หน้านี้ไม่มีปุ่ม Send และไม่เรียกส่งอีเมลใด ๆ "ร่างตอบกลับ" แค่แสดงข้อความร่างในหน้า
(function () {
  const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>';
  const ST = { 'ใหม่': 'st--new', 'รอตรวจ': 'st--check', 'ทำแล้ว': 'st--done' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  let items = [];

  const fact = (l, v) => (v ? `<dt>${esc(l)}</dt><dd>${esc(v)}</dd>` : '');

  function freeTime(ft) {
    if (!ft) return '';
    const pct = Math.max(0, Math.min(100, Math.round((ft.used / ft.free_days) * 100)));
    return `
      <div class="ft" role="group" aria-label="ฟรีไทม์ตู้">
        <div class="ft__top"><span>ฟรีไทม์ · gate in ${esc(ft.gate_in_label)}</span><b>ใช้ไป ${ft.used}/${ft.free_days} วัน · ${esc(ft.text)}</b></div>
        <div class="ft__bar"><div class="ft__fill${ft.near ? ' ft__fill--near' : ''}" style="width:${pct}%"></div></div>
      </div>`;
  }

  function card(m, i) {
    const links = m.links.map((l) => (l.available
      ? `<a class="lnk" href="${esc(l.href)}">${esc(l.label)}</a>`
      : `<span class="lnk" aria-disabled="true" title="หน้านี้ยังไม่มีในพอร์ทัล">${esc(l.label)}</span>`)).join('');
    const cls = ['card', 'q'];
    if (m.urgent) cls.push('card--urgent', 'card--attn');
    else if (m.needs_update) cls.push('card--attn');
    return `
      <article class="${cls.join(' ')}" style="--i:${i}" data-id="${esc(m.id)}" aria-label="${esc(m.subject)}">
        <div class="q__chips">
          <span class="q__pos">คิว ${i + 1}</span>
          <span class="st ${ST[m.status] || 'st--check'}">${esc(m.status)}</span>
          ${m.urgent ? `<span class="st st--urgent">${BOLT}ด่วน</span>` : ''}
          ${m.needs_update ? `<span class="st st--flag">${FLAG}ต้องอัปเดต</span>` : ''}
          <span class="q__date">${esc(m.received_label)}</span>
        </div>
        <h2 class="q__title">${esc(m.subject)}</h2>
        <dl class="facts">
          ${fact('ตู้', `${m.container} (${m.equipment})`)}
          ${fact('B/L', m.bl)}
          ${fact('เรือ', m.vessel ? `${m.vessel} ${m.voyage}` : '')}
          ${fact('เส้นทาง', m.pol && m.pod ? `${m.pol} → ${m.pod}` : '')}
          ${fact('สถานะตู้', m.container_status)}
          ${fact('ผู้ส่ง', m.sender)}
        </dl>
        ${freeTime(m.free_time)}
        ${m.urgent_reasons.length ? `<ul class="flags" aria-label="เหตุผลที่ด่วน">${m.urgent_reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        ${m.checks.length ? `<ul class="flags" aria-label="ธงต้องอัปเดต">${m.checks.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        ${links ? `<div class="links">${links}</div>` : ''}
        <div class="actions">
          <button type="button" class="btn" data-act="draft" aria-expanded="false" aria-controls="draft-${esc(m.id)}">ร่างตอบกลับ</button>
        </div>
        <div class="draft" id="draft-${esc(m.id)}" hidden>
          <div class="draft__tag">ร่างตอบกลับ · ยังไม่ได้ส่ง</div>
          <pre class="draft__text">${esc(m.draft_reply)}</pre>
          <div class="actions"><button type="button" class="btn btn--ghost" data-act="copy">คัดลอกร่าง</button></div>
          <p class="draft__note">ร่างนี้แสดงในหน้านี้เท่านั้น ไม่ได้ส่งและไม่ได้สร้างใน Outlook ผู้ใช้ตรวจแล้วส่งเองจาก classic Outlook</p>
        </div>
      </article>`;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* ลองวิธีสำรอง */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  $('queue').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    const art = btn.closest('article');
    const m = items.find((x) => x.id === art.dataset.id);
    const panel = art.querySelector('.draft');
    if (btn.dataset.act === 'draft') {
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'ซ่อนร่าง' : 'ร่างตอบกลับ';
    } else if (btn.dataset.act === 'copy' && m) {
      const ok = await copyText(m.draft_reply);
      btn.textContent = ok ? 'คัดลอกแล้ว' : 'คัดลอกไม่ได้ เลือกข้อความเอง';
      setTimeout(() => { btn.textContent = 'คัดลอกร่าง'; }, 2000);
    }
  });

  fetch('/api/do-queue')
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      items = d.items;
      $('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
      $('sums').innerHTML = `
        <div class="sum"><div class="sum__num">${d.total}</div><div class="sum__label">คำขอในคิว (${d.window_days} วันล่าสุด)</div></div>
        <div class="sum"><div class="sum__num">${d.new_count}</div><div class="sum__label">ใหม่</div></div>
        <div class="sum"><div class="sum__num">${d.check_count}</div><div class="sum__label">รอตรวจ</div></div>
        <div class="sum"><div class="sum__num">${d.done_count}</div><div class="sum__label">ทำแล้ว</div></div>
        <div class="sum${d.urgent_count ? ' sum--attn' : ''}"><div class="sum__num">${d.urgent_count}</div><div class="sum__label">ด่วน</div></div>`;
      $('queue').innerHTML = items.length ? items.map(card).join('') : '<p>ไม่มีคำขอ D/O</p>';
      $('foot').textContent = `ข้อมูล: ${d.source}`;
    })
    .catch(() => { $('queue').innerHTML = '<p>อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</p>'; });
})();
