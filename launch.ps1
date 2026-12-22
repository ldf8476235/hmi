
$ErrorActionPreference = 'Stop'
$address = 'http://127.0.0.1:18742'
function Test-Hmi {
    try { return (Invoke-RestMethod "$address/__hmi_health" -TimeoutSec 1) -eq 'rw-g18-hmi-three' }
    catch { return $false }
}
if (!(Test-Hmi)) {
    $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
    if (!$node) {
        $node = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | ForEach-Object {
            Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe'
        } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
    if (!$node) {
        $node = Get-ChildItem 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue |
            ForEach-Object { Join-Path $_.FullName 'dependencies\node\bin\node.exe' } |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
    if (!$node) { throw 'Node.js was not found. Install Node.js, then launch again.' }
    $env:RW_HMI_PORT = '18742'
    $process = Start-Process -FilePath $node -ArgumentList ('"{0}"' -f (Join-Path $PSScriptRoot 'server.mjs')) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        if (Test-Hmi) { $ready = $true; break }
        if ($process.HasExited) { break }
        Start-Sleep -Milliseconds 180
    }
    if (!$ready) { throw 'The HMI server could not start on port 18742.' }
}
Start-Process "$address/"

