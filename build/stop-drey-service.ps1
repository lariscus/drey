# The uninstaller asks a running Drey Service to end before it deletes files (build/installer.nsh), and removes the
# folder the service runs from.
#
# Only a service of the Drey being removed is asked: one that runs from its folder, or from the copy in the service's home
# with this Drey's program as its own (--app). Another Drey of this user shares the same home. It is asked over its own
# stop call (POST /shutdown on the loopback control port, with the token of its lock) and waited for. One that has not
# left in time is ended, this one process and only while it is still the one that was asked: from its own folder the
# installer's check for programs of the install folder would not find it.
#
# Then the processes go that a part of the service started and that still run a program of the "runtime" folder, unless
# another Drey's service is there: they may be its own. An update runs none of this.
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

# Another Drey's service: the one the lock names now that ours is gone, or one that runs from the same folder.
function Test-OtherService {
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (Test-Path -LiteralPath $lockFile) {
        $named = [int](Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json).pid
        if (Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $named") { return $true }
    }
    return [bool](Get-RuntimeProcess | Where-Object { [string]$_.CommandLine -match '--app"?\s' -and -not (Test-OwnService $_) })
}

function Get-RuntimeProcess {
    return Get-CimInstance -ClassName Win32_Process | Where-Object { Test-Below $_.ExecutablePath $inRuntime }
}

# While the process is held open, Windows gives its number to no other: what is looked at then is what is ended.
function Stop-RuntimeProcesses {
    $ended = @()
    foreach ($seen in @(Get-RuntimeProcess)) {
        try {
            $held = [Diagnostics.Process]::GetProcessById([int]$seen.ProcessId)
            [void]$held.Handle
            $now = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $($seen.ProcessId)"
            if ($now -and $now.CreationDate -eq $seen.CreationDate -and (Test-Below $now.ExecutablePath $inRuntime)) {
                $held.Kill()
                $ended += $held
            }
        }
        catch { } # it has left by itself, or it is not ours to end: the folder stays then
    }
    $deadline = (Get-Date).AddSeconds(5)
    foreach ($held in $ended) { [void]$held.WaitForExit([Math]::Max(0, [int]($deadline - (Get-Date)).TotalMilliseconds)) }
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
    if (Test-OtherService) { return }
    Stop-RuntimeProcesses
    if (Get-RuntimeProcess) { return }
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
