// สร้าง QR โค้ดสำหรับเปิดหน้า เอกสารแสกนแหลมฉบัง จาก IP ของเครื่องนี้ในวงเครือข่ายตอนนี้ (IP เปลี่ยนได้ จึงสร้างใหม่ทุกครั้งที่เปิด)
// สร้างบนเครื่องนี้ ไม่ส่งลิงก์ไปเว็บภายนอก ถ้าตั้ง PORTAL_ACCESS_CODE ไว้ QR จะมีรหัสเข้าใช้งานอยู่ในลิงก์ (?k=) ให้คนสแกนเปิดได้ทันทีโดยไม่ต้องพิมพ์
// จึงต้องแจกจ่าย QR เฉพาะคนในบริษัท ห้ามอัปโหลดขึ้นอินเทอร์เน็ต (โฟลเดอร์ qr อยู่ใน .gitignore)
// QR_COPY_DIR = โฟลเดอร์ที่จะคัดลอกไฟล์ภาพ QR ไปไว้ด้วย (เช่น Desktop)
const os = require('os');
const path = require('path');
const fs = require('fs');
const QR = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const CODE = process.env.PORTAL_ACCESS_CODE || '';
const ip = Object.values(os.networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal)
  .map((a) => a.address)
  .sort((a, b) => Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)) - Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)))[0];
if (!ip) { console.error('ไม่พบที่อยู่เครือข่ายของเครื่องนี้ ตรวจว่าเชื่อมต่อ Wi-Fi หรือสายแลนแล้ว'); process.exit(1); }

const base = `http://${ip}:${PORT}/lcb-scan`;
const url = CODE ? `${base}?k=${encodeURIComponent(CODE)}` : base;
const dir = path.join(__dirname, '..', 'qr');
fs.mkdirSync(dir, { recursive: true });
const opts = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#0F2A8D', light: '#FFFFFF' } };

const page = (svg) => `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>QR เอกสารแสกนแหลมฉบัง</title>
<style>body{font-family:"Noto Sans Thai","Segoe UI",sans-serif;color:#0F2A8D;text-align:center;margin:0;padding:40px}
.card{max-width:520px;margin:auto;border:3px solid #0054A6;border-radius:18px;padding:28px}
.line{letter-spacing:.3em;color:#C9A227;font-weight:700;font-size:14px}h1{margin:.2em 0 .1em;font-size:30px}
svg{width:100%;height:auto;margin:14px 0}p{margin:.3em 0;font-size:17px}.s{font-size:13px;color:#555}</style></head><body><div class="card">
<div class="line">HEUNG A LINE (BKK)</div><h1>เอกสารแสกนแหลมฉบัง</h1>${svg}
<p>สแกนด้วยกล้องมือถือ เพื่อเช็คเลข B/L ที่ส่งไปแหลมฉบัง</p>
<p class="s">ใช้ได้เมื่อเชื่อมต่อ Wi-Fi ของบริษัท · สำหรับพนักงานเท่านั้น</p></div></body></html>`;

Promise.all([
  QR.toFile(path.join(dir, 'lcb-scan-qr-lan.png'), url, { ...opts, width: 1000 }),
  QR.toString(url, { ...opts, type: 'svg' }).then((svg) => {
    fs.writeFileSync(path.join(dir, 'lcb-scan-qr-lan.svg'), svg);
    fs.writeFileSync(path.join(dir, 'lcb-scan-qr-print.html'), page(svg));
  }),
]).then(() => {
  const copy = process.env.QR_COPY_DIR;
  if (copy && fs.existsSync(copy)) {
    fs.copyFileSync(path.join(dir, 'lcb-scan-qr-lan.png'), path.join(copy, 'QR เอกสารแสกนแหลมฉบัง.png'));
    fs.copyFileSync(path.join(dir, 'lcb-scan-qr-print.html'), path.join(copy, 'QR เอกสารแสกนแหลมฉบัง (พิมพ์).html'));
  }
  console.log(base); // ไม่พิมพ์รหัสออกหน้าจอ
});
