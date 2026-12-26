# Sample files for trying the app, in android\fixtures. Needs ffmpeg and Microsoft Office.
$ErrorActionPreference = 'Stop'
$out = Join-Path (Split-Path $PSScriptRoot) 'fixtures'
New-Item -ItemType Directory -Force $out | Out-Null

# Office may be holding unsaved work: never touch a running copy
if (Get-Process WINWORD, EXCEL, POWERPNT -ErrorAction SilentlyContinue) { throw 'Close Office first' }

function Save-Text($name, $text) {
    [IO.File]::WriteAllText((Join-Path $out $name), ($text -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
}

# Pictures and video
ffmpeg -v error -y -f lavfi -i 'gradients=s=2400x1600:n=3:c0=0x35cfa6:c1=0xffd9e8:c2=0x5b3fd1' -frames:v 1 "$out\IMG_1.jpg"
ffmpeg -v error -y -f lavfi -i 'testsrc2=s=900x1600' -frames:v 1 "$out\IMG_2.png"
ffmpeg -v error -y -f lavfi -i 'mandelbrot=s=1600x1200' -frames:v 1 "$out\IMG_10.jpg"
Save-Text 'subs.srt' "1`n00:00:00,500 --> 00:00:30,000`nSubtitle from the file beside the video`n"
ffmpeg -v error -y -f lavfi -i 'testsrc2=s=1280x720:r=30:d=90' -f lavfi -i 'sine=440:d=90' -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac "$out\clip 1.mp4"
ffmpeg -v error -y -f lavfi -i 'testsrc2=s=1280x720:r=30:d=60' -f lavfi -i 'sine=330:d=60' -f lavfi -i 'sine=550:d=60' -i "$out\subs.srt" `
    -map 0:v -map 1:a -map 2:a -map 3:s -c:v libx265 -preset ultrafast -c:a aac -c:s srt `
    -metadata:s:a:0 language=eng -metadata:s:a:1 language=urd -metadata:s:s:0 language=eng "$out\clip 2.mkv"
Copy-Item "$out\subs.srt" "$out\clip 1.srt" -Force
Remove-Item "$out\subs.srt"

Save-Text 'diagram.svg' '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><script>window.pwned=1</script><rect width="400" height="300" rx="24" fill="#7cf0c4"/><circle cx="200" cy="150" r="90" fill="#5b3fd1"/></svg>'

# Text, Markdown and code
Save-Text 'notes.md' @'
---
title: Trip notes
---
# Trip to the valley

Some **bold**, *italic*, ~~struck~~ text and `inline code`. A [link](https://example.com) and a [jump](#packing-list).

![The picture beside this file](IMG_1.jpg)

## Schedule

| Day | Place | Cost |
|-----|:-----:|-----:|
| Mon | Lake  | 1200 |
| Tue | Pass  |  800 |

> Leave early, the road is slow.

## Packing list

- [x] Tent
- [ ] Stove
- Warm clothes
  1. Jacket
  2. Cap

```kotlin
fun main() {
    // Say hello
    println("Hello ${1 + 1}")
}
```

اردو کی ایک سطر۔

<script>window.pwned = 1</script>
<img src="x" onerror="window.pwned = 2">
'@

Save-Text 'server.py' @'
import json
from dataclasses import dataclass


@dataclass
class Item:
    name: str
    price: float = 0.0

    def label(self) -> str:
        return f"{self.name}: {self.price:.2f} and a rather long line that has to wrap on a narrow phone screen to be readable"


def load(path):
    """Read items from a JSON file."""
    with open(path, encoding="utf-8") as f:
        return [Item(**row) for row in json.load(f)]
'@
Save-Text 'settings.json' "{`n  `"theme`": `"dark`",`n  `"size`": 14,`n  `"recent`": [`"a.txt`", `"b.txt`"]`n}`n"
Save-Text 'sales.csv' "Month,City,Amount,Code`nJanuary,Lahore,1200,007`nFebruary,کراچی,3400,012`nMarch,`"Islamabad, North`",560,3/4`n"

# Word, also saved the old way and as PDF
$word = New-Object -ComObject Word.Application
try {
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $doc = $word.Documents.Add()
    $sel = $word.Selection
    function Add-Para($text, $style) { $sel.Style = $style; $sel.TypeText($text); $sel.TypeParagraph() }
    Add-Para 'Static routing between two networks' 'Title'
    Add-Para 'Addressing' 'Heading 1'
    Add-Para 'The goal of this lab is to connect two separate local networks through a pair of routers. Each router only knows the networks attached to it directly, so a route to the far network has to be added by hand.' 'Normal'
    foreach ($item in 'Configure the interfaces', 'Add the static routes', 'Ping from PC 1 to PC 2') { Add-Para $item 'List Bullet' }
    $sel.Style = 'Normal'
    $table = $doc.Tables.Add($sel.Range, 3, 3)
    $table.Style = 'Table Grid'
    $cells = @(@('Device', 'Interface', 'IP address'), @('Router A', 'G0/0', '192.168.1.1'), @('Router B', 'G0/0', '192.168.2.1'))
    for ($r = 0; $r -lt 3; $r++) { for ($c = 0; $c -lt 3; $c++) { $table.Cell($r + 1, $c + 1).Range.Text = $cells[$r][$c] } }
    $sel.EndKey(6) | Out-Null
    $sel.InlineShapes.AddPicture("$out\IMG_1.jpg") | Out-Null
    $picture = $doc.InlineShapes.Item(1)
    $picture.Width = 300
    $picture.Height = 200
    $sel.TypeParagraph()
    $sel.InsertBreak(7)
    Add-Para 'Result' 'Heading 1'
    for ($i = 1; $i -le 30; $i++) { Add-Para "Line $i. Before the routes were added, a ping from PC 1 to PC 2 failed with destination unreachable." 'Normal' }
    $doc.SaveAs2("$out\report.docx", 16)
    $doc.ExportAsFixedFormat("$out\report.pdf", 17)
    $doc.SaveAs2("$out\report old.doc", 0)
    $doc.Close($false)
} finally { $word.Quit() }

$excel = New-Object -ComObject Excel.Application
try {
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $book = $excel.Workbooks.Add()
    $sheet = $book.Worksheets.Item(1)
    $sheet.Name = 'Budget'
    $sheet.Range('A1').Value2 = 'Household budget 2026'
    $sheet.Range('A1:E1').Merge()
    $sheet.Range('A1').Font.Bold = $true
    $head = 'Item', 'Date', 'Price', 'Count', 'Total'
    for ($c = 0; $c -lt 5; $c++) { $sheet.Cells.Item(2, $c + 1).Value2 = $head[$c] }
    for ($r = 3; $r -le 40; $r++) {
        $sheet.Cells.Item($r, 1).Value2 = "Item $($r - 2)"
        $sheet.Cells.Item($r, 2).Formula = [string](46000 + $r)
        $sheet.Cells.Item($r, 2).NumberFormat = 'dd-mmm-yyyy'
        $sheet.Cells.Item($r, 3).Formula = [string](12.5 * $r)
        $sheet.Cells.Item($r, 3).NumberFormat = '#,##0.00'
        $sheet.Cells.Item($r, 4).Formula = [string]($r % 4 + 1)
        $sheet.Cells.Item($r, 5).Formula = "=C$r*D$r"
        $sheet.Cells.Item($r, 5).NumberFormat = '#,##0.00'
    }
    $sheet.Columns.Item(1).ColumnWidth = 18
    $sheet.Columns.Item(2).ColumnWidth = 14
    $second = $book.Worksheets.Add([Type]::Missing, $sheet)
    $second.Name = 'اردو'
    $second.Range('A1').Value2 = 'نام'
    $second.Range('A2').Value2 = 'علی'
    $sheet.Activate()
    $book.SaveAs("$out\budget.xlsx", 51)
    $book.SaveAs("$out\budget old.xls", 56)
    $book.Close($false)
} finally { $excel.Quit() }

$ppt = New-Object -ComObject PowerPoint.Application
try {
    $deck = $ppt.Presentations.Add(0)
    $slide = $deck.Slides.Add(1, 1)
    $slide.Shapes.Item(1).TextFrame.TextRange.Text = 'Jhalak on Android'
    $slide.Shapes.Item(2).TextFrame.TextRange.Text = 'One app for every file'
    $slide = $deck.Slides.Add(2, 2)
    $slide.Shapes.Item(1).TextFrame.TextRange.Text = 'What it opens'
    $slide.Shapes.Item(2).TextFrame.TextRange.Text = "PDF and Word`rSheets and slides`rPictures and video"
    $slide.Shapes.Item(2).TextFrame.TextRange.Paragraphs(2).IndentLevel = 2
    $slide = $deck.Slides.Add(3, 11)
    $slide.Shapes.Item(1).TextFrame.TextRange.Text = 'Shapes, a picture and a table'
    $oval = $slide.Shapes.AddShape(9, 60, 130, 160, 110)
    $oval.TextFrame.TextRange.Text = 'Oval'
    $arrow = $slide.Shapes.AddShape(33, 240, 150, 120, 70)
    $arrow.Fill.ForeColor.RGB = 0x5FA7EE
    $slide.Shapes.AddPicture("$out\IMG_1.jpg", 0, -1, 390, 120, 210, 140) | Out-Null
    $table = $slide.Shapes.AddTable(3, 3, 60, 300, 600, 120).Table
    for ($r = 1; $r -le 3; $r++) { for ($c = 1; $c -le 3; $c++) { $table.Cell($r, $c).Shape.TextFrame.TextRange.Text = "R$r C$c" } }
    $deck.SaveAs("$out\deck.pptx", 24)
    $deck.SaveAs("$out\deck old.ppt", 1)
    $deck.Close()
} finally { $ppt.Quit() }

Get-ChildItem $out | Select-Object Name, Length
