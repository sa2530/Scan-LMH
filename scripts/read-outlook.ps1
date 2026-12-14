# อ่านจดหมายใน Inbox ของ classic Outlook (COM) เฉพาะอ่านอย่างเดียว ไม่ส่ง ไม่ลบ ไม่แก้ ไม่ย้ายจดหมาย
# กรองหัวเรื่องด้วย -Pattern ก่อน แล้วอ่านเนื้อเฉพาะฉบับที่เข้าเงื่อนไข (ฉบับอื่นไม่ถูกเปิดอ่านเนื้อ)
# พิมพ์ JSON ออก stdout ให้เซิร์ฟเวอร์อ่านในหน่วยความจำ ไม่เขียนไฟล์ ไม่ส่งออกอินเทอร์เน็ต
# ใช้ได้กับ classic Outlook เท่านั้น (New Outlook ไม่มี COM)
param(
  [int]$Days = 7,
  [int]$Max = 300,
  [int]$MaxScan = 8000,
  [int]$BodyChars = 3000,
  [string]$Pattern = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Fail($code) { [Console]::Error.WriteLine($code); exit 2 }

try {
  try { $ol = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') }
  catch { $ol = New-Object -ComObject Outlook.Application }
  $ns = $ol.GetNamespace('MAPI')
  $inbox = $ns.GetDefaultFolder(6)   # olFolderInbox
} catch {
  Fail 'OUTLOOK_UNAVAILABLE'
}

$since = (Get-Date).Date.AddDays(-($Days - 1))
$list = New-Object System.Collections.ArrayList
$scanned = 0

try {
  $items = $inbox.Items
  $items.Sort('[ReceivedTime]', $true)   # ใหม่ → เก่า
  $m = $items.GetFirst()
  while ($m -ne $null -and $list.Count -lt $Max -and $scanned -lt $MaxScan) {
    $scanned++
    try {
      if ($m.Class -eq 43) {             # olMail
        $rt = [datetime]$m.ReceivedTime
        if ($rt -lt $since) { break }
        $subject = [string]$m.Subject
        # "(ETA:LCH)" ในหัวเรื่องใบแจ้งค่าใช้จ่ายเป็นแค่รหัสท่า ไม่ใช่จดหมายเรื่อง ETA ตัดออกก่อนเทียบเงื่อนไข
        $probe = [regex]::Replace($subject, '\(\s*ETA\s*[: ]\s*[A-Za-z]{3,5}\s*\)', '')
        if ($Pattern -eq '' -or $probe -match $Pattern) {
          $sender = $m.SenderEmailAddress
          if ($m.SenderEmailType -eq 'EX') {
            try { $sender = $m.Sender.GetExchangeUser().PrimarySmtpAddress } catch { }
          }
          $body = [string]$m.Body
          if ($body.Length -gt $BodyChars) { $body = $body.Substring(0, $BodyChars) }
          [void]$list.Add([pscustomobject]@{
            subject  = $subject
            sender   = [string]$sender
            received = $rt.ToString('yyyy-MM-dd')
            unread   = [bool]$m.UnRead
            flag     = [int]$m.FlagStatus   # 0 ไม่มี, 1 เสร็จแล้ว, 2 ติดธง
            body     = $body
          })
        }
      }
    } catch { }
    $m = $items.GetNext()
  }
} catch {
  Fail 'OUTLOOK_READ_FAILED'
}

[Console]::Out.Write((ConvertTo-Json -InputObject @($list) -Compress -Depth 4))
