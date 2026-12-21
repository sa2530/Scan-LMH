// Shipping Ops Portal
// จดหมายอ่านจาก classic Outlook บนเครื่องนี้ (อ่านอย่างเดียว) ถ้าอ่านไม่ได้ใช้ไฟล์ DEMO ใน data
// ข้อมูลอ้างอิง (ตู้ ตารางเรือ เรท) อ่านจากโฟลเดอร์ data ฝั่งเซิร์ฟเวอร์ ไม่เขียนที่อยู่/คีย์ API ในโค้ด
const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const { buildEmailsToday } = require('./lib/emails');
const { buildInboxTasks } = require('./lib/inbox');
const { buildBookings } = require('./lib/bookings');
const { buildEtaChanges } = require('./lib/eta');
const { buildDoQueue } = require('./lib/doqueue');
const { buildPortalApi } = require('./lib/portalapi');
const { readOutlookInbox } = require('./lib/outlook');
const { createInboxSource } = require('./lib/inboxsource');
const { buildLcbScan } = require('./lib/lcbscan');
const blMaster = require('./lib/blmaster');
const tunnel = require('./lib/tunnel');
const gateway = require('./lib/gateway');
const pageImages = require('./lib/pageimages');
const { writeQrFiles } = require('./lib/qrfiles');
const outlookScan = require('./lib/outlookscan');
const { createScanSource } = require('./lib/scansource');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PAGES_DIR = path.join(PUBLIC_DIR, 'pages');

const PORT = Number(process.env.PORT) || 3000;
// ข้อมูลอยู่บนเครื่องเรา: ฟังเฉพาะ localhost
const HOST = process.env.HOST || '127.0.0.1';

