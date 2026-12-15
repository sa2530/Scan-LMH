@echo off
chcp 65001 >nul
rem ตั้งค่าไฟร์วอลล์ Windows ครั้งเดียว ให้มือถือในวง Wi-Fi/แลนเดียวกันเข้าหน้า เอกสารแสกนแหลมฉบัง ผ่าน QR ได้
rem ต้องกด "ใช่" ที่หน้าต่างขอสิทธิ์ผู้ดูแล (UAC) และอาจต้องให้ IT อนุมัติถ้าบริษัทล็อกนโยบายไฟร์วอลล์ไว้
rem ทำอะไรบ้าง: (1) ลบกฎ "บล็อก" ของ node.exe บนเครือข่าย Public ที่เกิดจากการกดยกเลิกตอน Windows ถามครั้งก่อน (กฎบล็อกชนะกฎอนุญาตเสมอ)
rem              (2) เพิ่มกฎอนุญาตเฉพาะพอร์ต 3000 เฉพาะเครื่องในวงเครือข่ายเดียวกัน (LocalSubnet) ไม่เปิดให้อินเทอร์เน็ต
net session >nul 2>&1
if errorlevel 1 (
  echo ต้องใช้สิทธิ์ผู้ดูแล กำลังขอสิทธิ์ ...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "$node='C:\Program Files\nodejs\node.exe';" ^
 "Get-NetFirewallRule -Direction Inbound -Action Block -ErrorAction SilentlyContinue | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -ieq $node } | Remove-NetFirewallRule;" ^
 "Get-NetFirewallRule -DisplayName 'Shipping Ops Portal QR' -ErrorAction SilentlyContinue | Remove-NetFirewallRule;" ^
 "New-NetFirewallRule -DisplayName 'Shipping Ops Portal QR' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -Program $node -Profile Any -RemoteAddress LocalSubnet | Out-Null;" ^
 "Write-Host 'เรียบร้อย: มือถือในวงเครือข่ายเดียวกันสแกน QR เปิดหน้าได้แล้ว'"
echo.
pause
