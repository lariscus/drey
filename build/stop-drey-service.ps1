# The uninstaller asks a running Drey Service to end before it deletes files (build/installer.nsh), and removes the
# folder the service runs from.
#
# Only a service of the Drey being removed is asked: one that runs from its folder, or from the copy in the service's home
# with this Drey's program as its own (--app). Another Drey of this user shares the same home. It is asked over its own
# stop call (POST /shutdown on the loopback control port, with the token of its lock) and waited for. One that has not
# left in time is ended, this one process and only while it is still the one that was asked: from its own folder the
# installer's check for programs of the install folder would not find it.
#
# Then the processes go that a part of this Drey's service started and noted, and that run a program of the "runtime"
# folder; not while another Drey's service is there. An update runs none of this.
#
# Of the home only "runtime" goes, copies of Drey's own files, and only when nothing runs from it any more.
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

    # Held open before it is looked at: Windows gives the number of a held process to no other, so what is ended below is
    # what was looked at here.
    $held = Get-Held $servicePid
    try {
        if (-not $held -and -not (Get-Process -Id $servicePid -ErrorAction SilentlyContinue)) { return }

        # WMI, not Get-Process: the installer's 32-bit PowerShell cannot read the path of a 64-bit process otherwise.
        if (-not (Test-OwnService (Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $servicePid"))) { return }

        try {
            Invoke-WebRequest -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$([int]$lock.port)/shutdown" `
                -Headers @{ Authorization = "Bearer $($lock.token)" } -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null
        }
        catch { } # it may leave all the same, and is ended below if not
        if (Wait-Gone $servicePid $WaitSeconds) { return }

        if (-not $held) { throw 'the service may not be ended' }
        if (-not $held.HasExited) { $held.Kill() }
        if (-not $held.WaitForExit(5000)) { throw 'the service did not end' }
    }
    finally { if ($held) { $held.Dispose() } }
}

# The process with this number, held open; $null when there is none, or it may not be ended.
function Get-Held([int]$Id) {
    try {
        $process = [Diagnostics.Process]::GetProcessById($Id)
        [void]$process.Handle
        return $process
    }
    catch { return $null }
}

function Get-FilesBelow([IO.DirectoryInfo]$Folder) {
    foreach ($entry in $Folder.GetFileSystemInfos()) {
        if ($entry -is [IO.FileInfo]) { $entry }
        elseif (-not ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Get-FilesBelow $entry }
    }
}

# Whether a process runs that may have to do with the folder: one the lock or a note names, or one with the name of a
# file in there.
function Test-AnyOfInterest {
    $files = @(Get-FilesBelow $runtime)
    $names = @($files | ForEach-Object { $_.Name; $_.BaseName })
    $ids = @($files | Where-Object { $_.Name -match '^\d{1,9}\.' } | ForEach-Object { [int]$_.Name.Split('.')[0] })
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (Test-Path -LiteralPath $lockFile) { $ids += [int](Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json).pid }
    return [bool](Get-Process | Where-Object { $ids -contains $_.Id -or $names -contains $_.ProcessName } | Select-Object -First 1)
}

# One look at all processes, by number: a question for each takes too long when there are many. WMI can take seconds even
# for one, so it is not asked when no process is of interest.
function Get-Processes {
    $all = @{}
    if (-not (Test-AnyOfInterest)) { return $all }
    foreach ($one in Get-CimInstance -ClassName Win32_Process) { $all[[int]$one.ProcessId] = $one }
    return $all
}

# Another Drey's service: the one the lock names now that ours is gone, or one that runs from the same folder. A process
# younger than the lock only has the number of a service that is gone.
function Test-OtherService($All) {
    $lockFile = Join-Path $ServiceHome 'service.lock'
    if (Test-Path -LiteralPath $lockFile) {
        $named = $All[[int](Get-Content -LiteralPath $lockFile -Raw -Encoding UTF8 | ConvertFrom-Json).pid]
        if ($named -and $named.CreationDate -le (Get-Item -LiteralPath $lockFile -Force).LastWriteTime) { return $true }
    }
    foreach ($one in $All.Values) {
        if ((Test-Below $one.ExecutablePath $inRuntime) -and [string]$one.CommandLine -match '--app"?\s' -and -not (Test-OwnService $one)) { return $true }
    }
    return $false
}

# The running processes that are noted as users of the folder (packages/drey-service/src/runtime/runtime-users.ts), by
# number: true when every note names this Drey. A process younger than its note only has the number of the noted one.
function Get-Noted($All) {
    $noted = @{}
    $users = Join-Path $runtime 'users'
    if (-not (Test-Path -LiteralPath $users)) { return $noted }
    foreach ($file in Get-ChildItem -LiteralPath $users -File -Force) {
        if ($file.Name -notmatch '^(\d{1,9})\.') { continue }
        $id = [int]$Matches[1]
        if (-not $All[$id] -or $All[$id].CreationDate -gt $file.LastWriteTime) { continue }
        $app = $null
        try { $app = (Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).app } catch { }
        $noted[$id] = (Test-Below $app $root) -and $noted[$id] -ne $false
    }
    return $noted
}

# The processes a note names, held open before they are looked at, so what is ended is what was looked at.
function Get-HeldOfNotes {
    $held = @{}
    $users = Join-Path $runtime 'users'
    if (-not (Test-Path -LiteralPath $users)) { return $held }
    foreach ($file in Get-ChildItem -LiteralPath $users -File -Force) {
        if ($file.Name -notmatch '^(\d{1,9})\.' -or $held[[int]$Matches[1]]) { continue }
        $process = Get-Held ([int]$Matches[1])
        if ($process) { $held[[int]$Matches[1]] = $process } # none: it has left by itself, or may not be ended, and the folder stays
    }
    return $held
}

# $All loses what was ended.
function Stop-Noted($All, $Held) {
    $noted = Get-Noted $All
    $ended = @{}
    foreach ($id in @($noted.Keys)) {
        if (-not $noted[$id] -or -not $Held[$id] -or -not (Test-Below $All[$id].ExecutablePath $inRuntime)) { continue }
        try {
            $Held[$id].Kill()
            $ended[$id] = $Held[$id]
        }
        catch { }
    }
    $deadline = (Get-Date).AddSeconds(5)
    foreach ($id in $ended.Keys) {
        if ($ended[$id].WaitForExit([Math]::Max(0, [int]($deadline - (Get-Date)).TotalMilliseconds))) { $All.Remove($id) }
    }
}

function Test-InUse($All) {
    foreach ($one in $All.Values) {
        if (Test-Below $one.ExecutablePath $inRuntime) { return $true }
    }
    return (Get-Noted $All).Count -gt 0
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
    $held = Get-HeldOfNotes
    $all = Get-Processes
    if (Test-OtherService $all) { return }
    Stop-Noted $all $held
    foreach ($process in $held.Values) { $process.Dispose() }
    # What is left of that look, and then anew: a process may have started meanwhile.
    if ((Test-InUse $all) -or (Test-InUse (Get-Processes))) { return }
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
