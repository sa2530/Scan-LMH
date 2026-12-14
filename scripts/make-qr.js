// สร้าง QR โค้ดสำหรับเปิดหน้า เอกสารแสกนแหลมฉบัง จาก IP ของเครื่องนี้ในวงเครือข่ายตอนนี้ (IP เปลี่ยนได้ จึงสร้างใหม่ทุกครั้งที่เปิด)
// สร้างบนเครื่องนี้ ไม่ส่งลิงก์ไปเว็บภายนอก QR มีแค่ที่อยู่เว็บ ไม่มีรหัสผ่าน
const os = require('os');
const path = require('path');
const fs = require('fs');
const QR = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const ip = Object.values(os.networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal)
  .map((a) => a.address)
  .sort((a, b) => Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)) - Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)))[0];
if (!ip) { console.error('ไม่พบที่อยู่เครือข่ายของเครื่องนี้ ตรวจว่าเชื่อมต่อ Wi-Fi หรือสายแลนแล้ว'); process.exit(1); }

const url = `http://${ip}:${PORT}/lcb-scan`;
const dir = path.join(__dirname, '..', 'qr');
fs.mkdirSync(dir, { recursive: true });
const opts = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#0F2A8D', light: '#FFFFFF' } };
Promise.all([
  QR.toFile(path.join(dir, 'lcb-scan-qr-lan.png'), url, { ...opts, width: 600 }),
  QR.toFile(path.join(dir, 'lcb-scan-qr-lan.svg'), url, { ...opts, type: 'svg' }),
]).then(() => console.log(url));
