# Brings a version of the owner's own in, or the last one that worked back (ADR-0165). It lies outside the installation
# folder, in the home of Drey Service, and uses only what Windows has, so it works when Drey does not start.
#
#   -Change   Drey started it and ends now: it waits for that, runs the installer, starts Drey, and waits for the report
#             that Drey is up. Without a report it asks. It never goes back unasked.
#   -Back     The owner chose the entry in the Start menu: it asks, and goes back.
#
# What it does and every word it says stands in order.json or way-back.json, which Drey wrote. Of the plugins and the
# settings Drey itself takes care when it starts: it finds the change in change.json.
param(
    [switch]$Change,
    [switch]$Back,
    # The Drey that ends.
    [int]$Drey = 0,
    [int]$LeaveSeconds = 180,
    [int]$ReportSeconds = 180,
    [int]$CloseSeconds = 60,
    # A Drey without a window may be saving still.
    [int]$EndSeconds = 15,
    [int]$ServiceSeconds = 60
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$versions = $PSScriptRoot
$serviceHome = Split-Path -Parent $versions
$changeFile = Join-Path $versions 'change.json'
. (Join-Path $versions 'own-versions-box.ps1')

function Write-Log([string]$Message) {
    try { Add-Content -LiteralPath (Join-Path $versions 'helper.log') -Encoding UTF8 -Value "$((Get-Date).ToString('s')) $Message" } catch { }
}

function Read-Json([string]$File) {
    try { return Get-Content -LiteralPath $File -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
}

function Say([object]$Order, [string]$Heading, [string]$Text = '') {
    Write-Log "said: $Heading $Text"
    Show-Box $Order.words.title $Heading $Text @($Order.words.close) '' $Order.program | Out-Null
}

# Every process that runs Drey's program. The service may run from the same file: it is no window and ends by itself.
function Get-Drey([string]$Program) {
    $service = (Read-Json (Join-Path $serviceHome 'service.lock')).pid
    @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Program)) -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Program -and $_.Id -ne $service })
}

function Start-Drey([object]$Order) {
    if (Test-Path -LiteralPath $Order.program) {
        Write-Log 'Drey is started'
        Start-Process -FilePath $Order.program -WorkingDirectory (Split-Path -Parent $Order.program) | Out-Null
    }
}

function Remove-Change([string]$Why) {
    Write-Log "the change is dropped: $Why"
    Remove-Item -LiteralPath $changeFile -Force -ErrorAction SilentlyContinue
}

# Opens the installer so that nobody can write to it, and answers it only when it is the file that was kept.
function Open-Installer([object]$Installer) {
    try { $file = [IO.File]::Open($Installer.path, 'Open', 'Read', 'Read') } catch { return $null }
    $sha = [Security.Cryptography.SHA256]::Create()
    $sum = ([BitConverter]::ToString($sha.ComputeHash($file)) -replace '-').ToLowerInvariant()
    if ($sum -eq $Installer.sha256) { return $file }
    $file.Dispose()
    return $null
}

# Runs the installer of the order; false when there is nothing new to wait for.
function Install([object]$Order) {
    if (-not $Order.installer) { return $true }
    $file = Open-Installer $Order.installer
    if (-not $file) {
        Remove-Change 'the installer is not the file that was kept'
        Say $Order $Order.words.changedFile
        return $false
    }
    try {
        Write-Log "installing $($Order.installer.path)"
        $setup = Start-Process -FilePath $Order.installer.path -ArgumentList '--updated', '--force-run' -PassThru
        $null = $setup.Handle # else Windows forgets the exit code
        $setup.WaitForExit()
        Write-Log "the installer ended with $($setup.ExitCode)"
    }
    catch {
        Write-Log "the installer could not be started: $_"
        Remove-Change 'no installer ran'
        return $false
    }
    finally { $file.Dispose() }
    if ($setup.ExitCode -ne 0 -and (Test-Path -LiteralPath $Order.program)) {
        Remove-Change 'the installer was cancelled'
        return $false
    }
    return $true
}

# True once Drey reported that it is up.
function Wait-Report([object]$Order, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $Order.report) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

