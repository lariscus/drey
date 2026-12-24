# The uninstaller asks a running Drey Service to end before it deletes files (build/installer.nsh).
#
# Only a service that runs from the folder being removed is asked: another Drey of this user shares the same home.
# It is asked over its own stop call (POST /shutdown on the loopback control port, with the token of its lock) and
# waited for. Nothing is ever ended from here: a service that does not answer is left to the installer's own check.
#
# Exit code 0: nothing of this install is left to wait for. 1: the service did not leave in time.
param(
    [Parameter(Mandatory = $true)][string]$InstallDir,
    [string]$ServiceHome = (Join-Path $env:USERPROFILE '.drey-engine'),
    [int]$WaitSeconds = 15
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (-not (Test-Path -LiteralPath $lockFile)) { exit 0 }
    $lock = Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $servicePid = [int]$lock.pid

    # WMI, not Get-Process: the installer's 32-bit PowerShell cannot read the path of a 64-bit process otherwise.
    $process = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $servicePid"
    $root = $InstallDir.TrimEnd('\') + '\'
    if (-not $process.ExecutablePath) { exit 0 }
    if (-not $process.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { exit 0 }

    Invoke-WebRequest -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$([int]$lock.port)/shutdown" `
        -Headers @{ Authorization = "Bearer $($lock.token)" } -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null

    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    while (Get-Process -Id $servicePid -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { exit 1 }
        Start-Sleep -Milliseconds 250
    }
    exit 0
}
catch {
    exit 1
}
