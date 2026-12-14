# อ่านจดหมายสแกนจากโฟลเดอร์ที่ระบุใน classic Outlook (COM) อ่านอย่างเดียว ไม่ส่ง ไม่ลบ ไม่แก้ ไม่ย้าย ไม่เปลี่ยนสถานะอ่านแล้ว/ยังไม่อ่าน
# โหมด list   : รายชื่อจดหมายจากผู้ส่ง -Sender ที่มีไฟล์แนบ (PDF/รูป) ภายใน -Days วันล่าสุด ไม่เปิดเนื้อจดหมาย ไม่บันทึกไฟล์
# โหมด export : บันทึกไฟล์แนบของจดหมายตาม -Ids (EntryID คั่นด้วยจุลภาค) ลงโฟลเดอร์ -OutDir ที่ผู้เรียกสร้างใหม่ให้ ผู้เรียกลบทิ้งทันทีหลัง OCR
# พิมพ์ JSON ออก stdout ไม่เขียนไฟล์อื่น ไม่ส่งออกอินเทอร์เน็ต ใช้ได้กับ classic Outlook เท่านั้น (New Outlook ไม่มี COM)
param(
  [ValidateSet('list', 'export')][string]$Mode = 'list',
  [string]$Store = '',                  # ชื่อกล่องจดหมาย (Store) ตามที่เห็นในแถบซ้ายของ Outlook ว่าง = กล่องจดหมายหลัก
  [string]$Folder = 'Inbox',            # 'Inbox' = กล่องจดหมายเข้า หรือชื่อโฟลเดอร์ระดับบนสุดในกล่องจดหมายนั้น
  [string]$Sender = 'FAXIMILE',
  [int]$Days = 7,
  [int]$Max = 1000,
  [string]$Ids = '',
  [string]$OutDir = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Fail($code) { [Console]::Error.WriteLine($code); exit 2 }
$okExt = '.pdf', '.tif', '.tiff', '.jpg', '.jpeg', '.png'

try {
  try { $ol = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') }
  catch { $ol = New-Object -ComObject Outlook.Application }
  $ns = $ol.GetNamespace('MAPI')
} catch {
  Fail 'OUTLOOK_UNAVAILABLE'
}

if ($Mode -eq 'list') {
  $st = $null
  if ($Store -eq '') { $st = $ns.DefaultStore } else { foreach ($s in $ns.Stores) { if ($s.DisplayName -eq $Store) { $st = $s; break } } }
  if ($st -eq $null) { Fail 'FOLDER_NOT_FOUND' }
  # หมายเหตุ: ชื่อตัวแปรใน PowerShell ไม่สนตัวพิมพ์เล็กใหญ่ จึงห้ามใช้ $folder ซ้ำกับพารามิเตอร์ $Folder (จะถูกแปลงเป็นข้อความ)
  # 'Inbox' = กล่องจดหมายเข้าของ Store นั้น (ชื่อโฟลเดอร์อาจต่างตามภาษา จึงใช้โฟลเดอร์มาตรฐาน) ชื่ออื่นคือโฟลเดอร์ระดับบนสุด
  try {
    if ($Folder -eq 'Inbox') { $fld = $st.GetDefaultFolder(6) } else { $fld = $st.GetRootFolder().Folders.Item($Folder) }
  } catch { Fail 'FOLDER_NOT_FOUND' }
  $since = (Get-Date).Date.AddDays(-($Days - 1))
  $list = New-Object System.Collections.ArrayList
  try {
    $items = $fld.Items
    $items.Sort('[ReceivedTime]', $true)   # ใหม่ → เก่า หยุดเมื่อเก่ากว่าช่วงที่ต้องการ
    $m = $items.GetFirst()
    while ($m -ne $null -and $list.Count -lt $Max) {
      try {
        if ($m.Class -eq 43) {             # olMail
          $rt = [datetime]$m.ReceivedTime
          if ($rt -lt $since) { break }
          if (([string]$m.SenderName) -like "*$Sender*" -and $m.Attachments.Count -gt 0) {
            $n = 0
            foreach ($a in $m.Attachments) { if ($okExt -contains [IO.Path]::GetExtension([string]$a.FileName).ToLower()) { $n++ } }
            if ($n -gt 0) {
              [void]$list.Add([pscustomobject]@{
                id       = [string]$m.EntryID
                subject  = [string]$m.Subject
                sender   = [string]$m.SenderName
                received = $rt.ToString('yyyy-MM-dd')
                time     = $rt.ToString('HH:mm')
              })
            }
          }
        }
      } catch { }
      $m = $items.GetNext()
    }
  } catch {
    Fail 'OUTLOOK_READ_FAILED'
  }
  [Console]::Out.Write((ConvertTo-Json -InputObject @($list) -Compress -Depth 4))
  exit 0
}

# ---- export ----
if ($OutDir -eq '' -or -not (Test-Path $OutDir)) { Fail 'OUTLOOK_READ_FAILED' }
$out = New-Object System.Collections.ArrayList
$n = 0
foreach ($id in ($Ids -split ',' | Where-Object { $_ })) {
  $files = New-Object System.Collections.ArrayList
  try {
    $m = $ns.GetItemFromID($id)   # EntryID ระบุกล่องจดหมายอยู่แล้ว ใช้ได้กับหลายโฟลเดอร์/กล่องจดหมาย
    foreach ($a in $m.Attachments) {
      $ext = [IO.Path]::GetExtension([string]$a.FileName).ToLower()
      if ($okExt -contains $ext) {
        $n++
        $path = Join-Path $OutDir ("a{0}{1}" -f $n, $ext)   # ชื่อใหม่ ไม่ใช้ชื่อไฟล์จากจดหมายเป็นพาธ
        $a.SaveAsFile($path)
        [void]$files.Add([pscustomobject]@{ name = [string]$a.FileName; path = $path })
      }
    }
  } catch { }
  [void]$out.Add([pscustomobject]@{ id = $id; files = @($files) })
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress -Depth 5))