// ---------- เปิดให้เครื่องอื่นเข้าได้ (ต้องตั้ง HOST เป็น 0.0.0.0 เอง) ----------
// เครื่องนี้ (loopback) เข้าได้ทุกหน้าโดยไม่ต้องใส่รหัส เครื่องอื่นต้องใส่รหัสผ่านจาก PORTAL_ACCESS_CODE
// และเห็นเฉพาะหน้า เอกสารสแกนแหลมฉบัง กับข้อมูลของหน้านั้น (โมดูลอื่นมีข้อมูลจดหมายมากกว่า จึงไม่เปิดให้)
// รหัสอ่านจากตัวแปรสภาพแวดล้อมเท่านั้น ไม่เขียนในโค้ด ถ้าเปิดให้เครื่องอื่นแต่ไม่ตั้งรหัส เซิร์ฟเวอร์จะไม่ยอมเริ่มทำงาน
const ACCESS_CODE = process.env.PORTAL_ACCESS_CODE || '';
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1'];
const LAN_MODE = !LOOPBACK_HOSTS.includes(HOST);
// PORTAL_PUBLIC=1: เปิดเป็นสาธารณะ ใครมีลิงก์ก็เข้าดูได้โดยไม่ต้องใส่รหัส (ยังอ่านอย่างเดียว เห็นเฉพาะหน้า เอกสารสแกนแหลมฉบัง และบอกเสิร์ชเอนจินไม่ให้เก็บหน้านี้)
const PUBLIC_MODE = process.env.PORTAL_PUBLIC === '1';
const SESSION_TOKEN = crypto.createHash('sha256').update(`portal-session:${ACCESS_CODE}`).digest('hex'); // ค่าในคุกกี้ของคนที่สแกน QR (เปลี่ยนรหัส = ต้องสแกน QR ใหม่)
const isLoopbackAddr = (a) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);
const REMOTE_ALLOWED = new Set(['/healthz', '/lcb-scan', '/api/lcb-scan', '/styles.css', '/pages/lcb-scan.css', '/pages/lcb-scan.js', '/sw.js']);
// คำขอที่ผ่านอุโมงค์/พร็อกซี (เช่น Cloudflare Tunnel) ต่อเข้ามาจาก 127.0.0.1 แต่ไม่ใช่เครื่องนี้ ต้องนับเป็นเครื่องอื่นเสมอ (มีหัว cf-/x-forwarded)
// ภาพหน้าที่ไม่แน่ใจ: คนนอก (LAN/อุโมงค์) เห็นเฉพาะภาพตัดช่อง B/L NO. ภาพทั้งหน้ามีชื่อบริษัท/ที่อยู่ของลูกค้า เปิดได้เฉพาะบนเครื่องนี้โดยตรง
const PAGE_IMG = /^\/api\/lcb-scan\/page\/(SC-[0-9a-f]{8}-p\d{1,3})\/(crop|full)$/;
const remoteOk = (p) => REMOTE_ALLOWED.has(p) || (PAGE_IMG.test(p) && p.endsWith('/crop'));
// พร็อกซีบางตัว (เช่น Tailscale Funnel, ngrok) อาจไม่ใส่หัว x-forwarded เสมอไป จึงนับเป็นคำขอจากข้างนอกด้วยถ้าชื่อเว็บ (Host) ที่ขอไม่ใช่ localhost
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i;
const viaProxy = (req) => Boolean(req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for'] || req.headers.forwarded)
  || !LOCAL_HOST.test(String(req.headers.host || '').replace(/:\d+$/, ''));
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const fails = new Map(); // ip → { n, until } กันการเดารหัส: ผิด 5 ครั้งรอ 1 นาที

if (LAN_MODE && !PUBLIC_MODE && ACCESS_CODE.length < 6) {
  console.error('ไม่เริ่มเซิร์ฟเวอร์: เปิดให้เครื่องอื่นเข้าได้ ต้องตั้งรหัสผ่าน PORTAL_ACCESS_CODE ยาวอย่างน้อย 6 ตัวอักษรก่อน');
  process.exit(1);
}

function readData(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
}

const { getInbox, warmUp, peekInbox } = createInboxSource({ env: process.env, readData, readOutlookInbox });
// จดหมายสแกนจาก FAXIMILE (อ่านไฟล์แนบด้วย OCR บนเครื่อง) ใช้แหล่งแยกจาก Inbox ข้อความ แต่ยึดกติกา 7 วันและถอยไปไฟล์ DEMO เหมือนกัน
pageImages.init(path.join(__dirname, 'local-data', 'scan-crops')); // ภาพช่อง B/L ของแถวที่ต้องตรวจ เก็บในเครื่อง เปิดใหม่แล้วยังดูได้
const scanSource = createScanSource({ env: process.env, readData, scanner: outlookScan, cacheFile: path.join(__dirname, 'local-data', 'scan-cache.json') });

// ทะเบียนโมดูล: หน้าไหนมีไฟล์ public/pages/<slug>.html แล้วจะเปิดใช้เองอัตโนมัติ
// โมดูลใหม่แค่เพิ่มไฟล์หน้า ไม่ต้องแก้หน้าแรก
const MODULES = [
  { slug: 'emails-today', group: 'main', icon: 'mail', title: 'สรุปอีเมลวันนี้',
    desc: 'ภาพรวมจดหมายเข้า แยกตามประเภท ของด่วนขึ้นก่อน' },
  { slug: 'inbox-tasks', group: 'main', icon: 'inbox', title: 'กล่องงานจากอีเมล',
    desc: 'งานที่ได้จากจดหมาย จัดกลุ่มตามประเภทและสถานะ' },
  { slug: 'bookings', group: 'main', icon: 'package', title: 'ติดตาม Booking',
    desc: 'ติดตามบุ๊คกิ้งจากจดหมาย เทียบกับตู้และตารางเรือ' },
  { slug: 'eta-changes', group: 'main', icon: 'clock', title: 'แจ้ง ETA เปลี่ยน',
    desc: 'เรือที่ ETA เลื่อนจากแผน พร้อมร่างจดหมายแจ้ง' },
  { slug: 'do-queue', group: 'main', icon: 'file-check', title: 'คิวขอ D/O',
    desc: 'คิวคำขอ D/O จากจดหมาย พร้อมร่างตอบกลับ' },
  { slug: 'lcb-scan', group: 'main', icon: 'scan', title: 'เอกสารสแกนแหลมฉบัง',
    desc: 'เอกสารที่สแกนเข้ามาที่แหลมฉบัง อ่านเรือ เที่ยว B/L และ Cnee ค้นหาได้ด้วยเลข B/L' },
  { slug: 'portal-api', group: 'optional', icon: 'database', title: 'ข้อมูลจาก portal API',
    desc: 'สำหรับผู้ที่มีสิทธิ์ใช้ portal API ของหน่วยงาน ถ้ายังไม่มีสิทธิ์ใช้ชุดล่าสุดที่เก็บบนเครื่อง' },
];

// หน้าโมดูลเป็นไฟล์เดี่ยว pages/<slug>.html หรือแอปที่ build แล้ว pages/<slug>/index.html
const pageFile = (slug) => [`${slug}.html`, path.join(slug, 'index.html')]
  .map((f) => path.join(PAGES_DIR, f))
  .find((f) => fs.existsSync(f));
const isReady = (slug) => Boolean(pageFile(slug));

// ลิงก์ไปหน้าในพอร์ทัลใช้ได้เมื่อหน้านั้นมีอยู่แล้วเท่านั้น
const isAvailable = (pathname) => MODULES.some((m) => `/${m.slug}` === pathname && isReady(m.slug));

const refData = () => ({
  containers: readData('containers.json'),
  vessels: readData('vessels.json'),
  rates: readData('rates.json'),
  demurrage: readData('demurrage.json'),
});

// ตัวเลขบนการ์ด คำนวณจากจดหมายและไฟล์ใน data ทุกครั้ง ไม่ใส่ตัวเลขตายตัว
function buildStats(inbox) {
  const ref = refData();
  const portal = readData('portal-api.json');
  const items = inbox.items || [];
  const open = (i) => i.status !== 'ทำแล้ว';
  const today = buildEmailsToday(inbox, ref.containers, ref.demurrage);
  const bookings = buildBookings(inbox, ref, () => false);
  const etaChanges = buildEtaChanges(inbox, ref, () => false);
  const doOpen = items.filter((i) => i.kind === 'ขอ D/O' && open(i)).length;

  // หน้าแรกไม่รอ OCR: ถ้ายังอ่านไม่เสร็จ ให้แสดงว่ากำลังอ่าน ไม่ใส่ตัวเลขเดา
  const scanSnap = scanSource.peekScan();
  const lcb = scanSnap ? buildLcbScan(scanSnap, ref, blMaster.loadMaster()) : null;

  return {
    today,
    stats: {
      'emails-today': { value: today.total, unit: 'ฉบับ', label: `ใน ${inbox.window_days} วันล่าสุด`, attention: today.urgent_count },
      'inbox-tasks': { value: items.filter(open).length, unit: 'งาน', label: 'ยังไม่เสร็จ', attention: items.filter(open).length },
      'bookings': { value: bookings.total, unit: 'รายการ', label: 'บุ๊คกิ้งจากจดหมาย', attention: bookings.needs_update },
      'eta-changes': { value: etaChanges.voyage_count, unit: 'เที่ยว', label: 'มีแจ้งเลื่อน ETA', attention: etaChanges.needs_update },
      'do-queue': { value: doOpen, unit: 'คำขอ', label: 'รอดำเนินการ', attention: doOpen },
      'lcb-scan': lcb && !lcb.progress.running
        ? { value: lcb.total, unit: 'ใบ B/L', label: `สแกนแล้วใน ${lcb.window_days} วันล่าสุด`, attention: lcb.needs_check }
        : { value: null, unit: '', label: lcb ? `กำลังอ่านเอกสาร ${lcb.progress.done}/${lcb.progress.total} ฉบับ` : 'กำลังอ่านจากอีเมล', attention: 0 },
      'portal-api': { value: (portal.vessels || []).length, unit: 'ลำ', label: 'ในชุดที่เก็บบนเครื่อง', attention: 0 },
    },
  };
}

const app = express();
app.disable('x-powered-by');

if (true) { // ตรวจทุกคำขอ: เครื่องนี้โดยตรงผ่านเสมอ นอกนั้น (เครื่องอื่นในวง LAN หรือผ่านอุโมงค์) ต้องผ่านรหัสผ่านและเห็นเฉพาะหน้าเอกสารสแกนแหลมฉบัง
  app.use((req, res, next) => {
    const proxied = viaProxy(req);
    if (!LAN_MODE && !proxied) return next();
    const ip = clientIp(req);
    if (isLoopbackAddr(req.socket.remoteAddress) && !proxied) return next();
    if (!PUBLIC_MODE && ACCESS_CODE.length < 6) return res.status(403).type('text/plain; charset=utf-8').send('ยังไม่ได้ตั้งรหัสผ่าน PORTAL_ACCESS_CODE ปฏิเสธการเข้าจากภายนอก');
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    if (req.method !== 'GET') return res.status(405).end();
    if (PUBLIC_MODE) {
      res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
      if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
      if (req.path === '/') return res.redirect('/lcb-scan'); // หน้าแรกของพอร์ทัลไม่เปิดให้ภายนอก
      if (!remoteOk(req.path)) return res.status(404).type('text/plain; charset=utf-8').send('ไม่พบหน้านี้');
      return next();
    }

    const f = fails.get(ip);
    if (f && f.until > Date.now()) return res.status(429).type('text/plain; charset=utf-8').send('ใส่รหัสผิดหลายครั้ง รอ 1 นาทีแล้วลองใหม่');

    // เข้าด้วย QR: ลิงก์มี ?k=รหัส ตรวจแล้วจำไว้ในคุกกี้ (30 วัน) แล้วเด้งไปหน้าเดิมโดยไม่มีรหัสในที่อยู่
    const ck = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith('portal_k='));
    const cookieOk = Boolean(ck) && ck.length - 9 === SESSION_TOKEN.length && crypto.timingSafeEqual(Buffer.from(ck.slice(9)), Buffer.from(SESSION_TOKEN));
    if (!cookieOk && typeof req.query.k === 'string') {
      if (crypto.timingSafeEqual(sha(req.query.k), sha(ACCESS_CODE))) {
        fails.delete(ip);
        res.set('Set-Cookie', `portal_k=${SESSION_TOKEN}; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
        return res.redirect(req.path === '/' ? '/lcb-scan' : req.path);
      }
      const n = (f && f.until === 0 ? f.n : 0) + 1;
      fails.set(ip, n >= 5 ? { n: 0, until: Date.now() + 60000 } : { n, until: 0 });
      return res.status(401).type('text/plain; charset=utf-8').send('QR นี้ใช้ไม่ได้แล้ว ขอ QR ใหม่จากผู้ดูแล');
    }

    const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
    const given = m ? Buffer.from(m[1], 'base64').toString('utf8') : '';
    const pass = given.slice(given.indexOf(':') + 1); // ชื่อผู้ใช้ใส่อะไรก็ได้ ตรวจแค่รหัสผ่าน
    if (!cookieOk && (!m || !crypto.timingSafeEqual(sha(pass), sha(ACCESS_CODE)))) {
      if (m) {
        const n = (f && f.until === 0 ? f.n : 0) + 1; // ล็อกหมดเวลาแล้วเริ่มนับใหม่
        fails.set(ip, n >= 5 ? { n: 0, until: Date.now() + 60000 } : { n, until: 0 });
      }
      return res.status(401).set('WWW-Authenticate', 'Basic realm="Shipping Ops Portal", charset="UTF-8"').type('text/plain; charset=utf-8').send('ต้องใส่รหัสผ่านเข้าใช้งาน');
    }
    fails.delete(ip);

    if (req.path === '/') return res.redirect('/lcb-scan'); // หน้าแรกของพอร์ทัลไม่เปิดให้เครื่องอื่น
    if (!remoteOk(req.path)) return res.status(404).type('text/plain; charset=utf-8').send('ไม่พบหน้านี้');
    next();
  });
}
// หน้าประตูถาวร (GitHub Pages) ถามว่าเครื่องนี้ตอบอยู่ไหมก่อนพาไปหน้าจริง ไม่มีข้อมูลใด ๆ ในคำตอบ
app.get('/healthz', (req, res) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); res.type('text/plain').send('ok'); });
// ข้อมูลจากจดหมายจริงห้ามถูกแคชโดยเบราว์เซอร์หรือพร็อกซี
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// ห่อ handler: อ่านจดหมายจากแหล่งกลาง แล้วบอกที่มาของข้อมูลในผลลัพธ์
const route = (name, build) => app.get(`/api/${name}`, async (req, res) => {
  try {
    const inbox = await getInbox();
    const out = await build(inbox);
    if (out && typeof out === 'object' && !Array.isArray(out)) {
      out.source = inbox.source_text;
      out.inbox_source = inbox.source;
      out.notice = inbox.notice || undefined;
    }
    res.json(out);
  } catch (err) {
    console.error(`${name}:`, err.message); // ไม่ log เนื้อจดหมาย
    res.status(500).json({ error: 'อ่านข้อมูลไม่ได้' });
  }
});

route('emails-today', (inbox) => {
  const r = refData();
  return buildEmailsToday(inbox, r.containers, r.demurrage);
});
route('inbox-tasks', (inbox) => buildInboxTasks(inbox, refData(), isAvailable));
route('bookings', (inbox) => buildBookings(inbox, refData(), isAvailable));
route('eta-changes', (inbox) => buildEtaChanges(inbox, refData(), isAvailable));
route('do-queue', (inbox) => buildDoQueue(inbox, refData(), isAvailable));
route('home', (inbox) => {
  const meta = readData('meta.json');
  const { today, stats } = buildStats(inbox);
  return {
    title: meta.title,
    as_of: inbox.as_of,
    as_of_label: today.as_of_label,
    note: inbox.source === 'outlook'
      ? 'จดหมายจริงจาก classic Outlook บนเครื่องนี้ · ข้อมูลอ้างอิงในโฟลเดอร์ data เป็นชุด DEMO'
      : meta.note,
    modules: MODULES.map((m) => ({
      slug: m.slug, group: m.group, icon: m.icon, title: m.title, desc: m.desc,
      href: `/${m.slug}`, ready: isReady(m.slug), stat: stats[m.slug],
    })),
  };
});

// เวลาตรวจอีเมลล่าสุด (เวลาของเครื่องนี้) เช่น "10:42 น." หรือ "17 ธ.ค. 10:42 น." ถ้าไม่ใช่วันนี้
function checkedLabel(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return undefined;
  const p2 = (n) => String(n).padStart(2, '0');
  const t = `${p2(d.getHours())}:${p2(d.getMinutes())} น.`;
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return t;
  return `${d.getDate()} ${['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][d.getMonth()]} ${t}`;
}

// เอกสารสแกนแหลมฉบัง: ค้นหาด้วยเลข B/L ทำที่หน้าเว็บ (ข้อมูลทั้ง 7 วันมีไม่กี่แถว)
app.get('/api/lcb-scan', async (req, res) => {
  try {
    // ค่าเริ่มต้น 7 วัน ผู้ใช้กดค้นหาย้อนหลังเองได้ (?days=) จำกัด 7-60 วัน (OCR ย้อนหลังนานใช้เวลามาก)
    const days = Math.min(60, Math.max(7, parseInt(req.query.days, 10) || 7));
    const scan = await scanSource.getScan(days);
    const out = buildLcbScan(scan, refData(), blMaster.loadMaster());
    out.source = scan.source_text;
    out.inbox_source = scan.source;
    out.notice = scan.notice || undefined;
    out.warn = scan.warn || undefined;
    out.checked_label = checkedLabel(scan.checked_at);
    // บอกหน้าเว็บว่าแผ่นไหนมีภาพให้ดู (ภาพทั้งหน้าเฉพาะคำขอจากเครื่องนี้โดยตรง)
    const local = isLoopbackAddr(req.socket.remoteAddress) && !viaProxy(req);
    out.items.forEach((it) => { it.check_pages = (it.check_pages || []).map((p) => ({ ...p, crop: pageImages.has(p.id, 'crop'), full: local && pageImages.has(p.id, 'full') })).filter((p) => p.crop); });
    res.json(out);
  } catch (err) {
    console.error('lcb-scan:', err.message); // ไม่ log เนื้อเอกสาร
    res.status(500).json({ error: 'อ่านข้อมูลไม่ได้' });
  }
});

// ภาพหน้าที่ไม่แน่ใจ (เก็บในหน่วยความจำ): crop = ช่อง B/L NO. ทุกคนเห็นได้ · full = ทั้งหน้า เฉพาะเครื่องนี้
app.get('/api/lcb-scan/page/:id/:kind', (req, res) => {
  const m = PAGE_IMG.exec(req.path);
  const local = isLoopbackAddr(req.socket.remoteAddress) && !viaProxy(req);
  const buf = m && (m[2] === 'crop' || local) ? pageImages.get(m[1], m[2]) : null;
  if (!buf) return res.status(404).type('text/plain; charset=utf-8').send('ไม่พบภาพ');
  res.set({ 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' }); // หน้าเว็บวาดแถวใหม่ทุกไม่กี่วินาที ให้เบราว์เซอร์จำภาพไว้ ไม่โหลดซ้ำ
  res.type('image/jpeg').send(buf);
});

// portal API ไม่เกี่ยวกับจดหมาย
app.get('/api/portal-api', async (req, res) => {
  try {
    // ตู้ที่พบในจดหมายใช้เลือกแถวตู้ที่แสดง; ปุ่มรีเฟรชส่ง ?refresh=1 เพื่อดึงใหม่
    // ไม่รอ Outlook: ใช้จดหมายที่อ่านไว้แล้วถ้ามี (หน้านี้ไม่ต้องรอจดหมาย)
    const inbox = peekInbox();
    res.json(await buildPortalApi({ env: process.env, readData, inbox, force: req.query.refresh === '1' }));
  } catch (err) {
    console.error('portal-api:', err.message);
    res.status(500).json({ error: 'อ่านไฟล์ในโฟลเดอร์ data ไม่ได้' });
  }
});

app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

// หน้าโมดูลที่มีไฟล์แล้ว
app.get('/:slug', (req, res, next) => {
  const m = MODULES.find((x) => x.slug === req.params.slug);
  if (m && isReady(m.slug)) return res.sendFile(pageFile(m.slug));
  next();
});

app.use((req, res) => res.status(404).type('text/plain; charset=utf-8').send('ไม่พบหน้านี้'));

app.listen(PORT, HOST, () => {
  console.log(`Shipping Ops Portal → http://${HOST}:${PORT}`);
  if (LAN_MODE) {
    console.log('เปิดให้เครื่องอื่นเข้าได้เฉพาะหน้า เอกสารสแกนแหลมฉบัง (ต้องใส่รหัสผ่าน):');
    Object.values(os.networkInterfaces()).flat()
      .filter((a) => a.family === 'IPv4' && !a.internal)
      .forEach((a) => console.log(`  http://${a.address}:${PORT}/lcb-scan`));
  }
  // PORTAL_TUNNEL=1: เปิดหน้า เอกสารสแกนแหลมฉบัง ให้เข้าได้จากอินเทอร์เน็ต (มือถือไม่ต้องต่อ Wi-Fi บริษัท) ผ่าน Cloudflare Tunnel ต้องตั้งรหัสผ่านก่อน
  // ลิงก์สาธารณะเปลี่ยนทุกครั้งที่เปิดอุโมงค์ จึงสร้าง QR ใหม่ให้ทุกครั้ง (ไฟล์ที่ Desktop ถูกเขียนทับ)
  // PORTAL_FIXED_URL: ที่อยู่สาธารณะแบบชื่อคงที่ (เช่น https://เครื่อง.xxxx.ts.net จาก Tailscale Funnel) ไม่ต้องใช้ Cloudflare quick tunnel ที่เปลี่ยนลิงก์ทุกครั้ง
  // หน้าประตูถาวรเดิม (GitHub Pages) จะถูกชี้มาที่ที่อยู่นี้ให้ จึงใช้ QR/ลิงก์ถาวรเดิมต่อได้
  require('./lib/keepawake').start(); // กันเครื่องหลับ (เครื่องหลับ = เปิดหน้าจากข้างนอกไม่ได้) ใช้ทั้งโหมดอุโมงค์และลิงก์ชื่อคงที่
  const FIXED_URL = String(process.env.PORTAL_FIXED_URL || '').trim().replace(/\/+$/, '');
  if (FIXED_URL) {
    console.log(`Fixed URL: เปิดจากอินเทอร์เน็ตที่ ${FIXED_URL}/lcb-scan (ไม่เปิด Cloudflare quick tunnel)`);
    fs.mkdirSync(path.join(__dirname, 'local-data'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'local-data', 'tunnel-url.txt'), `${FIXED_URL}/lcb-scan\n`);
    if (gateway.enabled()) gateway.publish(`${FIXED_URL}/lcb-scan`).then(() => console.log('Gateway: ชี้หน้าประตูถาวรมาที่ลิงก์ชื่อคงที่แล้ว')).catch((e) => console.error(`Gateway: อัปเดตลิงก์ไม่สำเร็จ (${e.message})`));
  } else if (process.env.PORTAL_TUNNEL === '1') {
    if (!PUBLIC_MODE && ACCESS_CODE.length < 6) console.error('Tunnel: ไม่เปิดอุโมงค์ ต้องตั้ง PORTAL_ACCESS_CODE ยาวอย่างน้อย 6 ตัวอักษรก่อน');
    else {
      // เฝ้าลิงก์ตลอดเวลา: ถ้าอุโมงค์ตาย (เช่นเครื่องหลับแล้วตื่น) เปิดใหม่เอง ไม่ต้องรอคนมาเห็นว่าหน้าเปิดไม่ได้
      if (gateway.enabled()) tunnel.watch((u) => gateway.edgeReady(new URL(u).hostname, 2000));
      tunnel.start({
        port: PORT,
        onUrl: async (base) => {
          if (gateway.enabled()) { // มีหน้าประตูถาวร: อัปเดตลิงก์ปัจจุบันขึ้นรีโป ไม่ต้องสร้าง QR ใหม่ (QR ถาวรสร้างไว้ตอนเริ่มโปรแกรมแล้ว)
            const t0 = Date.now();
            if (!(await gateway.edgeReady(new URL(base).hostname))) { // ลิงก์ที่ได้ยังใช้ไม่ได้จริง: ไม่ประกาศ เปิดอุโมงค์ใหม่
              console.error('Gateway: ลิงก์อุโมงค์ยังใช้ไม่ได้ใน 20 นาที เปิดอุโมงค์ใหม่');
              tunnel.restart();
              return;
            }
            await gateway.publish(`${base}/lcb-scan`).then(() => console.log(`Gateway: อัปเดตลิงก์ล่าสุดขึ้น ${gateway.permanentUrl()} แล้ว (${Math.round((Date.now() - t0) / 1000)} วินาที)`)).catch((e) => console.error(`Gateway: อัปเดตลิงก์ไม่สำเร็จ (${e.message})`));
            fs.mkdirSync(path.join(__dirname, 'local-data'), { recursive: true });
            fs.writeFileSync(path.join(__dirname, 'local-data', 'tunnel-url.txt'), `${base}/lcb-scan\n`);
            return;
          }
          await writeQrFiles({
            url: PUBLIC_MODE ? `${base}/lcb-scan` : `${base}/lcb-scan?k=${encodeURIComponent(ACCESS_CODE)}`,
            baseName: 'lcb-scan-qr-public',
            copyName: 'QR เอกสารสแกนแหลมฉบัง (ใช้ได้ทุกที่)',
            notes: ['ใช้ได้ทั้ง Wi-Fi และเน็ตมือถือ', 'ถ้าเครื่องที่รันโปรแกรมรีสตาร์ท ต้องใช้ QR ใหม่'],
          });
          fs.mkdirSync(path.join(__dirname, 'local-data'), { recursive: true });
          fs.writeFileSync(path.join(__dirname, 'local-data', 'tunnel-url.txt'), `${base}/lcb-scan\n`); // ลิงก์สาธารณะ (ไม่มีรหัส) เก็บไว้ดูบนเครื่องนี้
          // ทางลัดที่ Desktop ชี้ลิงก์ล่าสุดเสมอ (ลิงก์เปลี่ยนทุกครั้งที่เปิดอุโมงค์ จึงเขียนทับทุกรอบ) ไม่มีรหัสในลิงก์เมื่อเปิดโหมดสาธารณะ
          const dir = process.env.QR_COPY_DIR;
          if (dir && fs.existsSync(dir)) fs.writeFileSync(path.join(dir, 'เอกสารสแกนแหลมฉบัง (ลิงก์ล่าสุด).url'), `[InternetShortcut]\r\nURL=${PUBLIC_MODE ? `${base}/lcb-scan` : `${base}/lcb-scan?k=${encodeURIComponent(ACCESS_CODE)}`}\r\n`);
          console.log(`Tunnel: เปิดจากอินเทอร์เน็ตได้ที่ ${base}/lcb-scan (ต้องใส่รหัส) และสร้าง QR ใหม่แล้ว`);
        },
      });
    }
  }
  // QR และทางลัดถาวร: ชี้ที่อยู่ถาวรของหน้าประตู ไม่เปลี่ยนแม้โปรแกรมรีสตาร์ท (สร้างทุกครั้งที่เริ่ม เผื่อไฟล์ถูกลบ)
  if (gateway.enabled()) {
    writeQrFiles({
      url: gateway.permanentUrl(), baseName: 'lcb-scan-qr-permanent', copyName: 'QR เอกสารสแกนแหลมฉบัง (ถาวร)',
      notes: ['ใช้ได้ทั้ง Wi-Fi และเน็ตมือถือ · ที่อยู่นี้ไม่เปลี่ยน', 'ถ้าเครื่องหลักปิดอยู่ จะเปิดไม่ได้จนกว่าจะเปิดเครื่อง'],
    }).catch((e) => console.error(`QR ถาวร: ${e.message}`));
    const dir = process.env.QR_COPY_DIR;
    if (dir && fs.existsSync(dir)) fs.writeFileSync(path.join(dir, 'เอกสารสแกนแหลมฉบัง (ลิงก์ถาวร).url'), `[InternetShortcut]\r\nURL=${gateway.permanentUrl()}\r\n`);
  }
  warmUp(); // เริ่มอ่าน Inbox ตั้งแต่เปิดเซิร์ฟเวอร์ ให้หน้าแรกไม่ต้องรอนาน
  scanSource.warmUp();
  // ดึงเลข B/L ขาเข้า LAEM CHABANG จาก portal API (ถ้าตั้ง SVMS_KIT_DIR ไว้) ไว้เทียบกับเลขที่อ่านจากสแกน อัปเดตพร้อมรอบตรวจจดหมาย
  if (process.env.SVMS_KIT_DIR) {
    const syncMaster = () => blMaster.sync().then((r) => console.log(`B/L portal: ${r}`));
    syncMaster();
    setInterval(syncMaster, Number(process.env.SCAN_REFRESH_MINUTES || 15) * 60 * 1000).unref(); // เลข B/L จาก portal ไม่ต้องถี่ ใช้ 15 นาที
  }
  // อัปเดตจดหมายสแกนจาก FAXIMILE (Inbox และ DO LCH) ทุก SCAN_REFRESH_MINUTES นาที (ค่าเริ่มต้น 5) ตราบที่เซิร์ฟเวอร์เปิดอยู่
  const everyMin = Number(process.env.SCAN_REFRESH_MINUTES || 5); // ตรวจรายชื่ออีเมลเร็ว (ไม่กี่วินาที) อ่าน OCR เฉพาะฉบับใหม่
  if (scanSource.schedule(everyMin * 60 * 1000)) console.log(`Scan: ตรวจจดหมาย FAXIMILE ใหม่ทุก ${everyMin} นาที`);
});
