# Decode Mapzen Terrarium data tiles from the AWS elevation public dataset.
# One maximum apparent altitude per sector in each distance band. Output units are metres.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$tiles = @{}
foreach ($x in 841,842) {
    foreach ($y in 423,424) {
        $path = Join-Path $root ".screenshots/terrain-$x-$y.png"
        if (-not (Test-Path -LiteralPath $path)) {
            Invoke-WebRequest "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/$x/$y.png" -OutFile $path
        }
        $tiles["$x-$y"] = [Drawing.Bitmap]::new($path)
    }
}
$bands = @()
foreach($band in @(@(1900,5400),@(5400,11000),@(11000,19000))) {
    $samples = for ($i = 0; $i -lt 512; $i++) {
        $a = $i * [Math]::PI / 256
        $best = -100
        for ($r = $band[0]; $r -lt $band[1]; $r += 94) {
            $u = 841.93934222 + [Math]::Cos($a) * $r / 34010
            $v = 423.60829316 + [Math]::Sin($a) * $r / 34010
            $tx = [math]::Floor($u)
            $ty = [math]::Floor($v)
            $color = $tiles["$tx-$ty"].GetPixel([math]::Floor(($u-$tx)*256), [math]::Floor(($v-$ty)*256))
            $h = $color.R*256 + $color.G + $color.B/256 - 32768 - 77.2
            if (($h/$r) -gt $best) {
                $best = $h/$r
                $distance = $r
                $altitude = $h
            }
        }
        [int]$distance
        [int]$altitude
    }
    $bands += ,$samples
}
foreach ($image in $tiles.Values) { $image.Dispose() }
ConvertTo-Json -Compress -Depth 4 -InputObject $bands | Set-Content -LiteralPath (Join-Path $root '_ref/horizon.json') -Encoding utf8
