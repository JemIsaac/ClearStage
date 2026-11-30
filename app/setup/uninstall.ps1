# ClearStage uninstaller
# Run from "Uninstall ClearStage.bat" or from Windows Settings > Apps.
# Asks whether to remove just the app (keeping playlists, library and media) or EVERYTHING
# ClearStage has put on this PC, and offers to save a backup copy to the Desktop first.
# The shared sync folder and the ClearStage folder you installed from are never touched.

$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# A hidden always-on-top owner keeps the questions in front of other windows.
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.WindowState = 'Minimized'; $owner.Opacity = 0
$owner.Show(); $owner.Hide()
# BP_INSTANCE=test removes only the separate test copy ("ClearStage Test")
$Test       = ($env:BP_INSTANCE -eq 'test')
$AppName    = if ($Test) { 'ClearStage Test' } else { 'ClearStage' }
function Ask($text, $buttons = 'YesNo', $icon = 'Question') { [System.Windows.Forms.MessageBox]::Show($owner, $text, 'Uninstall ' + $AppName, $buttons, $icon) }

$InstallDir = Join-Path $env:LOCALAPPDATA ('Programs\' + $AppName)
$LocalDir   = if ($Test) { Join-Path $env:LOCALAPPDATA 'ClearStage Test (nothing)' } else { Join-Path $env:LOCALAPPDATA 'ClearStage' }   # runtime download cache (shared, so the test copy leaves it)
$UserData   = Join-Path $env:APPDATA $AppName                        # playlists, library, media, settings, backups
$Desktop    = [Environment]::GetFolderPath('Desktop')
$Links      = @((Join-Path $Desktop ($AppName + '.lnk')), (Join-Path ([Environment]::GetFolderPath('Programs')) ($AppName + '.lnk')))
$RegKey     = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\' + $(if ($Test) { 'ClearStage-Test' } else { 'ClearStage' })

# Content folders. A custom data / backup folder chosen in Settings is included only if it really
# holds ClearStage content, and never if it's the shared sync folder.
$settings = $null
try { $settings = Get-Content (Join-Path $UserData 'settings.json') -Raw | ConvertFrom-Json } catch {}
$extra = @()
foreach ($p in @($settings.dataDir, $settings.backupDir)) {
    if (-not $p) { continue }
    if (-not (Test-Path -LiteralPath $p)) { continue }
    if ($p -like "$UserData*") { continue }                 # already inside the main folder
    if ($p -match 'ClearStage-Sync') { continue }      # shared with other PCs: leave it
    $isData = (Test-Path -LiteralPath (Join-Path $p 'library.json')) -or ($p -eq $settings.backupDir -and (Get-ChildItem -LiteralPath $p -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'settings.json') }))
    if ($isData) { $extra += $p }
}
$dataDir = if ($settings.dataDir -and (Test-Path -LiteralPath $settings.dataDir)) { $settings.dataDir } else { Join-Path $UserData 'Data' }

function SizeOf($p) { try { [math]::Round(((Get-ChildItem -LiteralPath $p -Recurse -File -Force | Measure-Object Length -Sum).Sum) / 1MB) } catch { 0 } }
$contentMB = (SizeOf $UserData) + (($extra | ForEach-Object { SizeOf $_ }) | Measure-Object -Sum).Sum

# ---- Question 1: app only, or everything? ----
$q = "How much do you want to remove?`n`n" +
     "YES  -  Remove EVERYTHING: the app, plus all playlists, library, media, settings, backups and logs on this PC (about $contentMB MB).`n`n" +
     "NO  -  Remove the app only. Your playlists, library and media stay, so they're back if you install it again.`n`n" +
     "CANCEL  -  Don't uninstall."
$mode = Ask $q 'YesNoCancel' 'Question'
if ($mode -eq 'Cancel') { exit 0 }
$everything = ($mode -eq 'Yes')

# ---- Question 2 (everything): really? and keep a copy? ----
$backupTo = $null
if ($everything) {
    $where = "  $UserData" + (($extra | ForEach-Object { "`n  $_" }) -join '')
    $q2 = "This permanently deletes all ClearStage content on this PC:`n`n$where`n`nIt can't be undone.`n`n" +
          "Save a backup copy to your Desktop first?`n`nYES  -  save a copy, then delete everything`nNO  -  delete without a copy`nCANCEL  -  stop, delete nothing"
    $b = Ask $q2 'YesNoCancel' 'Warning'
    if ($b -eq 'Cancel') { exit 0 }
    if ($b -eq 'Yes') { $backupTo = Join-Path $Desktop ($AppName + ' backup ' + (Get-Date -Format 'yyyy-MM-dd HH.mm')) }
}

