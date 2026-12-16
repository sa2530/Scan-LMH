// สร้างไฟล์ QR (PNG / SVG / หน้าสำหรับพิมพ์) บนเครื่องนี้ ไม่ส่งลิงก์ไปเว็บภายนอก
// QR อาจมีรหัสเข้าใช้งานอยู่ในลิงก์ (?k=) จึงเก็บไว้ในโฟลเดอร์ qr (อยู่ใน .gitignore) และคัดลอกไป QR_COPY_DIR (เช่น Desktop) เท่านั้น
const fs = require('fs');
const path = require('path');
const QR = require('qrcode');

const OPTS = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#0F2A8D', light: '#FFFFFF' } };

const page = (svg, notes) => `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>QR เอกสารสแกนแหลมฉบัง</title>
<style>body{font-family:"Noto Sans Thai","Segoe UI",sans-serif;color:#0F2A8D;text-align:center;margin:0;padding:40px}
.card{max-width:520px;margin:auto;border:3px solid #0054A6;border-radius:18px;padding:28px}
.line{letter-spacing:.3em;color:#C9A227;font-weight:700;font-size:14px}h1{margin:.2em 0 .1em;font-size:30px}
svg{width:100%;height:auto;margin:14px 0}p{margin:.3em 0;font-size:17px}.s{font-size:13px;color:#555}</style></head><body><div class="card">
<div class="line">HEUNG A LINE (BKK)</div><h1>เอกสารสแกนแหลมฉบัง</h1>${svg}
<p>สแกนด้วยกล้องมือถือ เพื่อเช็คเลข B/L ที่ส่งไปแหลมฉบัง</p>
${notes.map((n) => `<p class="s">${n}</p>`).join('')}</div></body></html>`;

// baseName: ชื่อไฟล์ในโฟลเดอร์ qr, copyName: ชื่อไฟล์ที่คัดลอกไป QR_COPY_DIR (ไม่ใส่นามสกุล)
async function writeQrFiles({ url, baseName, copyName, notes, copyDir = process.env.QR_COPY_DIR }) {
  const dir = path.join(__dirname, '..', 'qr');
  fs.mkdirSync(dir, { recursive: true });
  const png = path.join(dir, `${baseName}.png`);
  const html = path.join(dir, `${baseName}-print.html`);
  await QR.toFile(png, url, { ...OPTS, width: 1000 });
  const svg = await QR.toString(url, { ...OPTS, type: 'svg' });
  fs.writeFileSync(path.join(dir, `${baseName}.svg`), svg);
  fs.writeFileSync(html, page(svg, notes));
  if (copyDir && copyName && fs.existsSync(copyDir)) {
    fs.copyFileSync(png, path.join(copyDir, `${copyName}.png`));
    fs.copyFileSync(html, path.join(copyDir, `${copyName} (พิมพ์).html`));
  }
}

module.exports = { writeQrFiles };
