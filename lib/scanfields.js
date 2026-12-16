// ดึง ชื่อเรือ / เที่ยว / เลข B/L / Cnee จากข้อความ OCR ของเอกสารสแกน (D/O ที่แฟกซ์หรือสแกนเข้า Outlook)
// อ่านจากป้ายกำกับในเอกสารเท่านั้น ถ้าไม่พบหรืออ่านไม่ชัดจะคืนค่าว่าง ไม่เดา แล้วให้คนตรวจกับต้นฉบับ
// ข้อความ OCR อยู่ในหน่วยความจำ ใช้ดึงค่าแล้วทิ้ง ไม่เขียนไฟล์
// รองรับ 2 แบบ: ฟอร์ม D/O ที่ป้ายอยู่บรรทัดบนและค่าอยู่บรรทัดล่าง (B/L NO. / Consignee / Ocean Vessel Voy No.)
// และแบบป้ายกับค่าอยู่บรรทัดเดียวกัน (B/L: xxx, ชื่อเรือ / Vessel: xxx เที่ยว xxx)
const LOW_CONFIDENCE = 0.85; // บรรทัดที่คะแนน OCR ต่ำกว่านี้ถือว่าอ่านไม่ชัด

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const FIELDS = ['bl', 'vessel', 'voyage', 'cnee'];

// ป้ายหัวช่องของฟอร์ม ใช้บอกว่าค่าที่ต่อเนื่องหลายบรรทัดจบแล้ว
const STOP = /^(?:As\s+Carrier|CARGO|Notify|Vessel|Shipper|D\/O|B\/L|Pre\s+Carriage|Pla[cs]e|Piace|Port|Container|Authority|SHED|Final)/i;
const BL_CARRIER = /\bH[A-Z]{3,5}\d{9,12}\b/;
// เลข B/L ของสายเรือ (HASL + ตัวอักษร + ตัวเลข 11 หลัก) ตัวหลวมยอมให้ OCR อ่านตัวเลขเป็นตัวอักษรได้ เพื่อให้ยังเจอเลขแล้วค่อยติดธงให้ตรวจ
const BL_HASL = /\bHASL[A-Z0-9][A-Z0-9]{9,13}\b/i;
const BL_HASL_STRICT = /^HASL[A-Z]\d{11}$/; // HASL + รหัสท่า 1 ตัว + ตัวเลข 11 หลักพอดี

