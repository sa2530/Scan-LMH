// หน้า "ข้อมูลจาก portal API" (ตัวเลือก)
// ลำดับแหล่งข้อมูล:
//   1) SVMS portal API ผ่านชุด API ของสำนักงาน (อ่านอย่างเดียว) ถ้าติดตั้งชุดไว้ (SVMS_KIT_DIR หรือ ~/SinokorAPI/Thailand_HEUNG-A)
//   2) API ทั่วไปจากตัวแปรสภาพแวดล้อม PORTAL_API_URL + PORTAL_API_KEY (JSON รูปแบบเดียวกับ data/portal-api.json)
//   3) ชุดล่าสุดที่เก็บบนเครื่อง data/portal-api.json (DEMO)
// ที่อยู่ คีย์ และอีเมลอยู่ในตัวแปรสภาพแวดล้อมหรือ .env ของชุด API เท่านั้น ไม่เขียนในโค้ด ไม่ส่งไปหน้าเว็บ ไม่ลง log
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NEAR_FREE_TIME_DAYS } = require('./emails');

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAY_MS = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const diffDays = (a, b) => Math.round((toMs(a) - toMs(b)) / DAY_MS);
const thaiDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const ymd = (s) => (s && /^\d{8}$/.test(String(s)) ? `${String(s).slice(0, 4)}-${String(s).slice(4, 6)}-${String(s).slice(6, 8)}` : null);
const addDays = (iso, n) => new Date(toMs(iso) + n * DAY_MS).toISOString().slice(0, 10);

const MSG_NO_CONFIG = 'ยังไม่ได้ตั้งค่าการเชื่อมต่อ portal API จึงแสดงชุดล่าสุดที่เก็บบนเครื่องแทน';
const MSG_FAILED = 'ขออภัย ตอนนี้ดึงข้อมูลจาก portal API ไม่สำเร็จ จึงแสดงชุดล่าสุดที่เก็บบนเครื่องแทน ลองกดรีเฟรชอีกครั้งภายหลังได้';

const SVMS_KIT_DIR = process.env.SVMS_KIT_DIR || path.join(os.homedir(), 'SinokorAPI', 'Thailand_HEUNG-A');
const SVMS_SCRIPT = path.join(__dirname, '..', 'scripts', 'svms_portal.py');
const PORT_NAMES = { THLCH: 'แหลมฉบัง (THLCH)', THBKK: 'กรุงเทพ (THBKK)' };
const SVMS_TTL = 5 * 60 * 1000;
// ตู้ที่แสดงในหน้า: ใกล้หมด/เพิ่งเกินฟรีไทม์ และตู้ที่มีในจดหมาย (ตู้ค้างรับเก่าหลายร้อยวันไม่แสดง แต่นับรวมในสรุป)
const RECENT_OVER_DAYS = 3;
const MAX_CONTAINER_ROWS = 120;

// ---------- แหล่ง 3: ชุดในเครื่อง / แหล่ง 2: API ทั่วไป ----------
function validate(d) {
  if (!d || typeof d !== 'object' || !ISO.test(String(d.as_of))
    || !Array.isArray(d.vessels) || !Array.isArray(d.containers)) {
    throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
  }
  return d;
}

