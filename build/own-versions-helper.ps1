# Brings a version of the owner's own in, or the last one that worked back (ADR-0165). It lies outside the installation
# folder, in the home of Drey Service, and uses only what Windows has, so it works when Drey does not start.
#
#   -Change   Drey started it and ends now: it waits for that, runs the installer, starts Drey, and waits for the report
#             that Drey is up. Without a report it asks. It never goes back unasked.
#   -Back     The owner chose the entry in the Start menu: it asks, and goes back. When the version that runs is the one
#             that worked, it starts it, and offers to install it again when that does not help.
#
# What it does and every word it says stands in change.json or way-back.json, which Drey wrote; to go back it makes the
# second the first. Of the plugins and the settings Drey itself takes care when it starts and finds change.json.
#
# What cannot be read is unknown: then it says so and changes nothing. Whatever happens, it never ends without a word
# when the owner started it.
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
    [int]$ServiceSeconds = 60,
    [string]$Editor = 'notepad.exe'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$versions = $PSScriptRoot
$serviceHome = Split-Path -Parent $versions
$changeFile = Join-Path $versions 'change.json'
$wayBackFile = Join-Path $versions 'way-back.json'
# A Drey that is up writes it as long as a helper is at work.
$reportFile = Join-Path $versions 'up.json'