// แก้เลข B/L ของสายเรือที่ OCR อ่านตัวเลขเป็นตัวอักษร: เลขของบริษัทมีแต่เลขศูนย์ ไม่มีตัวอักษร O
// SAFE = แก้ได้แน่ใจ (O/Q/D → 0) ส่วน RISKY = เดาจากรูปทรงตัวอักษรที่คล้ายกัน ใช้แล้วติดธงให้ตรวจกับต้นฉบับ
const PORT_DIGIT = { 5: 'S', 7: 'K' };
const SAFE = { O: '0', Q: '0', D: '0' };
const RISKY = { I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
const RISKY_FIRST = { A: '0', E: '0', R: '0', U: '0', C: '0' }; // ตัวเลขตัวแรกหลังรหัสท่า (มักเป็น 0) ที่ OCR มักอ่านเป็นตัวอักษรอื่น
function fixHaslBl(value) {
  const m = /^HASL([A-Z0-9])([A-Z0-9]{9,13})$/.exec(value);
  if (!m) return { value, risky: false };
  const tail = m[2];
  // รหัสท่า (ตัวที่ 5) ต้องเป็นตัวอักษร ถ้า OCR อ่านเป็นเลขที่หน้าตาคล้ายตัวอักษร (5→S, 7→K) แก้แล้วติดธง
  const portFix = /\d/.test(m[1]) ? PORT_DIGIT[m[1]] : m[1];
  if (!portFix) return { value, risky: false };
  // เลขจริงมีตัวเลข 11 หลักพอดี ตัวอักษรที่ตามหลัง (1-2 ตัว) คือเส้นกรอบช่อง B/L ที่ OCR อ่านเป็นตัวอักษร (เช่น T K C E H) ไม่ใช่ส่วนของเลข จึงตัดทิ้ง
  const extra = tail.length - 11;
  if (extra < 0 || extra > 2) return { value, risky: false };
  const core = tail.slice(0, 11);
  let risky = /\d/.test(tail.slice(11)); // มีเลขเกินท้าย (เส้นกรอบถูกอ่านเป็นตัวเลข) ตัดทิ้งแต่ติดธงให้ตรวจ
  let out = '';
  for (let i = 0; i < core.length; i++) {
    const c = core[i];
    if (/\d/.test(c)) out += c;
    else if (SAFE[c]) out += SAFE[c];
    else if (i === 0 && RISKY_FIRST[c]) { out += RISKY_FIRST[c]; risky = true; }
    else if (RISKY[c]) { out += RISKY[c]; risky = true; }
    else return { value, risky: false };
  }
  return { value: 'HASL' + portFix + out, risky: risky || portFix !== m[1] };
}
const withFix = (found) => {
  if (!found.value) return found;
  const f = fixHaslBl(found.value.toUpperCase());
  return { ...found, value: f.value, risky: f.risky };
};
// เที่ยวเรือ เช่น 2613S (ยอมให้ OCR อ่านเลข 0 เป็น O เช่น 261ON แล้วแปลงกลับ)
const VOY = /(?<![A-Za-z0-9])(\d[0-9O]{3}[SNEW])(?![A-Za-z0-9])/;
const fixVoy = (v) => v.toUpperCase().replace(/O/g, '0');
// เที่ยวเรือรูปแบบ ปี(2 หลัก)+สัปดาห์(01-53) เช่น 2613S ถ้าไม่เข้าแบบนี้ OCR น่าจะอ่านผิด
const voyOk = (v) => /^2[5-7](0[1-9]|[1-4]\d|5[0-3])[SNEW]$/.test(v);
// ตัดสระ/วรรณยุกต์ไทยที่ OCR แทรกเข้ามาในเลขภาษาอังกฤษ และแปลงตัว อ/๐ ที่มักถูกอ่านแทนเลข 0
const latin = (l) => {
  const t = l.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').replace(/อ/g, 'O').replace(/๐/g, '0');
  // บรรทัดที่เป็นเลข B/L ของสายเรือ (ขึ้นต้น HASL) OCR มักแทรกจุด จุลภาค หรือเว้นวรรคกลางเลข ตัดทิ้งให้เป็นเลขต่อเนื่อง
  return /^\s*HASL/i.test(t) ? t.replace(/[\s.,]/g, '') : t;
};

// แต่ละตัวค้นหาคืน { value, at: [ดัชนีบรรทัดที่ใช้] } เพื่อเอาคะแนน OCR ของบรรทัดเหล่านั้นไปตัดสินว่าอ่านชัดไหม
const none = { value: '', at: [] };

function findBl(rawLines) {
  const lines = rawLines.map(latin);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?:B\/L|\bBL\b|Bill\s+of\s+Lading)[ \t]*(?:No\.?|Number|#|เลขที่)?[ \t]*[:：#]?[ \t]*([A-Z0-9][A-Z0-9-]{6,})/i);
    if (m && /\d/.test(m[1])) return withFix({ value: m[1].toUpperCase(), at: [i] });
  }
  // ฟอร์ม D/O: เลข B/L อยู่ใต้ป้าย "B/L NO." (OCR อาจเพี้ยนเป็น "BL NO," ได้) เลข D/O NO. หน้าตาคล้ายกันจึงดูป้ายล่าสุดก่อนหน้า
  const labelBefore = (i) => {
    const before = lines.slice(Math.max(0, i - 4), i);
    return { bl: before.map((l) => /B\/?L\s*N[O0]/i.test(l)).lastIndexOf(true), dO: before.map((l) => /D\/O\s*N[O0]/i.test(l)).lastIndexOf(true) };
  };
  for (const re of [BL_HASL, BL_CARRIER]) {
    const cands = [];
    lines.forEach((l, i) => { const m = l.match(re); if (m) cands.push({ value: m[0].toUpperCase(), i }); });
    const good = cands.filter((c) => { const t = labelBefore(c.i); return !(t.dO > t.bl); }); // ตัวที่อยู่ใต้ป้าย D/O NO. ไม่ใช่เลข B/L
    const near = good.find((c) => labelBefore(c.i).bl >= 0);
    const pick = near || good[0];
    if (pick) return withFix({ value: pick.value, at: [pick.i] });
  }
  const demo = lines.findIndex((l) => /\bBL-[A-Z0-9-]{4,}\b/i.test(l));
  if (demo >= 0) return { value: lines[demo].match(/\bBL-[A-Z0-9-]{4,}\b/i)[0].toUpperCase(), at: [demo] };
  return none;
}

