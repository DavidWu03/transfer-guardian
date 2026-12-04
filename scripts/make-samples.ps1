# Generates the synthetic chat screenshot used by the multimodal demo.
# Usage (Windows PowerShell): powershell -ExecutionPolicy Bypass -File scripts/make-samples.ps1
# Text lives in scripts/samples.json (UTF-8) so this script stays ASCII-only.
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$spec = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'samples.json') | ConvertFrom-Json

$W = 560; $H = 1000
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
$font = New-Object System.Drawing.Font 'Microsoft JhengHei', 17
$bold = New-Object System.Drawing.Font 'Microsoft JhengHei', 18, ([System.Drawing.FontStyle]::Bold)
$small = New-Object System.Drawing.Font 'Microsoft JhengHei', 12

$g.Clear([System.Drawing.Color]::FromArgb(140, 171, 217))
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(36, 47, 66))), 0, 0, $W, 64)
$g.DrawString([string][char]0x2039 + '  ' + $spec.title, $bold, [System.Drawing.Brushes]::White, 16, 18)

function Wrap([string]$text, [int]$maxW) {
  $lines = @()
  foreach ($para in $text -split "`n") {
    $cur = ''
    foreach ($ch in $para.ToCharArray()) {
      $try = $cur + $ch
      if ($g.MeasureString($try, $font).Width -gt $maxW -and $cur.Length -gt 0) { $lines += $cur; $cur = [string]$ch }
      else { $cur = $try }
    }
    $lines += $cur
  }
  return $lines
}

$y = 84
$avatar = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 160, 60))
foreach ($b in $spec.bubbles) {
  $lines = Wrap $b 330
  $lineH = 28
  $bw = ($lines | ForEach-Object { $g.MeasureString($_, $font).Width } | Measure-Object -Maximum).Maximum + 28
  $bh = $lines.Count * $lineH + 18
  $g.FillEllipse($avatar, 14, $y, 40, 40)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 16; $x = 66
  $path.AddArc($x, $y, $r, $r, 180, 90); $path.AddArc($x + $bw - $r, $y, $r, $r, 270, 90)
  $path.AddArc($x + $bw - $r, $y + $bh - $r, $r, $r, 0, 90); $path.AddArc($x, $y + $bh - $r, $r, $r, 90, 90)
  $path.CloseFigure()
  $g.FillPath([System.Drawing.Brushes]::White, $path)
  $ty = $y + 9
  foreach ($l in $lines) { $g.DrawString($l, $font, [System.Drawing.Brushes]::Black, $x + 12, $ty); $ty += $lineH }
  $g.DrawString('14:0' + [string]([array]::IndexOf($spec.bubbles, $b) + 2), $small, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(60, 70, 90))), $x + $bw + 6, $y + $bh - 20)
  $y += $bh + 18
}

$out = Join-Path $root $spec.file
New-Item -ItemType Directory -Force (Split-Path -Parent $out) | Out-Null
$cropH = [int][Math]::Min($H, $y + 10)
$rect = New-Object System.Drawing.Rectangle -ArgumentList 0, 0, $W, $cropH
$crop = $bmp.Clone($rect, $bmp.PixelFormat)
$crop.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $crop.Dispose()
"saved $out"
