$ErrorActionPreference = 'Stop'

$kokoroDir = $env:BLOG_SHORT_KOKORO_DIR
if (-not $kokoroDir) {
    $kokoroDir = Join-Path $env:LOCALAPPDATA 'OpenGenerativeAI/kokoro'
}
New-Item -ItemType Directory -Path $kokoroDir -Force | Out-Null
$venv = Join-Path $kokoroDir 'venv'
$kokoroPython = Join-Path $venv 'Scripts/python.exe'
if (-not (Test-Path -LiteralPath $kokoroPython)) {
    python -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Unable to create the Kokoro virtual environment.' }
}
& $kokoroPython -m pip install --disable-pip-version-check 'kokoro-onnx==0.6.1'
if ($LASTEXITCODE -ne 0) { throw 'Unable to install Kokoro.' }

$release = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1'
foreach ($name in 'kokoro-v1.0.onnx', 'voices-v1.0.bin') {
    $destination = Join-Path $kokoroDir $name
    if (Test-Path -LiteralPath $destination) { continue }
    $partial = "$destination.$PID.partial"
    Write-Output "Downloading $name"
    curl.exe --fail --location --connect-timeout 15 --speed-time 25 --speed-limit 1024 --retry 1 --silent --show-error --output $partial "$release/${name}?download=1"
    if ($LASTEXITCODE -ne 0) { throw "Unable to download $name." }
    Move-Item -LiteralPath $partial -Destination $destination
}
Write-Output "Kokoro is ready at $kokoroDir"
