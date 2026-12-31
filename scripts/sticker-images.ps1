# Image work for scripts/generate-sticker-packs.js (System.Drawing, so no
# extra dependency). Reads a JSON job list:
#   [{ src, thumb, demo }]
# thumb: PNG preview, longest side 96 px, transparency kept.
# demo:  PNG for the public demo, longest side 360 px, transparency kept.
param([Parameter(Mandatory = $true)][string]$JobFile)

Add-Type -AssemblyName System.Drawing
$jobs = Get-Content -Raw -LiteralPath $JobFile | ConvertFrom-Json

function Fit([System.Drawing.Image]$img, [int]$maxSide) {
  $scale = [Math]::Min(1.0, $maxSide / [double][Math]::Max($img.Width, $img.Height))
  $w = [Math]::Max(1, [int][Math]::Round($img.Width * $scale))
  $h = [Math]::Max(1, [int][Math]::Round($img.Height * $scale))
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose()
  return $bmp
}

foreach ($job in $jobs) {
  $img = [System.Drawing.Image]::FromFile($job.src)
  try {
    $t = Fit $img 96
    $t.Save($job.thumb, [System.Drawing.Imaging.ImageFormat]::Png); $t.Dispose()
    $d = Fit $img 360
    $d.Save($job.demo, [System.Drawing.Imaging.ImageFormat]::Png); $d.Dispose()
  } finally { $img.Dispose() }
}
Write-Output "processed $($jobs.Count)"
