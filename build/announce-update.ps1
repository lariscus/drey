# The installer tells a running Drey Service that Drey is about to be replaced (build/installer.nsh).
#
# A service that runs from the folder in its own home stays and waits for the new Drey (POST /update). One that runs from
# the folder being installed over would be ended with its work: it is asked to hand that over and leave (POST /shutdown),
# again while it refuses, and waited for. A service of another folder is left alone. Everything goes over the loopback
# control port with the token of the lock. The first gets the number of the installer's process, the parent of this one, so
# that it does not wait for a setup somebody cancelled. Nothing is ever ended from here, and nothing here stops the installation.
param(
    [Parameter(Mandatory = $true)][string]$InstallDir,
    [string]$ServiceHome = (Join-Path $env:USERPROFILE '.drey-engine'),
    [int]$WaitSeconds = 60,
    # Before the owner has chosen to install: nobody has to leave yet.
    [switch]$OwnFolderOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (-not (Test-Path -LiteralPath $lockFile)) { exit 0 }
    $lock = Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $servicePid = [int]$lock.pid

    # WMI, not Get-Process: the installer's 32-bit PowerShell cannot read the path of a 64-bit process otherwise.
    # One question for both processes: each can take seconds.
    $seen = @{}
    foreach ($one in Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $servicePid OR ProcessId = $PID") { $seen[[int]$one.ProcessId] = $one }
    $program = $seen[$servicePid].ExecutablePath
    if (-not $program) { exit 0 }

    function Send-ToService([string]$Route, [string]$Body, [int]$Seconds) {
        Invoke-WebRequest -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$([int]$lock.port)$Route" `
            -Headers @{ Authorization = "Bearer $($lock.token)" } -ContentType 'application/json' -Body $Body -TimeoutSec $Seconds | Out-Null
    }

    $own = (Join-Path $ServiceHome 'runtime').TrimEnd('\') + '\'
    if ($program.StartsWith($own, [StringComparison]::OrdinalIgnoreCase)) {
        $installer = [int]$seen[$PID].ParentProcessId
        Send-ToService '/update' "{`"installer`":$installer}" 5
        exit 0
    }
    if ($OwnFolderOnly) { exit 0 }
    if (-not $program.StartsWith($InstallDir.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { exit 0 }

    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    $agreed = $false
    while (Get-Process -Id $servicePid -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { exit 1 }
        if (-not $agreed) {
            try {
                Send-ToService '/shutdown' '{"handover":true,"reason":"newer-build"}' $WaitSeconds
                $agreed = $true
            }
            catch { Start-Sleep -Seconds 2 }
        }
        Start-Sleep -Milliseconds 250
    }
    exit 0
}
catch {
    exit 1
}