function findVesselVoyage(lines) {
  // ฟอร์ม D/O: ใต้ป้าย "Ocean Vessel / Voy No." มีบรรทัดค่า เช่น "<ชื่อเรือ> 2606S" (ชื่อเรืออาจขึ้นบรรทัดใหม่ก็ได้)
  const start = lines.findIndex((l) => /Ocean\s*Ves/i.test(l));
  if (start >= 0) {
    for (let i = start; i < Math.min(lines.length, start + 8); i++) {
      const m = lines[i].match(VOY);
      if (!m) continue;
      let name = clean(lines[i].slice(0, m.index));
      const at = [i];
      if (name && !/\s/.test(name) && i - 1 > start) {
        const prev = clean(lines[i - 1]);
        if (/^[A-Z]{3,}$/.test(prev) && !STOP.test(prev)) { name = `${prev} ${name}`; at.unshift(i - 1); }
      }
      return { vessel: { value: name, at: name ? at : [] }, voyage: { value: fixVoy(m[1]), at: [i] } };
    }
  }
  // ไม่พบป้าย Ocean Vessel (OCR อ่านป้ายเพี้ยน): หาบรรทัดรูปแบบ "<ชื่อเรือ> 2613S"
  for (let i = 0; i < lines.length; i++) {
    const m = clean(lines[i]).match(/^([A-Z][A-Z0-9 .'&-]{2,}?)\s+(\d[0-9O]{3}[SNEW])$/);
    if (m && !STOP.test(m[1])) return { vessel: { value: m[1], at: [i] }, voyage: { value: fixVoy(m[2]), at: [i] } };
  }
  // แบบป้ายกับค่าอยู่บรรทัดเดียวกัน
  let vessel = none; let voyage = none;
  lines.forEach((l, i) => {
    if (!vessel.value) {
      const m = l.match(/(?:Vessel(?:\s*Name)?|ชื่อเรือ|\bVSL\b)[ \t]*[:：]?[ \t]*([A-Z][A-Z0-9 .'&-]*?)(?=\s+(?:เที่ยว|Voy|V\.)|\s{2,}|\s*$)/i);
      const v = m ? clean(m[1]).replace(/^M\/?V\.?\s+/i, 'MV ') : '';
      if (v.length >= 3 && !/^(?:Voy|Arrival)/i.test(v)) vessel = { value: v, at: [i] };
    }
    if (!voyage.value) {
      const m = l.match(/(?:เที่ยว|Voy(?:age)?\.?(?:\s*No\.?)?|(?<![A-Za-z])V\.)[ \t]*[:：]?[ \t]*([A-Z0-9][A-Z0-9-]{2,7})(?![A-Za-z0-9])/i);
      if (m && /\d/.test(m[1])) voyage = { value: m[1].toUpperCase(), at: [i] };
    }
  });
  return { vessel, voyage };
}

function findCnee(lines) {
  const LABEL = /^\s*(?:Cons.{1,3}gnee|Cnee|ผู้รับสินค้า|ผู้รับตราส่ง)\s*[:：]?\s*(.*)$/i; // Cons.{1,3}gnee ทนต่อ OCR สะกด Consignee เพี้ยน
  const i = lines.findIndex((l) => LABEL.test(l));
  if (i < 0) return none;
  const same = clean(lines[i].match(LABEL)[1]);
  if (same) return { value: same.slice(0, 90), at: [i] };
  // ชื่อบริษัทอยู่บรรทัดถัดจากป้าย และอาจยาวต่ออีกบรรทัด (สูงสุด 3 บรรทัด จนเจอป้ายช่องถัดไป)
  const parts = []; const at = [];
  for (let j = i + 1; j < lines.length && parts.length < 3; j++) {
    const t = clean(lines[j]);
    if (!t || STOP.test(t)) break;
    parts.push(t); at.push(j);
  }
  return parts.length ? { value: parts.join(' ').slice(0, 90), at } : none;
}

// lines = [{ text, confidence }] ของหน้าเดียว; คืนค่าที่ดึงได้ + ชื่อช่องที่อ่านไม่ชัด
function extractScanFields(lines) {
  const texts = lines.map((l) => l.text);
  const vv = findVesselVoyage(texts);
  const found = { bl: findBl(texts), vessel: vv.vessel, voyage: vv.voyage, cnee: findCnee(texts) };
  const out = {}; const low = [];
  // เลข B/L ของสายเรือผิดรูปแบบ (มีตัวอักษรปนในส่วนตัวเลข = OCR อ่านเพี้ยนแน่นอน) ติดธงให้ตรวจ
  if (/^HASL/.test(found.bl.value) && (found.bl.risky || !BL_HASL_STRICT.test(found.bl.value))) low.push('bl');
  if (found.voyage.value && /^\d{4}[SNEW]$/.test(found.voyage.value) && !voyOk(found.voyage.value)) low.push('voyage');
  FIELDS.forEach((k) => {
    out[k] = found[k].value;
    if (found[k].value && found[k].at.length && Math.min(...found[k].at.map((i) => lines[i].confidence)) < LOW_CONFIDENCE && !low.includes(k)) low.push(k);
  });
  return { ...out, low_confidence: low };
}

// pages = [[{ text, confidence }, ...], ...] หนึ่งไฟล์แนบอาจมีหลายหน้า และแต่ละหน้าอาจเป็น D/O คนละใบ
// คืนผลเฉพาะหน้าที่เป็น D/O จริง: พบเลข B/L หรือพบอย่างน้อย 2 ช่อง (หน้าต่อเนื่อง/หน้าเปล่า/ใบปะหน้าไม่นับเป็นเอกสารใหม่)
function extractScanPages(pages) {
  return pages
    .map((lines, idx) => ({ page: idx + 1, attach: lines.some((l) => /^[\s=<>-]*ATTACHED\s+\S{4,6}|Container\s+Information/i.test(l.text) /* หัวหน้า "ATTACHED ORDER" (OCR อาจสะกดเพี้ยน) */), ...extractScanFields(lines) }))
    .filter((r) => !r.attach) // หน้า ATTACHED ORDER = รายชื่อตู้ต่อท้าย ไม่ใช่ D/O ใบใหม่
    .filter((r) => r.bl || FIELDS.filter((k) => r[k]).length >= 2);
}

// โหมดอ่านเฉพาะเลข B/L: คืนทีละหน้าที่เป็นใบ D/O และพบเลข B/L พร้อมเลขแผ่น (หน้าในไฟล์) ไม่อ่านชื่อเรือ/เที่ยว/Cnee
// alts = [{ name, pages }] ผลอ่านซ้ำแบบอื่นของหน้าเดียวกัน: ใช้เป็นตัวเลือกเพิ่มให้ฝั่งตรวจเทียบกับ portal (ไม่ใช่การเดา)
// boxes = [[ข้อความ, ...] ต่อหน้า] ผลอ่านซ้ำบริเวณ "B/L NO." เป็นตัวเลือกเสริมเท่านั้น (ทดสอบแล้วแม่นน้อยกว่าอ่านทั้งแถบบน ห้ามใช้เป็นเลขหลัก)
// หน้าต่อท้าย (ATTACHED ORDER / รายการตู้) พิมพ์เลข B/L ของใบก่อนหน้าซ้ำอีกครั้งด้วยฟอนต์อื่น จึงเป็นอีกแหล่งอ่านเลขเดียวกัน
const isAttached = (lines) => lines.some((l) => /^[\s=<>-]*ATTACHED\s+\S{4,6}|Container\s+Information/i.test(l.text));
function editDist(a, b, cap = 4) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function extractBlPages(pages, alts = [], boxes = []) {
  const out = [];
  // เลข B/L ที่อ่านได้จากหน้าต่อท้ายแต่ละหน้า (ทุกแบบภาพ)
  const contReads = new Map();
  pages.forEach((lines, idx) => {
    if (!isAttached(lines)) return;
    const vals = [findBl(lines.map((l) => l.text)).value, ...alts.map((a) => (a.pages[idx] ? findBl(a.pages[idx].map((l) => l.text)).value : ''))].filter(Boolean);
    if (vals.length) contReads.set(idx, vals);
  });
  pages.forEach((lines, idx) => {
    if (lines.some((l) => /^[\s=<>-]*ATTACHED\s+\S{4,6}|Container\s+Information/i.test(l.text))) return; // หน้ารายการต่อท้าย
    // ใบ D/O จริงต้องมีหัวช่องของฟอร์ม (D/O NO, Consignee, Shipper, CARGO DELIVERY ORDER ฯลฯ) หน้าต่อท้ายที่มีแค่เลข B/L ไม่นับ
    if (!lines.some((l) => /D\s*[\/I|l]\s*O\s*N[O0]|Cons.{1,3}gnee|Sh.{1,2}pper|CARGO|DELIV|Notify/i.test(l.text))) return;
    const found = findBl(lines.map((l) => l.text));
    // ผลอ่านเฉพาะกรอบเลข B/L (หลายขนาดภาพ) ผ่านตัวตรวจรูปแบบเดียวกัน
    const boxVals = (boxes[idx] || []).map((t) => findBl([{ text: 'B/L NO.' }, { text: t }].map((l) => l.text))).filter((f) => f.value).map((f) => f.value);
    // ผลอ่านซ้ำแบบอื่นของหน้านี้ (ภาพขาว-ดำ ขยาย ย่อ) ที่พบเลข B/L
    const alt = alts.map((a) => (a.pages[idx] ? findBl(a.pages[idx].map((l) => l.text)) : none)).filter((f) => f.value).map((f) => f.value);
    if (!found.value && !alt.length) return;
    const primary = found.value || alt[0];
    // เลขจากหน้าต่อท้ายที่ตามหลังใบนี้ติดกัน: ใช้เป็นตัวเลือกเสริมเฉพาะที่ต่างจากเลขที่อ่านได้ไม่เกิน 3 ตัวอักษร (กันหน้าต่อท้ายของใบอื่น) ยังต้องตรงกับ portal เป๊ะจึงยืนยัน
    const cont = [];
    for (let k = idx + 1; contReads.has(k); k++) cont.push(...contReads.get(k).filter((v) => [primary, ...alt].some((x) => editDist(v, x, 3) <= 3)));
    const low = [];
    if (!found.value || (/^HASL/.test(found.value) && (found.risky || !BL_HASL_STRICT.test(found.value)))) low.push('bl');
    else if (found.at.length && Math.min(...found.at.map((i) => lines[i].confidence)) < LOW_CONFIDENCE) low.push('bl');
    out.push({ page: idx + 1, bl: primary, bl_alts: [...new Set([...alt, ...boxVals, ...cont].filter((v) => v !== primary))], low_confidence: low });
  });
  return out;
}

module.exports = { extractScanFields, extractScanPages, extractBlPages, LOW_CONFIDENCE };
