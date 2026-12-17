// เปิดหน้า เอกสารสแกนแหลมฉบัง ให้เข้าได้จากอินเทอร์เน็ตผ่าน Cloudflare Tunnel (cloudflared แบบไม่ต้องมีบัญชี)
// ได้ลิงก์ https://xxxx.trycloudflare.com ที่เปลี่ยนใหม่ทุกครั้งที่เปิดอุโมงค์ จึงสร้าง QR ใหม่ทุกครั้ง
// ความปลอดภัยอยู่ที่ server.js: คำขอที่ผ่านอุโมงค์เห็นเฉพาะหน้า เอกสารสแกนแหลมฉบัง (อ่านอย่างเดียว) และต้องใส่รหัส PORTAL_ACCESS_CODE เว้นแต่ตั้ง PORTAL_PUBLIC=1
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const EXE = process.env.CLOUDFLARED_EXE || path.join(__dirname, '..', 'tools', 'cloudflared', 'cloudflared.exe');
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

let child = null;
let stopping = false;
let current = null;

// ปิด cloudflared ค้างจากรอบก่อน (เช่นเซิร์ฟเวอร์ถูกปิดแรง ๆ) เฉพาะตัวที่เป็นไฟล์ของโปรเจกต์นี้
function killStale() {
  const cmd = `Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${EXE.replace(/'/g, "''")}' } | Stop-Process -Force`;
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true }, () => resolve()));
}

async function start({ port, onUrl, log = console.log }) {
  if (!fs.existsSync(EXE)) { log('Tunnel: ไม่พบ cloudflared.exe (tools/cloudflared) ข้ามการเปิดอุโมงค์'); return false; }
  await killStale();
  const launch = () => {
    if (stopping) return;
    current = null;
    // http2: ใช้พอร์ต 443 ผ่านได้ในเครือข่ายบริษัทมากกว่า QUIC (UDP)
    child = spawn(EXE, ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate', '--protocol', 'http2'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (buf) => {
      const m = URL_RE.exec(String(buf));
      if (m && m[0] !== current) { current = m[0]; Promise.resolve(onUrl(current)).catch((e) => log(`Tunnel: สร้าง QR ไม่สำเร็จ (${e.message})`)); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    // ขอลิงก์จาก Cloudflare ค้างเกิน 60 วินาที (เครือข่ายบริษัทอาจช้าหรือสะดุด) ปิดแล้วลองใหม่
    const me = child;
    const watchdog = setTimeout(() => { if (!current && me === child) { log('Tunnel: ขอลิงก์ไม่สำเร็จใน 60 วินาที ลองใหม่'); try { me.kill(); } catch { /* ปิดไปแล้ว */ } } }, 60000);
    watchdog.unref();
    child.on('exit', (code) => {
      clearTimeout(watchdog);
      current = null;
      if (stopping) return;
      log(`Tunnel: อุโมงค์หยุด (รหัส ${code}) เปิดใหม่ใน 15 วินาที`);
      setTimeout(launch, 15000).unref();
    });
  };
  launch();
  return true;
}

function stop() {
  stopping = true;
  if (child) { try { child.kill(); } catch { /* ปิดไปแล้ว */ } }
}
process.on('exit', stop);

// ปิดอุโมงค์ตอนนี้เพื่อให้เปิดใหม่ (ได้ลิงก์ใหม่) ใช้เมื่อลิงก์ที่ได้ใช้งานไม่ได้
function restart() { if (child) { try { child.kill(); } catch { /* ปิดไปแล้ว */ } } }

// เฝ้าสุขภาพอุโมงค์: cloudflared ค้างอยู่ได้แม้เครื่องเพิ่งตื่นจากโหมดหลับหรือเน็ตหลุด (โปรเซสไม่ตาย จึงไม่ถูกเปิดใหม่เอง แต่ลิงก์ใช้ไม่ได้แล้ว)
// ทุก intervalMs ถาม check(ลิงก์ปัจจุบัน) ถ้าไม่ผ่านติดกัน failLimit ครั้ง (หรือผ่านช่วงที่เครื่องหลับไป) ปิดแล้วเปิดใหม่ → ได้ลิงก์ใหม่และประกาศขึ้นหน้าประตูอัตโนมัติ
let watcher = null;
function watch(check, { intervalMs = 45000, failLimit = 2, log = console.log } = {}) {
  if (watcher) clearInterval(watcher);
  let fails = 0, last = Date.now(), busy = false;
  watcher = setInterval(async () => {
    const slept = Date.now() - last > intervalMs * 2.5; // เวลากระโดด = เครื่องเพิ่งตื่นจากโหมดหลับ
    last = Date.now();
    if (busy || !current) return; // ยังรอลิงก์ใหม่ หรือกำลังตรวจอยู่
    busy = true;
    try {
      const url = current;
      const ok = await check(url).catch(() => false);
      if (url !== current) return; // ระหว่างตรวจ อุโมงค์ถูกเปิดใหม่แล้ว
      fails = ok ? 0 : fails + 1;
      if (!ok && (fails >= failLimit || slept)) {
        fails = 0;
        log(`Tunnel: ลิงก์ ${url} ใช้ไม่ได้${slept ? ' (เครื่องเพิ่งตื่นจากโหมดหลับ)' : ''} เปิดอุโมงค์ใหม่`);
        restart();
      }
    } finally { busy = false; }
  }, intervalMs);
  watcher.unref();
}

module.exports = { start, stop, restart, watch, publicUrl: () => current };
