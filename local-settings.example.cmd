@echo off
rem คัดลอกไฟล์นี้เป็น local-settings.cmd แล้วแก้ค่าให้ตรงกับ Outlook ของเครื่อง (local-settings.cmd ไม่ถูกอัปโหลดขึ้น GitHub)
rem รูปแบบ: ชื่อกล่องจดหมาย|โฟลเดอร์;ชื่อกล่องจดหมาย|โฟลเดอร์   (Inbox = กล่องจดหมายเข้า, ชื่อกล่องจดหมายว่าง = กล่องหลัก)
set "SCAN_PLACES=ชื่อกล่องจดหมาย|ชื่อโฟลเดอร์;|Inbox"
rem (ไม่บังคับ) โฟลเดอร์ชุดเรียก portal API ใช้ดึงเลข B/L ขาเข้า LAEM CHABANG มาเทียบกับเลขที่ OCR อ่านได้ เพื่อให้เลขตรงกัน (คีย์อยู่ในชุดนั้น ไม่ใส่ในโปรเจกต์)
rem set "SVMS_KIT_DIR=โฟลเดอร์ชุดเรียก portal API"
rem (ไม่บังคับ) เปิดให้เข้าจากอินเทอร์เน็ตผ่าน Cloudflare Tunnel ต้องตั้ง PORTAL_ACCESS_CODE และมี tools\cloudflared\cloudflared.exe (ดาวน์โหลดจากหน้า releases ของ Cloudflare)
rem set "PORTAL_TUNNEL=1"
rem (ไม่บังคับ) หน้าประตูถาวรบน GitHub Pages: โคลนรีโปหน้าประตูของคุณไว้ที่ GATEWAY_REPO_DIR แล้วตั้ง GATEWAY_URL เป็นที่อยู่ถาวร (ดู README)
rem set "GATEWAY_REPO_DIR=%~dp0tools\gateway-repo"
rem set "GATEWAY_URL=https://ชื่อบัญชี.github.io/ชื่อรีโป/"
rem (ไม่บังคับ) ลิงก์สาธารณะชื่อคงที่ เช่นจาก Tailscale Funnel (tailscale funnel --bg 3000) ตั้งแล้วโปรแกรมไม่เปิด Cloudflare quick tunnel และชี้หน้าประตูถาวรมาที่ลิงก์นี้ให้
rem set "PORTAL_FIXED_URL=https://ชื่อเครื่อง.xxxx.ts.net"