async function fetchFromApi(env) {
  const res = await fetch(env.PORTAL_API_URL, {
    headers: { Authorization: `Bearer ${env.PORTAL_API_KEY}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return validate(await res.json());
}

function freeTimeOf(asOf, gateIn, freeDays) {
  const used = diffDays(asOf, gateIn);
  const left = freeDays - used;
  return {
    used, free_days: freeDays, left,
    text: left < 0 ? `เกินฟรีไทม์ ${-left} วัน` : left === 0 ? 'ครบฟรีไทม์วันนี้' : `เหลือฟรีไทม์ ${left} วัน`,
  };
}

// ตารางจากชุด portal-api.json (รูปแบบเดิม) เทียบกับเลขในโฟลเดอร์ data
function fromSnapshot(set, readData) {
  const asOf = set.as_of;
  const demurrage = readData('demurrage.json');

  const vessels = readData('vessels.json').map((dv) => {
    const p = set.vessels.find((x) => x.vessel === dv.vessel && x.voyage === dv.voyage);
    if (!p) return { vessel: dv.vessel, voyage: dv.voyage, found: false, delayed: false };
    const delta = diffDays(p.eta, p.plan_eta);
    return {
      vessel: p.vessel, voyage: p.voyage, found: true,
      terminal: p.terminal, berth: p.berth, phase: p.phase,
      eta_label: thaiDate(p.eta), plan_eta_label: thaiDate(p.plan_eta),
      delta, delayed: delta > 0, // ETA ช้ากว่าแผน = เลื่อน
      cargo: `${p.discharged} / ${p.remaining}`,
    };
  });

  const containers = readData('containers.json').map((dc) => {
    const p = set.containers.find((x) => x.container === dc.container);
    if (!p) return { container: dc.container, bl: dc.bl, found: false, near: false };
    const rule = (demurrage.rules || []).find((r) => r.equipment === p.equipment);
    const ft = rule && p.gate_in ? freeTimeOf(asOf, p.gate_in, rule.free_time_days) : null;
    return {
      container: p.container, bl: p.bl, found: true, equipment: p.equipment,
      terminal: p.terminal, yard: p.yard, move: p.move, hold: p.hold,
      date_label: p.gate_in ? thaiDate(p.gate_in) : '',
      free_time: ft, near: Boolean(ft && ft.left <= NEAR_FREE_TIME_DAYS),
    };
  });

  const rank = (r, hot) => (hot ? 0 : r.found ? 1 : 2);
  vessels.sort((a, b) => rank(a, a.delayed) - rank(b, b.delayed));
  containers.sort((a, b) => rank(a, a.near) - rank(b, b.near));

  const vf = vessels.filter((v) => v.found).length;
  const cf = containers.filter((c) => c.found).length;
  const delayed = vessels.filter((v) => v.delayed).length;
  const near = containers.filter((c) => c.near).length;
  return {
    as_of: asOf,
    cargo_header: 'ยกแล้ว / คงเหลือ',
    date_header: 'Gate in',
    summary: [
      { num: `${vf}/${vessels.length}`, label: 'เที่ยวที่พบในชุดนี้' },
      { num: delayed, label: 'ETA เลื่อนจากแผน', attn: delayed > 0 },
      { num: `${cf}/${containers.length}`, label: 'ตู้ที่พบในชุดนี้' },
      { num: near, label: 'ตู้ใกล้หมดฟรีไทม์', attn: near > 0 },
    ],
    vessels,
    containers,
  };
}

// ---------- แหล่ง 1: SVMS ผ่านชุด API ของสำนักงาน ----------
function runSvms() {
  return new Promise((resolve, reject) => {
    execFile('python', [SVMS_SCRIPT], {
      windowsHide: true, timeout: 180000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8',
      env: { ...process.env, SVMS_KIT_DIR, PYTHONIOENCODING: 'utf-8' },
    }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || '').trim().split(/\s/)[0] || 'SVMS_FAILED'));
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(new Error('SVMS_BAD_OUTPUT')); }
    });
  });
}

function fromSvms(raw, mailItems) {
  const asOf = raw.today;
  const delayOf = new Map(); // port|vsl|voyage -> delay days
  const vessels = [];
  const seen = new Set();

  Object.entries(raw.ports).forEach(([port, p]) => {
    (p.info || []).forEach((i) => delayOf.set(`${port}|${i.vsl_cd}|${i.vyg}`, Number(i.delay) || 0));
    (p.schedule || []).forEach((s) => {
      const key = `${port}|${s.vsl_cd}|${s.vyg}`;
      if (seen.has(key)) return;
      seen.add(key);
      const eta = ymd(s.eta);
      if (!eta) return;
      const delay = delayOf.get(key) || 0;
      const planEta = addDays(eta, -delay);
      const arrived = ymd(s.ta);
      const departed = ymd(s.td);
      const phase = departed ? 'ออกเรือแล้ว' : arrived ? 'เทียบท่า' : eta < asOf ? 'เลยกำหนด ETA' : 'รอเทียบ';
      vessels.push({
        vessel: s.vsl_nm || s.vsl_cd, voyage: s.vyg || '', found: true,
        terminal: PORT_NAMES[port] || port, berth: [s.wharf, s.tmnl].filter(Boolean).join(' · ') || '—',
        phase, eta, eta_label: thaiDate(eta), plan_eta_label: thaiDate(planEta),
        delta: delay, delayed: delay > 0,
        cargo: s.disc != null || s.load != null ? `${s.disc ?? 0} / ${s.load ?? 0}` : '—',
      });
    });
  });
  vessels.sort((a, b) => (b.delayed - a.delayed) || a.eta.localeCompare(b.eta) || a.vessel.localeCompare(b.vessel));

  // ตู้ค้างรับ (import not pickup)
  const mailCntrs = new Set((mailItems || []).map((m) => m.container).filter(Boolean));
  const all = [];
  Object.entries(raw.ports).forEach(([port, p]) => {
    (p.notpickup || []).forEach((r) => {
      if (!r.cntr) return;
      const free = Number(r.free); const stay = Number(r.staying);
      const left = Number.isFinite(free) && Number.isFinite(stay) ? free - stay : null;
      all.push({ port, r, left, over: Number(r.over) || 0 });
    });
  });
  const wanted = all.filter((x) => mailCntrs.has(x.r.cntr)
    || (x.left != null && x.left <= NEAR_FREE_TIME_DAYS && x.over <= RECENT_OVER_DAYS));
  const uniq = new Map();
  wanted.forEach((x) => { if (!uniq.has(x.r.cntr)) uniq.set(x.r.cntr, x); });
  const containers = [...uniq.values()]
    .sort((a, b) => (a.left ?? 999) - (b.left ?? 999))
    .slice(0, MAX_CONTAINER_ROWS)
    .map(({ port, r, left }) => {
      const gate = ymd(r.eq_date);
      const ft = left == null ? null : {
        used: Number(r.staying), free_days: Number(r.free), left,
        text: left < 0 ? `เกินฟรีไทม์ ${-left} วัน` : left === 0 ? 'ครบฟรีไทม์วันนี้' : `เหลือฟรีไทม์ ${left} วัน`,
      };
      return {
        container: r.cntr, bl: r.bl || '', found: true, equipment: r.tpsz || '',
        terminal: PORT_NAMES[port] || port, yard: r.loc || '—', move: r.mvcd || '—', hold: '',
        date_label: gate ? thaiDate(gate) : '',
        free_time: ft, near: Boolean(ft && ft.left <= NEAR_FREE_TIME_DAYS),
      };
    });

  const delayed = vessels.filter((v) => v.delayed).length;
  const near = containers.filter((c) => c.near).length;
  return {
    as_of: asOf,
    cargo_header: 'ตู้ลง / ขึ้น (ตามแผน)',
    date_header: 'วันที่เคลื่อนย้ายล่าสุด',
    summary: [
      { num: vessels.length, label: `เรือเข้าท่าไทย (${PORTS_LABEL(raw)})` },
      { num: delayed, label: 'ETA เลื่อนจากแผน', attn: delayed > 0 },
      { num: all.length, label: 'ตู้ค้างรับทั้งหมด (import not pickup)' },
      { num: near, label: 'ตู้ใกล้หมด/เพิ่งเกินฟรีไทม์ที่แสดง', attn: near > 0 },
    ],
    vessels,
    containers,
    partial: (raw.errors || []).length > 0,
  };
}
const PORTS_LABEL = (raw) => `${thaiDate(ymd(raw.from))} – ${thaiDate(ymd(raw.to))}`;

// ---------- รวมทุกแหล่ง ----------
let svmsCache = null; // { at, value }
let svmsInflight = null;

async function loadSvms(force) {
  if (!force && svmsCache && Date.now() - svmsCache.at < SVMS_TTL) return svmsCache.value;
  if (!svmsInflight) {
    svmsInflight = runSvms()
      .then((v) => { svmsCache = { at: Date.now(), value: v }; return v; })
      .finally(() => { svmsInflight = null; });
  }
  return svmsInflight;
}

async function buildPortalApi({ env, readData, inbox, force }) {
  let result; let source; let notice = null;

  if (fs.existsSync(SVMS_KIT_DIR) && String(env.PORTAL_SOURCE || '').toLowerCase() !== 'local') {
    try {
      result = fromSvms(await loadSvms(force), inbox && inbox.items);
      source = 'svms';
      if (result.partial) notice = 'ดึงข้อมูลจาก portal API ได้บางส่วน ข้อมูลบางตารางอาจไม่ครบ ลองกดรีเฟรชอีกครั้ง';
    } catch (err) {
      console.warn('SVMS: ดึงข้อมูลไม่สำเร็จ ใช้ชุดที่เก็บบนเครื่องแทน');
      notice = MSG_FAILED;
    }
  }

  if (!result && env.PORTAL_API_URL && env.PORTAL_API_KEY) {
    try {
      result = fromSnapshot(await fetchFromApi(env), readData);
      source = 'api';
      notice = null;
    } catch (err) {
      console.warn('portal API: ดึงข้อมูลไม่สำเร็จ ใช้ชุดที่เก็บบนเครื่องแทน');
      notice = MSG_FAILED;
    }
  }

  if (!result) {
    result = fromSnapshot(validate(readData('portal-api.json')), readData);
    source = 'local';
    notice = notice || MSG_NO_CONFIG;
  }

  return {
    ...result,
    as_of_label: thaiDate(result.as_of),
    source,
    source_label: { svms: 'SVMS portal API (ชุด API ของสำนักงาน)', api: 'portal API', local: 'ชุดล่าสุดที่เก็บบนเครื่อง' }[source],
    notice,
  };
}

module.exports = { buildPortalApi };
