$ErrorActionPreference = 'Stop'
$workspaceRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$blenderPath = if ($env:BLENDER_PATH) { $env:BLENDER_PATH } else { 'D:\moxing\blender.exe' }
$builderPath = Join-Path $PSScriptRoot 'build-xinnian.py'
$packagerPath = Join-Path $PSScriptRoot 'package-xinnian.py'
$blendPath = Join-Path $workspaceRoot 'models\blender\C02-xinnian.blend'
if (-not (Test-Path -LiteralPath $blenderPath)) { throw "Blender not found: $blenderPath" }
& $blenderPath --background --factory-startup --python-exit-code 1 --python $builderPath
if ($LASTEXITCODE -ne 0) { throw "Blender geometry build failed: $LASTEXITCODE" }
& $blenderPath --background --factory-startup $blendPath --python-exit-code 1 --python $packagerPath
if ($LASTEXITCODE -ne 0) { throw "Blender scene packaging failed: $LASTEXITCODE" }
