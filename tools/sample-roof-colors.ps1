# 从卫星影像逐栋采样屋顶真实颜色，输出 _ref/building-colors.json
# 运行：powershell -File tools/sample-roof-colors.ps1
# 说明：按建筑轮廓内缩 3m 取像素中位色，避免采到立面、阴影和树木
Add-Type -AssemblyName System.Drawing

$root = Resolve-Path "$PSScriptRoot\.."
$img = [System.Drawing.Bitmap]::FromFile("$root\tools\mark\satellite.png")
# 以 UTF-8 显式读取，避免 PowerShell 5 默认 ANSI 导致中文乱码
$utf8 = New-Object System.Text.UTF8Encoding($false)
$mark = [System.IO.File]::ReadAllText("$root\_ref\campus-mark.json", $utf8) | ConvertFrom-Json
$data = [System.IO.File]::ReadAllText("$root\_ref\buildings-v2.json", $utf8) | ConvertFrom-Json

$mpp = $mark.mpp
$cx = $mark.track_center[0]
$cy = $mark.track_center[1]

function InPoly($x, $z, $poly) {
  $inside = $false
  $j = $poly.Count - 1
  for ($i = 0; $i -lt $poly.Count; $i++) {
    $xi = $poly[$i][0]; $zi = $poly[$i][1]
    $xj = $poly[$j][0]; $zj = $poly[$j][1]
    if ((($zi -gt $z) -ne ($zj -gt $z)) -and ($x -lt (($xj - $xi) * ($z - $zi) / ($zj - $zi) + $xi))) { $inside = -not $inside }
    $j = $i
  }
  return $inside
}

$result = @()
foreach ($b in $data.buildings) {
  $poly = $b.polygon
  $xs = $poly | ForEach-Object { $_[0] }
  $zs = $poly | ForEach-Object { $_[1] }
  $minX = ($xs | Measure-Object -Minimum).Minimum
  $maxX = ($xs | Measure-Object -Maximum).Maximum
  $minZ = ($zs | Measure-Object -Minimum).Minimum
  $maxZ = ($zs | Measure-Object -Maximum).Maximum

  $rs = New-Object System.Collections.ArrayList
  $gs = New-Object System.Collections.ArrayList
  $bs = New-Object System.Collections.ArrayList

  for ($xm = $minX + 3; $xm -le $maxX - 3; $xm += 1) {
    for ($zm = $minZ + 3; $zm -le $maxZ - 3; $zm += 1) {
      if (-not (InPoly $xm $zm $poly)) { continue }
      $px = [int]($cx + $xm / $mpp)
      $py = [int]($cy + $zm / $mpp)
      if ($px -lt 0 -or $py -lt 0 -or $px -ge $img.Width -or $py -ge $img.Height) { continue }
      $c = $img.GetPixel($px, $py)
      [void]$rs.Add($c.R); [void]$gs.Add($c.G); [void]$bs.Add($c.B)
    }
  }

  if ($rs.Count -gt 20) {
    $rs.Sort(); $gs.Sort(); $bs.Sort()
    $m = [int]($rs.Count / 2)
    $hex = '#{0:X2}{1:X2}{2:X2}' -f $rs[$m], $gs[$m], $bs[$m]
  } else {
    $hex = '#808080'
  }
  $result += [pscustomobject]@{ id = $b.id; kind = $b.kind; hex = $hex }
}

$json = $result | ConvertTo-Json -Depth 3
[System.IO.File]::WriteAllText("$root\_ref\building-colors.json", $json, (New-Object System.Text.UTF8Encoding($false)))
$img.Dispose()
Write-Output "已写入 _ref/building-colors.json，共 $($result.Count) 栋"