# Installs, starts Drey and waits for its report; asks until there is one, or the owner decides.
function Invoke-Order([object]$Order) {
    if (-not (Install $Order)) {
        Start-Drey $Order
        return
    }
    Start-Sleep -Milliseconds 1500 # the installer starts Drey itself
    if ((Get-Drey $Order.program).Count -eq 0) { Start-Drey $Order }
    while (-not (Wait-Report $Order $ReportSeconds)) {
        $words = $Order.words
        $buttons = @($(if ($words.backTo) { $words.backTo }), $words.wait, $words.showLog) | Where-Object { $_ }
        Write-Log 'no report came'
        do {
            $place = Show-Box $words.title $words.notStarted $words.notStartedText $buttons $Order.report $Order.program
            $said = if ($place -ge 0) { $buttons[$place] } else { $words.wait }
            Write-Log "answered: $said"
            if ($said -eq $words.showLog -and (Test-Path -LiteralPath $Order.log)) { Start-Process notepad.exe -ArgumentList "`"$($Order.log)`"" }
        } while ($said -eq $words.showLog)
        if ($words.backTo -and $said -eq $words.backTo) {
            Invoke-Back
            return
        }
    }
    Write-Log 'Drey is up'
    Remove-Item -LiteralPath $Order.report -Force -ErrorAction SilentlyContinue
}

# Closes Drey as its own window would; one without a window did not start and is ended. False: it is still open.
function Close-Drey([string]$Program) {
    $deadline = (Get-Date).AddSeconds($CloseSeconds)
    $alive = Get-Date
    foreach ($process in Get-Drey $Program) { $process.CloseMainWindow() | Out-Null }
    while (($open = Get-Drey $Program).Count -gt 0) {
        if (@($open | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Responding }).Count -gt 0) {
            $alive = Get-Date
            if ($alive -gt $deadline) { return $false }
        }
        elseif ((Get-Date) -gt $alive.AddSeconds($EndSeconds)) {
            Write-Log 'Drey has no window that answers and is ended'
            $open | Stop-Process -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Milliseconds 300
    }
    return $true
}

# The service of the version that goes hands its work over and leaves. True when it had to be ended.
function Stop-Service([string]$Program) {
    $lock = Read-Json (Join-Path $serviceHome 'service.lock')
    $process = if ($lock) { Get-Process -Id ([int]$lock.pid) -ErrorAction SilentlyContinue }
    if (-not $process -or -not $process.Path) { return $false }
    $own = @((Join-Path $serviceHome 'runtime'), (Split-Path -Parent $Program)) | Where-Object { $process.Path.StartsWith($_.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) }
    if (-not $own) { return $false }
    $deadline = (Get-Date).AddSeconds($ServiceSeconds)
    $agreed = $false
    while (-not $process.HasExited -and (Get-Date) -lt $deadline) {
        if (-not $agreed) {
            try {
                Invoke-WebRequest -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$([int]$lock.port)/shutdown" -Headers @{ Authorization = "Bearer $($lock.token)" } `
                    -ContentType 'application/json' -Body '{"handover":true,"reason":"newer-build"}' -TimeoutSec ([Math]::Max(1, [Math]::Min(20, $ServiceSeconds))) | Out-Null
                $agreed = $true
            }
            catch { Start-Sleep -Milliseconds 1000 }
        }
        Start-Sleep -Milliseconds 250
    }
    if ($process.HasExited) { return $false }
    Write-Log 'Drey Service did not leave and is ended'
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    return $true
}

# Goes back. Until the change is written nothing is changed.
function Invoke-Back {
    $order = Read-Json (Join-Path $versions 'way-back.json')
    if ($order.installer) {
        $file = Open-Installer $order.installer
        if (-not $file) {
            Say $order $order.words.changedFile
            return
        }
        $file.Dispose()
    }
    if (-not (Close-Drey $order.program)) {
        Say $order $order.words.stillOpen
        return
    }
    $cutOff = Stop-Service $order.program
    Remove-Item -LiteralPath $order.report -Force -ErrorAction SilentlyContinue
    $text = $order.change | ConvertTo-Json -Depth 12
    $temporary = "$changeFile.$PID.tmp"
    [IO.File]::WriteAllText($temporary, $text.Insert(1, "`"format`": 1,"), (New-Object Text.UTF8Encoding $false))
    Move-Item -LiteralPath $temporary -Destination $changeFile -Force
    Write-Log "going back to $($order.change.to.label)"
    if ($cutOff) { Say $order $order.words.title $order.words.cutOff }
    Invoke-Order $order
}

# Only one helper is at work, and Drey can see that there is one: nobody else can open this file meanwhile.
$lockFile = Join-Path $versions 'helper.lock'
try { $only = [IO.File]::Open($lockFile, 'OpenOrCreate', 'ReadWrite', 'None') }
catch {
    $order = Read-Json (Join-Path $versions 'way-back.json')
    if ($Back -and $order) { Say $order $order.words.underway }
    exit 3
}
try {
    if ($Change) {
        $order = Read-Json (Join-Path $versions 'order.json')
        $gone = if ($Drey -gt 0) { Get-Process -Id $Drey -ErrorAction SilentlyContinue }
        if ($gone -and -not $gone.WaitForExit($LeaveSeconds * 1000)) {
            Remove-Change 'Drey did not end'
            exit 1
        }
        $waiting = Read-Json $changeFile
        if (-not $order -or -not $waiting -or $waiting.id -ne $order.change.id) {
            Write-Log 'there is no change any more'
            exit 0
        }
        Invoke-Order $order
    }
    elseif ($Back) {
        $order = Read-Json (Join-Path $versions 'way-back.json')
        if (-not $order) { exit 1 }
        if (-not $order.change) {
            Start-Drey $order
            exit 0
        }
        $names = (Read-Json (Join-Path $versions 'changed-settings.json')).text
        $text = $order.words.questionText.Replace('%CHANGED%', $(if ($names) { $names } else { $order.words.unknown }))
        if ((Show-Box $order.words.title $order.words.question $text @($order.words.goBack, $order.words.cancel) '' $order.program) -eq 0) { Invoke-Back }
    }
}
catch {
    Write-Log "failed: $_ $($_.ScriptStackTrace)"
    exit 1
}
finally { $only.Dispose() }
