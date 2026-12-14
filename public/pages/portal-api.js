(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const dash = '<span class="dash">—</span>';
  const delta = (n) => (n > 0 ? `ช้ากว่าแผน ${n} วัน` : n < 0 ? `เร็วกว่าแผน ${-n} วัน` : 'ตรงแผน');

  function vesselRow(v) {
    if (!v.found) {
      return `<tr class="is-missing"><td>${esc(v.vessel)}</td><td class="mono">${esc(v.voyage)}</td>
        <td colspan="5">ไม่มีข้อมูลในชุดนี้</td><td><span class="chips"><span class="st st--none">ไม่พบ</span></span></td></tr>`;
    }
    return `<tr class="${v.delayed ? 'is-hot' : ''}">
      <td>${esc(v.vessel)}</td>
      <td class="mono">${esc(v.voyage)}</td>
      <td>${esc(v.terminal)} <span class="dash">· ${esc(v.berth)}</span></td>
      <td>${esc(v.phase)}</td>
      <td class="mono">${esc(v.eta_label)}</td>
      <td class="mono">${esc(v.plan_eta_label)}</td>
      <td class="mono">${esc(v.cargo)}</td>
      <td><span class="chips">${v.delayed
        ? `<span class="st st--late">เลื่อน · ${esc(delta(v.delta))}</span>`
        : '<span class="st st--ok">ตามแผน</span>'}</span></td>
    </tr>`;
  }

  function containerRow(c) {
    if (!c.found) {
      return `<tr class="is-missing"><td class="mono">${esc(c.container)}</td><td class="mono">${esc(c.bl)}</td>
        <td colspan="6">ไม่มีข้อมูลในชุดนี้</td><td><span class="chips"><span class="st st--none">ไม่พบ</span></span></td></tr>`;
    }
    const ft = c.free_time;
    return `<tr class="${c.near ? 'is-hot' : ''}">
      <td class="mono">${esc(c.container)}</td>
      <td class="mono">${esc(c.bl)}</td>
      <td>${esc(c.equipment)}</td>
      <td>${esc(c.terminal)} <span class="dash">· ${esc(c.yard)}</span></td>
      <td>${esc(c.move)}</td>
      <td>${c.hold && c.hold !== 'ไม่มี' ? esc(c.hold) : dash}</td>
      <td class="mono">${esc(c.date_label) || dash}</td>
      <td class="mono">${ft ? `ใช้ ${ft.used}/${ft.free_days} วัน` : dash}</td>
      <td><span class="chips">${c.near
        ? `<span class="st st--near">ใกล้หมดฟรีไทม์ · ${esc(ft.text)}</span>`
        : '<span class="st st--ok">ปกติ</span>'}</span></td>
    </tr>`;
  }

  function render(d) {
    $('updated').innerHTML = `อัปเดตล่าสุด: ชุดข้อมูลวันที่ <b>${esc(d.as_of_label)}</b> · ที่มา ${esc(d.source_label)}`;
    const n = $('notice');
    n.hidden = !d.notice;
    n.textContent = d.notice || '';
    $('sums').innerHTML = d.summary.map((x) => `
      <div class="sum${x.attn ? ' sum--attn' : ''}"><div class="sum__num">${esc(x.num)}</div><div class="sum__label">${esc(x.label)}</div></div>`).join('');
    $('thCargo').textContent = d.cargo_header;
    $('thDate').textContent = d.date_header;
    $('vessels').innerHTML = d.vessels.map(vesselRow).join('');
    $('containers').innerHTML = d.containers.map(containerRow).join('');
    $('foot').textContent = d.source === 'svms'
      ? 'ข้อมูลจริงจาก SVMS portal API อ่านอย่างเดียว คีย์อยู่ในชุด API ของสำนักงานเท่านั้น ไม่อยู่ในโค้ดหรือหน้านี้ ไม่บันทึกลงไฟล์'
      : 'ที่อยู่ API และคีย์อ่านจากตัวแปรสภาพแวดล้อมฝั่งเซิร์ฟเวอร์เท่านั้น ไม่อยู่ในโค้ดหรือหน้านี้ · ข้อมูลชุดฝึกเป็น DEMO';
  }

  async function load(refresh) {
    const btn = $('refresh');
    btn.disabled = true;
    btn.textContent = 'กำลังรีเฟรช…';
    try {
      const r = await fetch(`/api/portal-api${refresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      render(await r.json());
    } catch (e) {
      $('updated').textContent = 'ขออภัย อ่านข้อมูลไม่ได้ในตอนนี้ ลองกดรีเฟรชอีกครั้ง';
    } finally {
      btn.disabled = false;
      btn.textContent = 'รีเฟรช';
    }
  }

  $('refresh').addEventListener('click', () => load(true));
  load(false);
})();
