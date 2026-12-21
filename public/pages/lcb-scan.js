// หน้านี้อ่านอย่างเดียว ไม่มีปุ่มส่งอีเมล ไม่มีการเขียนข้อมูลใด ๆ ค้นหาเลข B/L ทำในหน้าจากข้อมูลที่ได้จาก /api/lcb-scan
(function () {
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
  const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const key = (s) => String(s || '').toUpperCase().replace(/O/g, '0').replace(/[^A-Z0-9ก-๙]/g, ''); // เทียบโดยไม่สนช่องว่าง ขีด จุด และถือ O เป็นเลข 0 (เลข B/L ของเรามีแต่ศูนย์)
  let data = null;
  let currentDays = 7;
  let timer = null;
  const MAX_ROWS = 150; // ตารางแสดงสูงสุดกี่แถวต่อครั้ง (ที่เหลือใช้ช่องค้นหา)
  const MORE_DAYS = 30; // ปุ่มค้นหาย้อนหลัง
  let offline = false; // ตอนนี้ติดต่อเครื่องหลักไม่ได้ (แสดงข้อมูลที่บันทึกไว้ล่าสุดแทน)
  let busy = false;
  let lastOkAt = null; // เวลาที่ดึงข้อมูลสำเร็จครั้งล่าสุด
  const STORE_KEY = 'lcbScan:last:7';
  const RETRY_MS = 30 * 1000; // ติดต่อไม่ได้: ลองใหม่เองทุก 30 วินาที
  const FETCH_MS = 45 * 1000;
  const whenLabel = (ms) => new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' น.';
  // ข้อมูลล่าสุดเก็บในเบราว์เซอร์ของผู้ดูเอง เปิดหน้าใหม่/เครื่องหลักปิดอยู่ก็ยังเห็นข้อมูลล่าสุดที่เคยดึงได้
  const saveLast = (d) => { if (currentDays === 7) { try { localStorage.setItem(STORE_KEY, JSON.stringify({ at: lastOkAt, data: d })); } catch (e) { /* เต็ม/ปิดการเก็บ ข้าม */ } } };
  const loadLast = () => { try { const j = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); return j && j.data && Array.isArray(j.data.items) && j.at ? j : null; } catch (e) { return null; } };
  let verdictFor = null; // กดตรวจสอบเลข B/L ไหนไว้ (ผลสรุปแสดงเมื่อคำค้นยังเป็นเลขเดิม)

  // OCR อาจอ่านตัวเลขคลาดเคลื่อน (เช่น 0↔9) ถ้าไม่พบเลขตรงตัว ให้หาเลขที่ต่างไม่เกิน ~20% ของความยาวที่พิมพ์ (ต้องพิมพ์ตั้งแต่ 8 ตัว)
  function nearMatches(q, list) {
    if (q.length < 8) return [];
    const tol = Math.max(1, Math.floor(q.length * 0.2));
    return list.filter((m) => {
      const k = key(m.bl);
      for (let s = 0; s + q.length <= k.length; s++) {
        let d = 0;
        for (let i = 0; i < q.length && d <= tol; i++) if (k[s + i] !== q[i]) d++;
        if (d <= tol) return true;
      }
      return false;
    });
  }

  // ---------- ภาพเรือ: ตู้คอนเทนเนอร์ซ้อนกันบนดาดฟ้า (ค่าคงที่ ไม่สุ่ม ภาพเหมือนเดิมทุกครั้ง) ----------
  function drawBoxes() {
    const colors = ['#0054A6', '#2D7BC4', '#EFF4F9', '#C9A227', '#7FA7D1', '#1B4FA8', '#B9CCE2', '#E7DDB0'];
    const W = 31, H = 14, X0 = 192, X1 = 506;
    const cols = Math.floor((X1 - X0) / (W + 1));
    let out = '';
    for (let c = 0; c < cols; c++) {
      const x = X0 + c * (W + 1);
      const rows = c < 2 ? 5 : c < cols - 3 ? 5 - (c % 3 === 0 ? 1 : 0) : Math.max(2, cols - c);
      for (let r = 0; r < rows; r++) {
        const y = 128 - (r + 1) * (H + 1);
        const fill = colors[(c * 5 + r * 3 + (c % 2)) % colors.length];
        out += `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="1" fill="${fill}" stroke="rgba(15,42,141,.4)" stroke-width=".8"/>`;
        out += `<path d="M${x + 8} ${y + 2}V${y + H - 2}M${x + 16} ${y + 2}V${y + H - 2}M${x + 24} ${y + 2}V${y + H - 2}" stroke="rgba(15,42,141,.22)" stroke-width="1"/>`;
      }
    }
    $('boxes').innerHTML = out;
  }

  function mark(text, q) {
    if (!q) return esc(text);
    const t = String(text);
    // หาช่วงที่ตรงกับคำค้นโดยไม่สนขีด/ช่องว่าง
    let flat = '', map = [];
    for (let i = 0; i < t.length; i++) { const k = key(t[i]); if (k) { flat += k; map.push(i); } }
    const at = flat.indexOf(q);
    if (at < 0) return esc(t);
    const s = map[at], e = map[at + q.length - 1] + 1;
    return `${esc(t.slice(0, s))}<mark>${esc(t.slice(s, e))}</mark>${esc(t.slice(e))}`;
  }

  const sheetList = (m) => ((m.sheets && m.sheets.length) ? m.sheets.join(', ') : (m.sheet || ''));
  const sheetOf = (m) => (sheetList(m) ? `แผ่นที่ ${sheetList(m)}${m.sheet_total ? ` จาก ${m.sheet_total}` : ''}` : '');

  function row(m, i, q, fuzzy) {
    const cls = m.needs_check ? 'row row--check' : 'row';
    const main = `
      <tr class="${cls}" style="--i:${i}">
        <td data-label="เลข B/L">
          ${m.bl ? `<span class="bl">${mark(m.bl, q)}</span>` : '<span class="bl bl--miss">ไม่พบเลข B/L</span>'}
          ${m.mail_count > 1 ? `<span class="pages">${m.mail_count} ฉบับ</span>` : ''}
          <p class="sub">${esc(m.subjects.join(' · '))}${m.attachment ? ` · ไฟล์แนบ ${esc(m.attachment)}` : ''}</p>
        </td>
        <td data-label="ส่งไปแหลมฉบัง"><span class="vsl">${esc(m.sent_date_label)}</span><p class="when">${esc(m.sent_time_label)}</p></td>
        <td data-label="แผ่นที่"><span class="voy">${sheetList(m) ? `แผ่นที่ ${esc(sheetList(m))}` : '–'}</span>${m.sheet_total ? `<p class="when">จาก ${esc(m.sheet_total)} แผ่น</p>` : ''}</td>
        <td data-label="สถานะ">
          <span class="st st--ok">${CHECK}${esc(m.scanned_label)}</span>
          ${m.portal_status === 'verified' ? ` <span class="st st--ok">${CHECK}ตรงกับ portal</span>` : ''}
          ${m.portal_status === 'corrected' ? ` <span class="st st--ok">${CHECK}ตรงกับ portal · แก้ตามกฎ</span>` : ''}
          ${fuzzy ? ` <span class="st st--flag">${FLAG}ใกล้เคียง · ตรวจเลข B/L</span>` : ''}
          ${m.needs_check ? ` <span class="st st--flag">${FLAG}${m.portal_status === 'unsure' || !m.bl ? 'ไม่แน่ใจ · ตรวจต้นฉบับ' : 'ต้องตรวจ'}</span>` : ''}
        </td>
      </tr>`;
    // ภาพต้นฉบับของแผ่นที่ไม่แน่ใจ ให้เปิดเทียบเอง (ทุกคนเห็นภาพช่อง B/L NO. · ภาพทั้งหน้าเปิดได้เฉพาะบนเครื่องหลัก)
    const shots = (m.check_pages || []).length
      ? `<div class="shots" aria-label="ภาพต้นฉบับแผ่นที่ไม่แน่ใจ">${m.check_pages.map((p) => `
          <figure class="shot">
            <img src="/api/lcb-scan/page/${esc(p.id)}/crop" alt="ภาพต้นฉบับแผ่นที่ ${esc(p.sheet)} ช่อง B/L NO." loading="lazy" width="520">
            <figcaption>แผ่นที่ ${esc(p.sheet)} ในไฟล์แนบ${p.full ? ` · <a href="/api/lcb-scan/page/${esc(p.id)}/full" target="_blank" rel="noopener">เปิดดูทั้งหน้า</a>` : ''}</figcaption>
          </figure>`).join('')}</div>`
      : '';
    const notes = (m.notes || []).length ? `<ul class="flags flags--note" aria-label="หมายเหตุ">${m.notes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '';
    const why = (m.needs_check || notes)
      ? `<tr class="why"><td colspan="4">${m.needs_check ? `<ul class="flags" aria-label="เหตุผลที่ต้องตรวจ">${m.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}${notes}${shots}</td></tr>`
      : '';
    return main + why;
  }

  const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
  const running = () => Boolean(data && data.progress && data.progress.running);

  // ผลตรวจสอบ: ตอบตรง ๆ ว่า B/L นี้สแกนที่แหลมฉบังแล้วหรือยัง (ถ้ายังอ่านไม่ครบ จะไม่ฟันธงว่า "ไม่พบ")
  function verdict(q, raw, exact, near) {
    const v = $('verdict');
    if (!verdictFor || verdictFor !== q || !q) { v.hidden = true; return; }
    v.hidden = false;
    const p = data.progress;
    const ocr = data.inbox_source === 'outlook' ? ' · เลขอ่านด้วย OCR ตรวจกับต้นฉบับก่อนใช้งาน' : '';
    if (exact.length) {
      const m = exact[0];
      const warn = exact.some((x) => x.needs_check);
      v.className = `verdict ${warn ? 'verdict--warn' : 'verdict--ok'}`;
      v.innerHTML = exact.length === 1
        ? `<b>${TICK}ตรวจสอบแล้ว: B/L ${esc(m.bl)} ส่งไปแหลมฉบังแล้ว</b><p>ส่งเมื่อ ${esc(m.scanned_at_label)}${sheetList(m) ? ` · ${esc(sheetOf(m))}` : ''}${warn ? ' · เลขอ่านไม่ชัด ตรวจกับต้นฉบับ' : ''}${esc(ocr)}</p>`
        : `<b>${TICK}ตรวจสอบแล้ว: พบ ${exact.length} ใบ B/L ที่ตรงกับ “${esc(raw.trim())}” ส่งไปแหลมฉบังแล้ว</b><p>ดูวัน เวลา และแผ่นที่ในตารางด้านล่าง${warn ? ' · มีเลขที่อ่านไม่ชัด ตรวจกับต้นฉบับ' : ''}${esc(ocr)}</p>`;
    } else if (offline) {
      v.className = 'verdict verdict--warn';
      v.innerHTML = `<b>${FLAG}ยังไม่พบ B/L “${esc(raw.trim())}” ในข้อมูลที่บันทึกไว้เมื่อ ${esc(lastOkAt ? whenLabel(lastOkAt) : '-')}</b><p>ตอนนี้ติดต่อเครื่องหลักไม่ได้ ผลที่ไม่พบอาจยังไม่ใช่ข้อมูลล่าสุด หน้านี้จะลองเชื่อมต่อและอัปเดตเอง</p>`;
    } else if (running()) {
      v.className = 'verdict';
      v.innerHTML = `<b>ยังตรวจสอบไม่เสร็จ: อ่านเอกสารแล้ว ${p.done}/${p.total} ฉบับ</b><p>ยังไม่พบ B/L นี้ในส่วนที่อ่านแล้ว ผลจะอัปเดตเองเมื่ออ่านครบ</p>`;
    } else if (near.length) {
      v.className = 'verdict verdict--warn';
      v.innerHTML = `<b>${FLAG}ตรวจสอบแล้ว: ไม่พบเลขตรงตัว แต่มี ${near.length} ใบที่ใกล้เคียง</b><p>OCR อาจอ่านตัวเลขคลาดเคลื่อน ตรวจเลข B/L กับต้นฉบับก่อนใช้งาน</p>`;
    } else {
      v.className = 'verdict verdict--none';
      v.innerHTML = `<b>${FLAG}ตรวจสอบแล้ว: ยังไม่พบ B/L “${esc(raw.trim())}” ในเอกสารที่สแกน ${data.window_days} วันล่าสุด</b>`;
    }
  }

  function render() {
    if (!data) return;
    const raw = $('q').value;
    const q = key(raw);
    const p = data.progress;
    $('clear').hidden = !raw;
    const exact = q ? data.items.filter((m) => key(m.bl).includes(q)) : data.items;
    const fuzzy = Boolean(q) && exact.length === 0;
    const near = fuzzy ? nearMatches(q, data.items) : [];
    const list = fuzzy ? near : exact;
    $('rows').innerHTML = list.slice(0, MAX_ROWS).map((m, i) => row(m, i, fuzzy ? '' : q, fuzzy)).join('');
    $('docs').hidden = list.length === 0;
    const limit = $('limit');
    limit.hidden = list.length <= MAX_ROWS;
    limit.textContent = `แสดง ${MAX_ROWS} จาก ${list.length} รายการ พิมพ์เลข B/L เพื่อค้นหารายการที่ต้องการ`;

    const empty = $('empty');
    if (!list.length) {
      empty.hidden = false;
      const more = !running() && data.window_days < MORE_DAYS ? `<div class="empty__act"><button type="button" class="btn" id="more">ค้นหาย้อนหลัง ${MORE_DAYS} วัน</button></div>` : '';
      empty.innerHTML = running()
        ? `<b>กำลังอ่านเอกสารจากอีเมล ${p.done}/${p.total} ฉบับ</b><p>ผลจะทยอยขึ้นในตารางเมื่ออ่านเสร็จ</p>`
        : (q
          ? `<b>ยังไม่พบการส่งไปแหลมฉบังของ B/L “${esc(raw.trim())}”</b><p>ใน ${data.window_days} วันล่าสุดไม่มีจดหมายสแกนที่อ่านเลขนี้ได้${more ? ' ถ้าเอกสารถูกสแกนเข้ามานานกว่านั้น กดค้นหาย้อนหลังได้' : ''}</p>`
          : `<b>ยังไม่มีจดหมายสแกนใน ${data.window_days} วันล่าสุด</b>${more ? '<p>ถ้าต้องการดูเอกสารที่สแกนเข้ามานานกว่านั้น กดค้นหาย้อนหลังได้</p>' : ''}`) + more;
    } else {
      empty.hidden = true;
    }
    $('finderHint').textContent = running()
      ? `กำลังอ่านเอกสารจากอีเมล ${p.done}/${p.total} ฉบับ … ผลที่เห็นยังไม่ครบ`
      : !data.items.length
      ? `ยังไม่มีจดหมายสแกนใน ${data.window_days} วันล่าสุด`
      : fuzzy && list.length
      ? `ไม่พบเลขตรงตัว แสดง ${list.length} รายการที่ใกล้เคียง เพราะ OCR อาจอ่านตัวเลขคลาดเคลื่อน ตรวจกับต้นฉบับก่อนใช้งาน`
      : q
      ? `พบ ${list.length} จาก ${data.items.length} ใบ B/L`
      : 'พิมพ์เลข B/L แล้วกดตรวจสอบ';
    verdict(q, raw, exact, near);
  }

  function apply(d) {
    data = d;
    $('asOf').textContent = `วันอ้างอิง ${d.as_of_label}`;
    $('srcChip').textContent = d.inbox_source === 'outlook' ? 'OUTLOOK' : 'DEMO';
    const pr = $('progress');
    pr.hidden = !d.progress.running;
    if (d.progress.running) {
      $('progressText').textContent = `กำลังอ่านเอกสารจากอีเมล ${d.progress.done}/${d.progress.total} ฉบับ (OCR บนเครื่องนี้ ผลจะทยอยขึ้นในตาราง)`;
      $('progressFill').style.width = `${d.progress.total ? Math.round((d.progress.done / d.progress.total) * 100) : 0}%`;
    }
    $('range').hidden = d.window_days <= 7;
    $('rangeText').textContent = `กำลังแสดงเอกสารที่สแกนย้อนหลัง ${d.window_days} วัน`;
    const n = $('notice');
    if (d.notice) { n.hidden = false; n.textContent = `${d.notice} จึงแสดงข้อมูล DEMO แทน`; }
    else if (d.warn) { n.hidden = false; n.textContent = d.warn; }
    else n.hidden = true; // ข้อความเตือน OCR ตัดออกแล้ว: แถวที่ไม่แน่ใจมีป้ายและเหตุผลบอกอยู่ในตารางเอง
    $('foot').textContent = `ข้อมูล: ${d.source}${d.checked_label ? ` · ตรวจอีเมลล่าสุด ${d.checked_label}` : ''}`;
  }

  function showOffline() {
    offline = true;
    if (data) data.progress = { ...data.progress, running: false }; // ไม่ค้างสถานะ "กำลังอ่าน" ของข้อมูลเก่า
    const n = $('notice');
    n.hidden = false;
    n.textContent = data
      ? `ตอนนี้ติดต่อเครื่องหลักไม่ได้ (อาจปิดเครื่องอยู่) แสดงข้อมูลที่บันทึกไว้เมื่อ ${lastOkAt ? whenLabel(lastOkAt) : '-'} · หน้านี้เปิดค้างไว้ได้ จะเชื่อมต่อและอัปเดตเองเมื่อเครื่องหลักกลับมา`
      : 'ตอนนี้ติดต่อเครื่องหลักไม่ได้ (อาจปิดเครื่องอยู่) และยังไม่มีข้อมูลที่บันทึกไว้ในเครื่องนี้ · หน้านี้เปิดค้างไว้ได้ จะเชื่อมต่อเองเมื่อเครื่องหลักกลับมา';
    $('progress').hidden = true;
    if (!data) $('finderHint').textContent = 'รอเชื่อมต่อเครื่องหลัก …';
  }

  // ดึงข้อมูลรอบเดียว ถ้ายังอ่านเบื้องหลังไม่เสร็จจะถามซ้ำทุก 2.5 วินาที ติดต่อไม่ได้จะเก็บข้อมูลเดิมไว้และลองใหม่เองทุก 30 วินาที
  async function load(days) {
    if (busy) return;
    busy = true;
    clearTimeout(timer);
    currentDays = days;
    const ctl = new AbortController();
    const abort = setTimeout(() => ctl.abort(), FETCH_MS);
    try {
      const r = await fetch(`/api/lcb-scan?days=${days}`, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      if (!d || !Array.isArray(d.items) || !d.progress) throw new Error('bad');
      lastOkAt = Date.now();
      offline = false;
      apply(d);
      saveLast(d);
    } catch (e) {
      showOffline();
      if (data) render();
      timer = setTimeout(() => load(currentDays), RETRY_MS);
      return;
    } finally {
      clearTimeout(abort);
      busy = false;
    }
    render();
    if (running()) timer = setTimeout(() => load(currentDays), 2500);
  }

  $('q').addEventListener('input', render);
  $('finderForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!key($('q').value)) { $('finderHint').textContent = 'พิมพ์เลข B/L ก่อนกดตรวจสอบ'; $('q').focus(); return; }
    verdictFor = key($('q').value);
    render();
  });
  $('clear').addEventListener('click', () => { $('q').value = ''; verdictFor = null; render(); $('q').focus(); });
  $('empty').addEventListener('click', (e) => {
    if (e.target.id !== 'more') return;
    if (key($('q').value)) verdictFor = key($('q').value); // ค้นย้อนหลังเสร็จแล้วแสดงผลตรวจสอบให้เลย
    load(MORE_DAYS);
  });
  $('back7').addEventListener('click', () => load(7));
  drawBoxes();

  const q0 = new URLSearchParams(location.search).get('q');
  if (q0) { $('q').value = q0; verdictFor = key(q0); }
  // เปิดหน้าแล้วโชว์ข้อมูลที่บันทึกไว้ครั้งก่อนทันที (ระหว่างรอเครื่องหลักตอบ) แล้วค่อยอัปเดตเมื่อดึงข้อมูลใหม่ได้
  const saved = loadLast();
  if (saved) {
    data = saved.data;
    data.progress = { ...data.progress, running: false };
    lastOkAt = saved.at;
    apply(data);
    $('notice').hidden = false;
    $('notice').textContent = `แสดงข้อมูลที่บันทึกไว้เมื่อ ${whenLabel(saved.at)} · กำลังเชื่อมต่อเครื่องหลักเพื่ออัปเดต`;
    render();
  }
  load(7);
  // หน้าที่เปิดค้างไว้ถามผลใหม่ทุก 1 นาที (เซิร์ฟเวอร์ตอบจากผลที่จำไว้ทันที และตรวจอีเมลใหม่เบื้องหลังทุกไม่กี่นาที) ข้ามถ้ากำลังอ่านอยู่
  setInterval(() => { if (!busy && !running() && !document.hidden) load(currentDays); }, 60 * 1000);
  // กลับมาเปิดหน้า (เช่น มือถือที่พักหน้าจอไว้) หรือเน็ตกลับมา: ดึงข้อมูลใหม่ทันที ไม่ต้องรอรอบ
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(currentDays); });
  window.addEventListener('online', () => load(currentDays));
  // เก็บโครงหน้าไว้ในเบราว์เซอร์ ให้หน้าที่เปิดค้างไว้/เปิดใหม่ยังขึ้นได้แม้เครื่องหลักปิด (ใช้ได้เมื่อเปิดผ่านลิงก์ https หรือ localhost)
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
