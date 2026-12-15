@echo off
rem เริ่มเซิร์ฟเวอร์ Shipping Ops Portal เบื้องหลังตอนเปิดเครื่อง (ไม่เปิดเบราว์เซอร์) หน้าต่างย่อไว้ที่แถบงาน ปิดหน้าต่างเพื่อหยุด
rem เลิกเปิดอัตโนมัติ: ลบทางลัด "Shipping Ops Portal" ออกจากโฟลเดอร์ Startup (กด Win+R พิมพ์ shell:startup)
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0local-settings.cmd" call "%~dp0local-settings.cmd"
rem รอให้ Windows และเครือข่ายพร้อมก่อน แล้วค่อยเริ่ม (Outlook จะถูกเปิดอัตโนมัติเมื่อมีการอ่านเมล)
timeout /t 45 /nobreak >nul
rem สร้าง QR ใหม่ตาม IP ปัจจุบัน (ถ้าตั้งโหมดเครื่องอื่นเข้าได้ใน local-settings.cmd)
if defined PORTAL_ACCESS_CODE node scripts\make-qr.js >nul 2>&1
node server.js
