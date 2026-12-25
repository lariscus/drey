# The uninstaller asks a running Drey Service to end before it deletes files (build/installer.nsh), and removes the
# folder the service runs from.
#
# Only a service of the Drey being removed is asked: one that runs from its folder, or from the copy in the service's home
# with this Drey's program as its own (--app). Another Drey of this user shares the same home. It is asked over its own
# stop call (POST /shutdown on the loopback control port, with the token of its lock) and waited for. One that has not
# left in time is ended, this one process and only while it is still the one that was asked: from its own folder the
# installer's check for programs of the install folder would not find it.
#
# Of the home only "runtime" goes, copies of Drey's own files, and only when no program runs from it any more.
#
# Exit code 0: nothing of this install is left to wait for. 1: the service did not leave in time.
param(
    [Parameter(Mandatory = $true)][string]$InstallDir,
    [string]$ServiceHome = (Join-Path $env:USERPROFILE '.drey-engine'),
    [int]$WaitSeconds = 15
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = $InstallDir.TrimEnd('\') + '\'
$runtime = Join-Path $ServiceHome 'runtime'
$inRuntime = $runtime + '\'

function Test-Below([string]$File, [string]$Folder) {
    return [bool]$File -and $File.StartsWith($Folder, [StringComparison]::OrdinalIgnoreCase)
}

function Stop-OwnService {
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (-not (Test-Path -LiteralPath $lockFile)) { return }
    $lock = Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $servicePid = [int]$lock.pid

    # WMI, not Get-Process: the installer's 32-bit PowerShell cannot read the path of a 64-bit process otherwise.
    $process = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $servicePid"
    if (-not (Test-OwnService $process)) { return }

    try {
        Invoke-WebRequest -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$([int]$lock.port)/shutdown" `
            -Headers @{ Authorization = "Bearer $($lock.token)" } -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null
    }
    catch { } # it may leave all the same, and is ended below if not
    if (Wait-Gone $servicePid $WaitSeconds) { return }

    # Looked at once more: the number may be another program's by now.
    $now = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $servicePid"
    if ((Test-OwnService $now) -and $now.CreationDate -eq $process.CreationDate) {
        Stop-Process -Id $servicePid -Force
        if (-not (Wait-Gone $servicePid 5)) { throw 'the service did not end' }
    }
}

function Test-OwnService($Process) {
    if (-not $Process) { return $false }
    $ofThisDrey = [string]$Process.CommandLine -match ('--app"?\s+"?' + [regex]::Escape($root))
    return (Test-Below $Process.ExecutablePath $root) -or ((Test-Below $Process.ExecutablePath $inRuntime) -and $ofThisDrey)
}

function Wait-Gone([int]$Id, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while (Get-Process -Id $Id -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { return $false }
        Start-Sleep -Milliseconds 250
    }
    return $true
}

# Not Remove-Item, and not Delete with its own recursion: a link is removed here, never what it leads to.
function Remove-Folder([IO.DirectoryInfo]$Folder) {
    foreach ($entry in $Folder.GetFileSystemInfos()) {
        if ($entry -is [IO.DirectoryInfo] -and -not ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Remove-Folder $entry }
        else {
            $entry.Attributes = [IO.FileAttributes]::Normal
            $entry.Delete()
        }
    }
    $Folder.Delete()
}

function Remove-Runtime {
    $folder = Get-Item -LiteralPath $runtime -Force -ErrorAction SilentlyContinue
    if (-not $folder -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
    $users = Get-CimInstance -ClassName Win32_Process | Where-Object { Test-Below $_.ExecutablePath $inRuntime }
    if ($users) { return }
    Remove-Folder $folder
}

try {
    Stop-OwnService
    Remove-Runtime
    exit 0
}
catch {
    exit 1
}
