// สร้าง QR โค้ดสำหรับเปิดหน้า เอกสารแสกนแหลมฉบัง จาก IP ของเครื่องนี้ในวงเครือข่ายตอนนี้ (IP เปลี่ยนได้ จึงสร้างใหม่ทุกครั้งที่เปิด)
// สร้างบนเครื่องนี้ ไม่ส่งลิงก์ไปเว็บภายนอก ถ้าตั้ง PORTAL_ACCESS_CODE ไว้ QR จะมีรหัสเข้าใช้งานอยู่ในลิงก์ (?k=) ให้คนสแกนเปิดได้ทันทีโดยไม่ต้องพิมพ์
// จึงต้องแจกจ่าย QR เฉพาะคนในบริษัท ห้ามอัปโหลดขึ้นอินเทอร์เน็ต (โฟลเดอร์ qr อยู่ใน .gitignore)
// QR_COPY_DIR = โฟลเดอร์ที่จะคัดลอกไฟล์ภาพ QR ไปไว้ด้วย (เช่น Desktop)
const os = require('os');
const { writeQrFiles } = require('../lib/qrfiles');

const PORT = Number(process.env.PORT) || 3000;
const CODE = process.env.PORTAL_PUBLIC === '1' ? '' : (process.env.PORTAL_ACCESS_CODE || ''); // โหมดสาธารณะไม่ต้องใช้รหัส
const ip = Object.values(os.networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal)
  .map((a) => a.address)
  .sort((a, b) => Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)) - Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)))[0];
if (!ip) { console.error('ไม่พบที่อยู่เครือข่ายของเครื่องนี้ ตรวจว่าเชื่อมต่อ Wi-Fi หรือสายแลนแล้ว'); process.exit(1); }

const base = `http://${ip}:${PORT}/lcb-scan`;
const url = CODE ? `${base}?k=${encodeURIComponent(CODE)}` : base;
writeQrFiles({
  url,
  baseName: 'lcb-scan-qr-lan',
  copyName: 'QR เอกสารแสกนแหลมฉบัง',
  copyDir: process.env.PORTAL_TUNNEL === '1' ? '' : undefined, // เปิดอุโมงค์สาธารณะอยู่: ที่ Desktop ใช้ QR สาธารณะอันเดียว กันสับสน
  notes: ['ใช้ได้เมื่อเชื่อมต่อ Wi-Fi ของบริษัท · สำหรับพนักงานเท่านั้น'],
}).then(() => console.log(base)); // ไม่พิมพ์รหัสออกหน้าจอ
