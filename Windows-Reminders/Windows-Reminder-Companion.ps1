# Star Calendar local Windows reminder companion.
# Runs only in the signed-in user's session; no admin rights or network access.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$firstInstance = $false
$mutex = [System.Threading.Mutex]::new($true, 'Local\StarCalendarWindowsReminderCompanion', [ref]$firstInstance)
if (-not $firstInstance) {
    [System.Windows.Forms.MessageBox]::Show('Star Calendar reminders are already running. Look for the reminder icon in the taskbar notification area.', 'Star Calendar') | Out-Null
    $mutex.Dispose()
    exit
}
$script:root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'StarCalendarReminder'
[IO.Directory]::CreateDirectory($script:root) | Out-Null
$script:settingsFile = Join-Path $script:root 'settings.json'
$script:snapshotFile = Join-Path $script:root 'schedule.json'
$script:historyFile = Join-Path $script:root 'history.json'
$script:schedule = @()
$script:fired = @{}
$script:lastStamp = ''
$script:lastAlert = 0L
$script:syncStatus = 'Waiting for a reminder schedule.'
$script:sourceFile = Join-Path (Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads') 'Star-Calendar-Windows-Reminders.json'
$script:sound = $false
$script:startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Star Calendar Reminders.lnk'
$script:self = $PSCommandPath

function Read-JsonFile([string]$Path) {
    if ((Get-Item -LiteralPath $Path).Length -gt 10MB) { throw 'Schedule file is too large.' }
    return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}
function Write-JsonFile([string]$Path, $Value) {
    $fullPath = [IO.Path]::GetFullPath($Path)
    $json = ConvertTo-Json -InputObject $Value -Depth 12 -Compress
    $nonce = [Guid]::NewGuid().ToString('N')
    $tmp = $fullPath + '.' + $nonce + '.tmp'
    $backup = $fullPath + '.' + $nonce + '.bak'
    try {
        [IO.File]::WriteAllText($tmp, $json, ([System.Text.UTF8Encoding]::new($false)))
        if ([IO.File]::Exists($fullPath)) {
            # Windows PowerShell can marshal a null backup path as an illegal
            # empty path. Use a real backup filename instead.
            try { [IO.File]::Replace($tmp, $fullPath, $backup) }
            catch {
                # Some filesystems do not support atomic Replace. The temp
                # file is complete, so copy over the destination if necessary.
                if (-not [IO.File]::Exists($tmp)) { throw }
                [IO.File]::Copy($tmp, $fullPath, $true)
            }
        } else { [IO.File]::Move($tmp, $fullPath) }
    } finally {
        foreach ($scratch in @($tmp, $backup)) {
            try { if ([IO.File]::Exists($scratch)) { [IO.File]::Delete($scratch) } } catch {}
        }
    }
}
function Save-Settings {
    Write-JsonFile $script:settingsFile @{sourceFile=$script:sourceFile; sound=$script:sound}
}
function Save-History {
    $entries = @($script:fired.Keys | ForEach-Object { @{id=$_; deliveredMs=$script:fired[$_]} })
    Write-JsonFile $script:historyFile @{entries=$entries}
}
function Get-ValidatedSchedule($payload) {
    if ($null -eq $payload -or $payload.format -ne 'star-calendar-windows-reminders' -or $payload.version -ne 1 -or $null -eq $payload.PSObject.Properties['events']) {
        throw 'Choose a Star Calendar Windows reminder schedule JSON file.'
    }
    $out = New-Object 'System.Collections.Generic.List[object]'
    $seen = @{}
    foreach ($e in @($payload.events)) {
        if ($null -eq $e) { continue }
        if ($e.id -isnot [string] -or $e.id.Length -lt 1 -or $e.id.Length -gt 1000 -or $e.title -isnot [string]) { throw 'Invalid reminder entry.' }
        if ($seen.ContainsKey($e.id)) { continue }
        $start = [double]$e.startMs
        $due = [double]$e.dueMs
        if ([double]::IsNaN($start) -or [double]::IsNaN($due) -or [double]::IsInfinity($start) -or [double]::IsInfinity($due) -or $start -lt 0 -or $start -gt 253402300799999 -or $due -gt $start -or $start - $due -gt 604800000 -or $start -ne [math]::Floor($start) -or $due -ne [math]::Floor($due)) { throw 'Invalid reminder time.' }
        $title = $e.title.Replace([char]0,[char]32).Trim()
        if ($title.Length -gt 150) { $title = $title.Substring(0,150) }
        if (-not $title) { $title = 'Calendar event' }
        $out.Add([pscustomobject]@{ id=$e.id; title=$title; startMs=[long]$start; dueMs=[long]$due; allDay=($e.allDay -eq $true) })
        $seen[$e.id] = $true
    }
    return $out.ToArray()
}
function Refresh-Schedule([switch]$Force) {
    if (-not [IO.File]::Exists($script:sourceFile)) {
        $script:syncStatus = 'Schedule file not found. Last imported schedule is retained.'
        return
    }
    $file = Get-Item -LiteralPath $script:sourceFile
    $stamp = "$($file.LastWriteTimeUtc.Ticks):$($file.Length)"
    if (-not $Force -and $stamp -eq $script:lastStamp) { return }
    try {
        $payload = Read-JsonFile $script:sourceFile
        $validated = @(Get-ValidatedSchedule $payload)
        # Activate a successfully parsed schedule even if its local cache
        # cannot be persisted. A cache write must not discard valid reminders.
        $script:schedule = $validated
        $script:lastStamp = $stamp
        $live = @{}
        foreach ($e in $validated) { $live[$e.id] = $true }
        foreach ($id in @($script:fired.Keys)) {
            if (-not $live.ContainsKey($id)) { $script:fired.Remove($id) }
        }
        $script:syncStatus = 'Schedule synced at ' + (Get-Date -Format 'g') + ' (' + $validated.Count + ' reminders).'
        $cacheWarnings = @()
        try { Write-JsonFile $script:snapshotFile @{format='star-calendar-windows-reminders';version=1;events=$validated} }
        catch { $cacheWarnings += 'Could not save a cached copy: ' + $_.Exception.Message }
        try { Save-History }
        catch { $cacheWarnings += 'Could not save notification history: ' + $_.Exception.Message }
        if ($cacheWarnings.Count -gt 0) {
            $script:syncStatus += ' Active for this session. ' + ($cacheWarnings -join ' ')
        }
    } catch {
        $script:syncStatus = 'Could not read the latest file. Previous schedule retained. ' + $_.Exception.Message
        if ($Force) { throw }
    }
}
function Show-Notice([string]$Title,[string]$Body) {
    if ($Title.Length -gt 63) { $Title = $Title.Substring(0,60) + '...' }
    if ($Body.Length -gt 245) { $Body = $Body.Substring(0,242) + '...' }
    $script:tray.ShowBalloonTip(10000,$Title,$Body,[System.Windows.Forms.ToolTipIcon]::Info)
    if ($script:sound) { [System.Media.SystemSounds]::Asterisk.Play() }
}
function Check-Reminders {
    Refresh-Schedule
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    # Separate simultaneous reminders instead of replacing one balloon immediately.
    if ($now - $script:lastAlert -lt 8000) { return }
    $due = @($script:schedule | Where-Object {
        -not $script:fired.ContainsKey($_.id) -and $now -ge $_.dueMs -and $now -le ($_.startMs + 300000)
    } | Sort-Object dueMs)
    if ($due.Count -eq 0) { return }
    $e = $due[0]
    $minutes = [math]::Ceiling(($e.startMs - $now) / 60000)
    $time = [DateTimeOffset]::FromUnixTimeMilliseconds($e.startMs).LocalDateTime.ToString('t')
    if ($e.allDay) { $message = "All-day event reminder ($time)." }
    elseif ($minutes -gt 1) { $message = "Starts in $minutes minutes ($time)." }
    elseif ($minutes -eq 1) { $message = "Starts in less than a minute ($time)." }
    elseif ($now - $e.startMs -lt 60000) { $message = "Starts now ($time)." }
    else { $message = "Started at $time." }
    Show-Notice 'Star Calendar reminder' ($e.title + [Environment]::NewLine + $message)
    $script:fired[$e.id] = $now
    $script:lastAlert = $now
    try { Save-History } catch { $script:syncStatus += ' Notification was sent, but its history could not be saved.' }
}
function Set-Startup([bool]$Enable) {
    if ($Enable) {
        $shell = New-Object -ComObject WScript.Shell
        $link = $shell.CreateShortcut($script:startupLink)
        $link.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $link.Arguments = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $script:self + '"'
        $link.WorkingDirectory = Split-Path -Parent $script:self
        $link.Description = 'Star Calendar local reminder companion'
        $link.Save()
        [Runtime.InteropServices.Marshal]::ReleaseComObject($link) | Out-Null
        [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null
    } else {
        if (Test-Path -LiteralPath $script:startupLink) { Remove-Item -LiteralPath $script:startupLink }
    }
}
try {
    if (Test-Path -LiteralPath $script:settingsFile) {
        $config = Read-JsonFile $script:settingsFile
        if ($config.sourceFile -is [string] -and $config.sourceFile) { $script:sourceFile = $config.sourceFile }
        $script:sound = $config.sound -eq $true
    }
    if (Test-Path -LiteralPath $script:historyFile) {
        $history = Read-JsonFile $script:historyFile
        foreach ($entry in @($history.entries)) { if ($entry.id) { $script:fired[[string]$entry.id] = [long]$entry.deliveredMs } }
    }
    if (Test-Path -LiteralPath $script:snapshotFile) {
        $script:schedule = @(Get-ValidatedSchedule (Read-JsonFile $script:snapshotFile))
    }
} catch { $script:syncStatus = 'Could not load prior settings; choose a schedule file again.' }

$script:tray = New-Object System.Windows.Forms.NotifyIcon
$script:tray.Icon = [System.Drawing.SystemIcons]::Information
$script:tray.Text = 'Star Calendar Reminders'
$script:tray.Visible = $true
$script:context = New-Object System.Windows.Forms.ApplicationContext
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$heading = $menu.Items.Add('Star Calendar Reminders'); $heading.Enabled = $false
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$choose = $menu.Items.Add('Watch / import schedule file...')
$show = $menu.Items.Add('View status and upcoming reminders')
$test = $menu.Items.Add('Send test Windows notification')
$soundItem = $menu.Items.Add('Play sound'); $soundItem.CheckOnClick = $true; $soundItem.Checked = $script:sound
$startup = $menu.Items.Add('Start with Windows'); $startup.Checked = [IO.File]::Exists($script:startupLink)
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$exitItem = $menu.Items.Add('Exit companion')
$script:tray.ContextMenuStrip = $menu

$choose.Add_Click({
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = 'Choose the calendar Windows reminder schedule'
    $dialog.Filter = 'Reminder schedule JSON (*.json)|*.json'
    $dialog.CheckFileExists = $true
    $dialog.Multiselect = $false
    if ([IO.File]::Exists($script:sourceFile)) { $dialog.FileName = $script:sourceFile }
    else { $dialog.InitialDirectory = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads' }
    try {
        if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
            # Validate before replacing the current watched file.
            $null = @(Get-ValidatedSchedule (Read-JsonFile $dialog.FileName))
            $script:sourceFile = $dialog.FileName
            $script:lastStamp = ''
            Refresh-Schedule -Force
            Save-Settings
            [System.Windows.Forms.MessageBox]::Show($script:syncStatus,'Star Calendar') | Out-Null
        }
    } catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'Could not import schedule') | Out-Null }
    finally { $dialog.Dispose() }
})
function Show-Status {
    try { Refresh-Schedule } catch {}
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $next = @($script:schedule | Where-Object { -not $script:fired.ContainsKey($_.id) -and $_.startMs + 300000 -ge $now } | Sort-Object dueMs | Select-Object -First 8)
    $description = @('Running in the Windows notification area. The website can be closed.','', $script:syncStatus, '', ('Watching: ' + $script:sourceFile), '', 'Upcoming reminders:')
    if ($next.Count -eq 0) { $description += 'None scheduled. Verify that the imported schedule contains future timed events with reminders enabled.' }
    foreach ($e in $next) { $description += ($e.title + ' - ' + [DateTimeOffset]::FromUnixTimeMilliseconds($e.dueMs).LocalDateTime.ToString('g')) }
    $description += @('', 'Windows notifications and Do Not Disturb settings affect delivery. The companion must be running while the computer is awake.')
    [System.Windows.Forms.MessageBox]::Show(($description -join [Environment]::NewLine),'Star Calendar Reminders') | Out-Null
}
$show.Add_Click({ Show-Status })
$script:tray.Add_DoubleClick({ Show-Status })
$test.Add_Click({ Show-Notice 'Star Calendar test' 'Your meeting starts in 30 minutes. Windows reminders are running.' })
$soundItem.Add_Click({ try { $script:sound = $soundItem.Checked; Save-Settings } catch {} })
$startup.Add_Click({
    try { Set-Startup (-not $startup.Checked); $startup.Checked = [IO.File]::Exists($script:startupLink) }
    catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'Could not change startup') | Out-Null }
})
$exitItem.Add_Click({ $script:timer.Stop(); $script:context.ExitThread() })
$script:timer = New-Object System.Windows.Forms.Timer
$script:timer.Interval = 2500
$script:timer.Add_Tick({ try { Check-Reminders } catch { $script:syncStatus = 'Reminder check error: ' + $_.Exception.Message } })
try {
    Refresh-Schedule
    $script:timer.Start()
    Show-Notice 'Star Calendar is running' 'Right-click the tray icon to choose a schedule or test Windows notifications.'
    [System.Windows.Forms.Application]::Run($script:context)
} finally {
    $script:timer.Stop()
    $script:timer.Dispose()
    $script:tray.Visible = $false
    $script:tray.Dispose()
    $menu.Dispose()
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
