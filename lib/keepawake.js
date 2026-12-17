// กันเครื่องที่รันโปรแกรมนี้เข้าโหมดหลับ (Windows) ตราบที่โปรแกรมยังทำงาน: เครื่องหลับ = อุโมงค์หลุด = เปิดหน้าเว็บไม่ได้
// ใช้ SetThreadExecutionState(ES_CONTINUOUS|ES_SYSTEM_REQUIRED) ผ่าน PowerShell ลูก ปิดโปรแกรมเมื่อไรก็คืนค่าปกติเอง (จอยังดับได้) ปิดได้ด้วย PORTAL_KEEP_AWAKE=0
const { spawn } = require('child_process');

let child = null;

function start(log = console.log) {
  if (process.platform !== 'win32' || process.env.PORTAL_KEEP_AWAKE === '0' || child) return false;
  const script = [
    "Add-Type -Namespace W -Name K -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'",
    '[void][W.K]::SetThreadExecutionState(0x80000001)',
    `while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 20 }`, // โปรแกรมหลักตายเมื่อไร ตัวนี้จบตาม
  ].join('; ');
  child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, stdio: 'ignore' });
  child.on('exit', () => { child = null; });
  child.unref();
  log('KeepAwake: กันเครื่องเข้าโหมดหลับระหว่างโปรแกรมทำงาน (จอดับได้)');
  return true;
}

function stop() { if (child) { try { child.kill(); } catch { /* จบไปแล้ว */ } child = null; } }
process.on('exit', stop);

module.exports = { start, stop };