# Where the rules of the computer allow only the simplest commands there is no box and no lock: a text says so instead.
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    if ($Back) {
        $words = (Get-Content -LiteralPath $wayBackFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue | ConvertFrom-Json).words
        $note = Join-Path $env:TEMP 'drey-way-back.txt'
        Set-Content -LiteralPath $note -Encoding UTF8 -Value $(if ($words.mayNotRun) { $words.mayNotRun } else { 'The rules of this computer do not let Drey go back. Nothing was changed.' })
        Start-Process -FilePath $Editor -ArgumentList "`"$note`""
    }
    exit 4
}
. (Join-Path $versions 'own-versions-box.ps1')

function Write-Log([string]$Message) {
    try { Add-Content -LiteralPath (Join-Path $versions 'helper.log') -Encoding UTF8 -Value "$((Get-Date).ToString('s')) $Message" } catch { }
}

# Nothing only when there is no such file. One that another program holds is tried for a while.
function Read-Json([string]$File) {
    for ($try = 0; $true; $try++) {
        try { return [IO.File]::ReadAllText($File) | ConvertFrom-Json }
        catch {
            if (-not (Test-Path -LiteralPath $File)) { return $null }
            if ($try -ge 10) { Write-Log "$_"; throw "$File cannot be read." }
            Start-Sleep -Milliseconds 200
        }
    }
}

function Say([object]$Order, [string]$Heading, [string]$Text = '') {
    Write-Log "said: $Heading $Text"
    Show-Box $Order.words.title $Heading $Text @($Order.words.close) '' $Order.program | Out-Null
}

# Tells what went wrong; also without an order, whose words could not be read then.
function Say-Failure([Exception]$Why, [object]$Order) {
    $heading = if ($Order.words.failed) { $Order.words.failed } else { 'The change of versions is not finished' }
    $close = if ($Order.words.close) { $Order.words.close } else { 'Close' }
    Show-Box 'Drey' $heading $Why.GetBaseException().Message @($close) '' "$($Order.program)" | Out-Null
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

# Opens the installer so that nobody can write to it, and answers it only when it is the file that was kept. Fails when
# the file is there and cannot be read.
function Open-Installer([object]$Installer) {
    for ($try = 0; $true; $try++) {
        try { $file = [IO.File]::Open($Installer.path, 'Open', 'Read', 'Read'); break }
        catch {
            if (-not (Test-Path -LiteralPath $Installer.path)) { return $null }
            if ($try -ge 10) { Write-Log "$_"; throw "$($Installer.path) cannot be read." }
            Start-Sleep -Milliseconds 200
        }
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    $sum = ([BitConverter]::ToString($sha.ComputeHash($file)) -replace '-').ToLowerInvariant()
    if ($sum -eq $Installer.sha256) { return $file }
    $file.Dispose()
    return $null
}

# Whether a kept package is the one Drey noted: the sum over the names and the bytes of its files (sha256OfFiles).
function Test-Package([object]$Package) {
    $sha = [Security.Cryptography.SHA256]::Create()
    foreach ($name in $Package.files) {
        $file = Join-Path $Package.path $name
        if (-not (Test-Path -LiteralPath $file)) { return $false }
        $bytes = [IO.File]::ReadAllBytes($file)
        $title = [Text.Encoding]::UTF8.GetBytes("$name`0$($bytes.Length)`0")
        $sha.TransformBlock($title, 0, $title.Length, $null, 0) | Out-Null
        $sha.TransformBlock($bytes, 0, $bytes.Length, $null, 0) | Out-Null
    }
    $sha.TransformFinalBlock([byte[]]@(), 0, 0) | Out-Null
    return ([BitConverter]::ToString($sha.Hash) -replace '-').ToLowerInvariant() -eq $Package.sha256
}

# Runs the installer of the order; false when there is nothing new to wait for.
function Install([object]$Order) {
    Remove-Item -LiteralPath $reportFile -Force -ErrorAction SilentlyContinue # an older one says nothing of the Drey that comes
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
        Say-Failure $_.Exception $Order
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
function Wait-Report([int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $reportFile) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

# True once Drey shows a window: without a change it writes no report.
function Wait-Window([object]$Order, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (@(Get-Drey $Order.program | Where-Object { $_.MainWindowHandle -ne 0 }).Count -gt 0) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

# The program is gone or does not start, so waiting leads nowhere. Answers what the owner wants: 'install', 'back' or 'close'. -BrokeOff: an
# installer of this change was seen to leave nothing.
function Request-Program([object]$Order, [switch]$BrokeOff) {
    $words = $Order.words
    $gone = -not (Test-Path -LiteralPath $Order.program)
    $answers = @()
    if ($Order.installer) { $answers += 'install' }
    if ($words.backTo) { $answers += 'back' }
    $answers += 'close'
    $names = @{ install = $words.installAgain; back = $words.backTo; close = $words.close }
    Write-Log $(if ($gone) { 'the program is gone' } else { 'Drey shows no window' })
    $heading = if ($gone) { $words.gone } else { $words.notStarted }
    $text = if (-not $gone) { $words.notStartedText } elseif ($BrokeOff) { $words.brokeOff } elseif ($Order.installer) { $words.goneText } else { $words.goneNoInstaller }
    $place = Show-Box $words.title $heading $text @($answers | ForEach-Object { $names[$_] }) '' ''
    $said = if ($place -ge 0) { $answers[$place] } else { 'close' }
    Write-Log "answered: $said"
    return $said
}

# Installs, starts Drey and waits for its report; asks until there is one, or the owner decides.
function Invoke-Order([object]$Order) {
    $installed = Install $Order
    while (-not (Test-Path -LiteralPath $Order.program)) {
        $said = Request-Program $Order -BrokeOff:([bool]$Order.installer)
        if ($said -eq 'back') { Invoke-Back }
        if ($said -ne 'install') { return }
        $installed = Install $Order
    }
    if ($installed) { Start-Sleep -Milliseconds 1500 } # the installer may start Drey itself
    Start-Drey $Order # always: of two only one stays, and a process without a window says nothing
    if (-not $installed) { return }
    while (-not (Wait-Report $ReportSeconds)) {
        $words = $Order.words
        $buttons = @($(if ($words.backTo) { $words.backTo }), $words.wait, $words.showLog) | Where-Object { $_ }
        Write-Log 'no report came'
        do {
            $place = Show-Box $words.title $words.notStarted $words.notStartedText $buttons $reportFile $Order.program
            $said = if ($place -ge 0) { $buttons[$place] } else { $words.wait }
            Write-Log "answered: $said"
            if ($said -eq $words.showLog -and (Test-Path -LiteralPath $Order.log)) { Start-Process $Editor -ArgumentList "`"$($Order.log)`"" }
        } while ($said -eq $words.showLog)
        if ($words.backTo -and $said -eq $words.backTo) {
            Invoke-Back
            return
        }
    }
    Write-Log 'Drey is up'
    Remove-Item -LiteralPath $reportFile -Force -ErrorAction SilentlyContinue
}

