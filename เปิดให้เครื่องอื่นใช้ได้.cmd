@echo off
rem เปิดหน้า "เอกสารสแกนแหลมฉบัง" ให้เครื่องอื่นในเครือข่ายเดียวกันเปิดได้ (ต้องใส่รหัสผ่าน เห็นเฉพาะหน้านี้)
rem รหัสผ่านพิมพ์ตอนเปิด ไม่ถูกบันทึกลงไฟล์ ใช้ตัวอักษรหรือตัวเลขล้วน ยาวอย่างน้อย 6 ตัว (หลีกเลี่ยง & ^ %% " ซึ่ง cmd ตีความผิด)
chcp 65001 >nul
cd /d "%~dp0"
rem ค่าเฉพาะเครื่อง (ตำแหน่งจดหมายใน Outlook) อยู่ใน local-settings.cmd ซึ่งไม่ถูกอัปโหลดขึ้น GitHub
if exist "%~dp0local-settings.cmd" call "%~dp0local-settings.cmd"
set "CODE="
set /p "CODE=ตั้งรหัสผ่านสำหรับคนที่จะเข้าดู (อย่างน้อย 6 ตัว): "
if "%CODE%"=="" (echo ยังไม่ได้ตั้งรหัสผ่าน ยกเลิก & pause & exit /b 1)
set "HOST=0.0.0.0"
set "PORTAL_ACCESS_CODE=%CODE%"
set "CODE="
echo.
echo สร้าง QR สำหรับที่อยู่ของเครื่องนี้ ...
node scripts\make-qr.js
if errorlevel 1 (pause & exit /b 1)
start "" "qr\lcb-scan-qr-lan.png"
start "Shipping Ops Portal - เปิดให้เครื่องอื่น (ปิดหน้าต่างนี้เพื่อหยุด)" cmd /k node server.js
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:3000/lcb-scan"
echo.
echo ถ้า Windows ถามเรื่อง Firewall ให้อนุญาตเฉพาะเครือข่ายส่วนตัว (Private) เท่านั้น
echo ผู้ใช้อื่นสแกน QR แล้วใส่รหัสผ่านที่ตั้งไว้ (ชื่อผู้ใช้ใส่อะไรก็ได้)
pause
