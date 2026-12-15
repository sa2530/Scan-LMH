@echo off
rem เปิดหน้า "เอกสารแสกนแหลมฉบัง" ของ Shipping Ops Portal (อ่าน classic Outlook จริง อ่านอย่างเดียว ข้อมูลอยู่บนเครื่องนี้)
rem ปิดหน้าต่างสีดำที่เด้งขึ้นมาเมื่อเลิกใช้งาน เซิร์ฟเวอร์จะหยุดเอง
rem ใช้ไฟล์ DEMO แทน Outlook: ตั้ง INBOX_SOURCE=demo ก่อนรัน
chcp 65001 >nul
cd /d "%~dp0"
rem ค่าเฉพาะเครื่อง (ตำแหน่งจดหมายใน Outlook) อยู่ใน local-settings.cmd ซึ่งไม่ถูกอัปโหลดขึ้น GitHub
if exist "%~dp0local-settings.cmd" call "%~dp0local-settings.cmd"
rem สร้าง QR ใหม่ตาม IP ปัจจุบัน (ถ้าตั้งโหมดเครื่องอื่นเข้าได้ใน local-settings.cmd)
if defined PORTAL_ACCESS_CODE node scripts\make-qr.js >nul 2>&1
start "Shipping Ops Portal (ปิดหน้าต่างนี้เพื่อหยุด)" cmd /k node server.js
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:3000/lcb-scan"