# ---- Do it ----
Get-Process -Name $AppName | Stop-Process -Force
Start-Sleep -Milliseconds 900
$problems = @()

if ($backupTo) {
    try {
        New-Item -ItemType Directory -Force -Path $backupTo | Out-Null
        if (Test-Path -LiteralPath $dataDir) { Copy-Item -LiteralPath $dataDir -Destination (Join-Path $backupTo 'Data') -Recurse -Force -ErrorAction Stop }
        $sf = Join-Path $UserData 'settings.json'; if (Test-Path -LiteralPath $sf) { Copy-Item -LiteralPath $sf -Destination $backupTo -Force }
        Set-Content -LiteralPath (Join-Path $backupTo 'READ ME.txt') -Value ("ClearStage backup made when it was uninstalled on " + (Get-Date) + ".`r`n`r`nTo get everything back: install ClearStage, close it, then copy the 'Data' folder and settings.json from here into:`r`n  $UserData`r`n(replace what's there), and open ClearStage again.")
        Remove-Item -LiteralPath (Join-Path $backupTo 'Data\thumbs') -Recurse -Force; Remove-Item -LiteralPath (Join-Path $backupTo 'Data\tmp') -Recurse -Force
    } catch {
        $r = Ask ("The backup copy couldn't be finished:`n$($_.Exception.Message)`n`nDelete everything anyway?") 'YesNo' 'Warning'
        if ($r -ne 'Yes') { $owner.Close(); exit 0 }
        $backupTo = $null
    }
}

# Shortcuts and the Settings > Apps entry
foreach ($l in $Links) { Remove-Item -LiteralPath $l -Force }
Remove-Item -Path $RegKey -Recurse -Force

# Runtime download cache (always - it's only a copy of the app engine)
Remove-Item -LiteralPath $LocalDir -Recurse -Force

if ($everything) {
    foreach ($p in @($UserData) + $extra) {
        Remove-Item -LiteralPath $p -Recurse -Force
        if (Test-Path -LiteralPath $p) { Start-Sleep -Seconds 1; Remove-Item -LiteralPath $p -Recurse -Force }
        if (Test-Path -LiteralPath $p) { $problems += $p }
    }
    # Windows Firewall rules for the phone remote (only if they exist; needs an administrator)
    $rules = @(Get-NetFirewallRule -DisplayName 'ClearStage Remote*') + @(Get-NetFirewallApplicationFilter -Program (Join-Path $InstallDir ($AppName + '.exe')) | Get-NetFirewallRule)
    $rules = @($rules | Where-Object { $_ })
    if ($rules.Count) {
        $cmd = "Remove-NetFirewallRule -DisplayName 'ClearStage Remote*' -ErrorAction SilentlyContinue; Get-NetFirewallApplicationFilter -Program '" + ((Join-Path $InstallDir ($AppName + '.exe')) -replace "'", "''") + "' | Get-NetFirewallRule | Remove-NetFirewallRule -ErrorAction SilentlyContinue"
        $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
        try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-EncodedCommand', $enc -ErrorAction Stop }
        catch { $problems += 'Windows Firewall rules for the phone remote (an administrator needs to approve removing them)' }
    }
}

# The app folder. If this script is running from inside it (Settings > Apps), remove it once we've exited.
$self = if ($PSCommandPath) { $PSCommandPath } else { '' }
if ($self -and $self -like "$InstallDir*") {
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c timeout /t 2 /nobreak >nul & rd /s /q `"$InstallDir`"" -WindowStyle Hidden
} else {
    Remove-Item -LiteralPath $InstallDir -Recurse -Force
    if (Test-Path -LiteralPath $InstallDir) { Start-Process -FilePath 'cmd.exe' -ArgumentList "/c timeout /t 2 /nobreak >nul & rd /s /q `"$InstallDir`"" -WindowStyle Hidden }
}

# ---- Done ----
$msg = if ($everything) { "ClearStage and all of its content have been removed from this PC." } else { "ClearStage has been removed. Your playlists, library and media are still on this PC for next time." }
if ($backupTo) { $msg += "`n`nA backup copy is on your Desktop:`n$backupTo" }
if ($problems.Count) { $msg += "`n`nThese couldn't be removed (close any open files and try again):`n  " + ($problems -join "`n  ") }
$msg += "`n`nThe ClearStage folder you installed from (with the installer) is left as it is - delete it yourself if you don't need it."
Ask $msg 'OK' 'Information' | Out-Null
$owner.Close()
exit 0
