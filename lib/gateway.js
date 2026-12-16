// หน้าประตูถาวรบน GitHub Pages (รีโปแยก โคลนไว้ที่ GATEWAY_REPO_DIR): ที่อยู่ถาวร GATEWAY_URL เด้งไปลิงก์อุโมงค์ปัจจุบัน
// ทุกครั้งที่อุโมงค์ได้ลิงก์ใหม่ โปรแกรมเขียน current.json แล้ว commit/push ขึ้นรีโปนั้นเอง (มีแค่ลิงก์สาธารณะกับเวลา ไม่มีข้อมูลเอกสารหรือรหัส)
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { Resolver } = require('dns').promises;

const DIR = () => process.env.GATEWAY_REPO_DIR || '';
const permanentUrl = () => process.env.GATEWAY_URL || '';
const enabled = () => Boolean(DIR() && permanentUrl() && fs.existsSync(path.join(DIR(), '.git')));

const git = (args) => new Promise((resolve, reject) => {
  execFile('git', args, { cwd: DIR(), windowsHide: true, timeout: 90000 }, (err, out, errOut) => {
    if (err) reject(new Error(String(errOut || err.message).trim().split(/\r?\n/).pop())); else resolve(String(out));
  });
});

// ลิงก์อุโมงค์ที่ cloudflared ประกาศ บางครั้งยังใช้งานไม่ได้จริง (Cloudflare ตอบ error 1016) และถามชื่อลิงก์ผ่าน DNS ซ้ำ ๆ ทำให้ DNS จำว่า "ไม่มีชื่อนี้" ไว้นาน
// จึงตรวจแบบไม่พึ่ง DNS ของชื่อนั้น: ต่อเข้าเครือข่าย Cloudflare ด้วย IP ของ trycloudflare.com แล้วขอ /healthz ด้วยชื่อลิงก์ ถ้าตอบ 200 แปลว่าอุโมงค์ใช้ได้จริง
// Cloudflare บางช่วงใช้เวลาเกิน 10 นาทีกว่าลิงก์ใหม่จะใช้ได้ และเปิดอุโมงค์ใหม่ทุกครั้งจะเริ่มนับรอใหม่ จึงรอได้นาน (20 นาที) ก่อนยอมแพ้
async function edgeReady(host, timeoutMs = 20 * 60 * 1000) {
  const r = new Resolver();
  r.setServers(['8.8.8.8', '1.1.1.1']);
  let ip;
  try { [ip] = await r.resolve4('trycloudflare.com'); } catch { return false; }
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const q = https.get({ host: ip, servername: host, path: '/healthz', headers: { Host: host }, timeout: 8000 }, (rs) => { rs.resume(); resolve(rs.statusCode === 200); });
      q.on('error', () => resolve(false));
      q.on('timeout', () => { q.destroy(); resolve(false); });
    });
    if (ok) return true;
    await new Promise((s) => setTimeout(s, 10000));
  }
  return false;
}

let chain = Promise.resolve(); // เรียงทีละครั้ง กัน git ชนกัน
function publish(tunnelUrl) {
  chain = chain.then(async () => {
    fs.writeFileSync(path.join(DIR(), 'current.json'), `${JSON.stringify({ url: tunnelUrl, updated: new Date().toISOString() })}\n`);
    await git(['add', 'current.json']);
    await git(['commit', '-q', '-m', 'Update current link']);
    try { await git(['push', '-q']); } catch { await git(['pull', '--rebase', '-q']); await git(['push', '-q']); }
  });
  chain = chain.catch(() => {}); // ล้มเหลวรอบหนึ่งไม่ให้รอบถัดไปค้าง
  return chain;
}

module.exports = { enabled, publish, permanentUrl, edgeReady };