# There is nothing to go back to: starts the version that runs, and installs it again as long as the owner wants that.
function Invoke-Same([object]$Order) {
    $again = $false
    while ($true) {
        if (Test-Path -LiteralPath $Order.program) {
            Start-Drey $Order
            if ($again -or (Wait-Window $Order $ReportSeconds)) { return }
        }
        if ((Request-Program $Order) -ne 'install') { return }
        $again = Install $Order
    }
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
    $order = Read-Json $wayBackFile
    foreach ($package in $order.packages) {
        if (-not (Test-Package $package)) {
            Say $order $order.words.changedPackage.Replace('%NAME%', $package.name)
            return
        }
    }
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
    $temporary = "$changeFile.$PID.tmp"
    Copy-Item -LiteralPath $wayBackFile -Destination $temporary -Force
    Move-Item -LiteralPath $temporary -Destination $changeFile -Force
    Write-Log "going back to $($order.change.to.label)"
    if ($cutOff) { Say $order $order.words.title $order.words.cutOff }
    Invoke-Order $order
}

# Only one helper is at work, and Drey can see that there is one: nobody else can open this file meanwhile.
$lockFile = Join-Path $versions 'helper.lock'
try { $only = [IO.File]::Open($lockFile, 'OpenOrCreate', 'ReadWrite', 'None') }
catch {
    # 32: another process has it.
    $why = $_.Exception
    $held = ($why.GetBaseException().HResult -band 0xFFFF) -eq 32
    Write-Log "not at work: $_"
    if ($Back) {
        $order = try { Read-Json $wayBackFile } catch { $null }
        if ($held -and $order) { Say $order $order.words.underway } else { Say-Failure $why $order }
    }
    exit 3
}
$failed = $false
try {
    if ($Change) {
        $gone = if ($Drey -gt 0) { Get-Process -Id $Drey -ErrorAction SilentlyContinue }
        if ($gone -and -not $gone.WaitForExit($LeaveSeconds * 1000)) {
            $order = Read-Json $changeFile
            Remove-Change 'Drey did not end'
            Say $order $order.words.stillOpen
            exit 1
        }
        $order = Read-Json $changeFile
        if (-not $order) {
            Write-Log 'there is no change any more'
            exit 0
        }
        Invoke-Order $order
    }
    elseif ($Back) {
        $order = Read-Json $wayBackFile
        if (-not $order) { throw 'Drey did not note a way back yet.' }
        if (-not $order.change) {
            Invoke-Same $order
            exit 0
        }
        $names = (Read-Json (Join-Path $versions 'changed-settings.json')).text
        $text = $order.words.questionText.Replace('%CHANGED%', $(if ($names) { $names } else { $order.words.unknown }))
        if ((Show-Box $order.words.title $order.words.question $text @($order.words.goBack, $order.words.cancel) '' $order.program) -eq 0) { Invoke-Back }
    }
}
catch {
    $why = $_.Exception
    Write-Log "failed: $_ $($_.ScriptStackTrace)"
    if (-not $order) { $order = try { Read-Json $wayBackFile } catch { $null } } # its words, and where Drey is
    Say-Failure $why $order
    $failed = $true
}
finally { $only.Dispose() }
# Drey was closed for this: it comes again, and settles what is there. Not before the lock is free.
if ($failed) {
    if ($order.program) { Start-Drey $order }
    exit 1
}
