# Image work for scripts/generate-signature-collection.js (System.Drawing,
# so no extra dependency). Reads a JSON job list:
#   [{ src, thumb, demo }]
# thumb: JPEG preview at 20% size, openings filled light grey.
# demo:  half-size PNG with transparency kept, for the public demo only.
param([Parameter(Mandatory = $true)][string]$JobFile)

Add-Type -AssemblyName System.Drawing
$jobs = Get-Content -Raw -LiteralPath $JobFile | ConvertFrom-Json
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]82)

function Resize([System.Drawing.Image]$img, [double]$scale, [bool]$fill) {
  $w = [int][Math]::Round($img.Width * $scale)
  $h = [int][Math]::Round($img.Height * $scale)
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  if ($fill) { $g.Clear([System.Drawing.Color]::FromArgb(255, 226, 232, 240)) } else { $g.Clear([System.Drawing.Color]::Transparent) }
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose()
  return $bmp
}

foreach ($job in $jobs) {
  $img = [System.Drawing.Image]::FromFile($job.src)
  try {
    $t = Resize $img 0.2 $true
    $t.Save($job.thumb, $jpeg, $params); $t.Dispose()
    if ($job.demo) {
      $d = Resize $img 0.5 $false
      $d.Save($job.demo, [System.Drawing.Imaging.ImageFormat]::Png); $d.Dispose()
    }
  } finally { $img.Dispose() }
}
Write-Output "processed $($jobs.Count)"
