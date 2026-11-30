# ClearStage installer
# Installs for the current user (no admin needed) into %LOCALAPPDATA%\Programs\ClearStage,
# adds Desktop + Start Menu shortcuts and an entry in Settings > Apps so it can be uninstalled.
# Your playlists and library are kept in %APPDATA%\ClearStage and are never touched.
# Set BP_QUIET=1 to update silently (used when the app updates itself as it closes).

$ErrorActionPreference = 'Stop'
$ElectronVersion = '33.2.1'
$PdfJsVersion    = '3.11.174'

# Works whether run as a file or (to get round school script policies) as a script block.
$SetupDir   = if ($PSScriptRoot) { $PSScriptRoot } else { $env:BP_SETUP }
$AppSrc     = Split-Path -Parent $SetupDir                     # ...\ClearStage\app
# BP_INSTANCE=test installs a completely separate second copy ("ClearStage Test") with its own
# data, settings and PC identity - so Shared workspaces can be tried out with two "PCs" on one computer.
$Test       = ($env:BP_INSTANCE -eq 'test')
$AppName    = if ($Test) { 'ClearStage Test' } else { 'ClearStage' }
$InstallDir = Join-Path $env:LOCALAPPDATA ('Programs\' + $AppName)
# Work inside our own AppData folder: on some school PCs %TEMP% is a short 8.3 path (C:\Users\ABCDE~1.XYZ) that PowerShell can't use.
$Work       = Join-Path $env:LOCALAPPDATA ('ClearStage\work-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$LogFile    = Join-Path $SetupDir 'install-log.txt'
$Version    = (Get-Content (Join-Path $AppSrc 'package.json') -Raw | ConvertFrom-Json).version
# Installing a downloaded update (from %LOCALAPPDATA%\ClearStage\updates) rather than from a ClearStage folder
$FromUpdate = $AppSrc.StartsWith((Join-Path $env:LOCALAPPDATA 'ClearStage\updates'), [StringComparison]::OrdinalIgnoreCase)

# Never sit inside the folder we're about to replace (Windows won't delete a folder a program is "in").
try { Set-Location -LiteralPath $env:LOCALAPPDATA; [Environment]::CurrentDirectory = $env:LOCALAPPDATA } catch {}
try { Start-Transcript -Path $LogFile -Force | Out-Null } catch {}
try { $Host.UI.RawUI.WindowTitle = 'Installing ' + $AppName } catch {}

# ---------- The installer window ----------
# A proper window (like other apps' installers) instead of a console. It runs on its own thread so it never
# freezes while files are copied; the install below just updates $Sync. BP_QUIET (update while closing) shows nothing.
$Sync = [hashtable]::Synchronized(@{ Step = 0; Sub = 0.0; Status = 'Getting ready…'; Detail = ''; Done = ''; Closed = $false; Ready = $false; Go = [bool]$env:BP_UPDATE; Desktop = $true; Test = $Test
    App = $AppName; Version = $Version; Updating = [bool]$env:BP_UPDATE; Log = $LogFile; Icon = (Join-Path $AppSrc 'assets\icon.ico'); Exe = '' })
$Gui = $null
if (-not $env:BP_QUIET -and -not $env:BP_CONSOLE) {
    try {
        $rs = [runspacefactory]::CreateRunspace(); $rs.ApartmentState = 'STA'; $rs.ThreadOptions = 'ReuseThread'; $rs.Open()
        $rs.SessionStateProxy.SetVariable('Sync', $Sync)
        $Gui = [powershell]::Create(); $Gui.Runspace = $rs
        [void]$Gui.AddScript({
            Add-Type -AssemblyName System.Windows.Forms, System.Drawing
            # Sharp text on scaled screens (125%, 150%...) instead of a blurry stretched window
            try { Add-Type -Namespace BP -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();' -ErrorAction Stop; [void][BP.Dpi]::SetProcessDPIAware() } catch {}
            [Windows.Forms.Application]::EnableVisualStyles()
            $C = { param($h) [Drawing.ColorTranslator]::FromHtml($h) }
            $font = { param($size, $style = 'Regular') New-Object Drawing.Font('Segoe UI', $size, [Drawing.FontStyle]$style) }
            $f = New-Object Windows.Forms.Form
            $f.Text = $(if ($Sync.Updating) { 'Updating ' } else { 'Installing ' }) + $Sync.App
            $f.ClientSize = New-Object Drawing.Size(560, 330); $f.FormBorderStyle = 'FixedSingle'; $f.MaximizeBox = $false
            $f.AutoScaleMode = 'None'   # laid out at 100%, then scaled once to the screen (below)
            $f.StartPosition = 'CenterScreen'; $f.BackColor = & $C '#15181f'; $f.ForeColor = [Drawing.Color]::White; $f.Font = & $font 9.5
            try { $f.Icon = New-Object Drawing.Icon($Sync.Icon) } catch {}
            # Header: icon, name, version
            $head = New-Object Windows.Forms.Panel; $head.SetBounds(0, 0, 560, 112); $head.BackColor = & $C '#0b1f3a'
            $pic = New-Object Windows.Forms.PictureBox; $pic.SetBounds(32, 24, 64, 64); $pic.SizeMode = 'Zoom'
            try { $pic.Image = (New-Object Drawing.Icon($Sync.Icon, 64, 64)).ToBitmap() } catch {}
            $title = New-Object Windows.Forms.Label; $title.SetBounds(112, 26, 420, 36); $title.Font = & $font 19 'Bold'; $title.Text = $Sync.App; $title.BackColor = $head.BackColor
            $sub = New-Object Windows.Forms.Label; $sub.SetBounds(114, 64, 420, 22); $sub.ForeColor = & $C '#9fb3d1'; $sub.BackColor = $head.BackColor
            $sub.Text = 'Version ' + $Sync.Version + '   ·   ' + $(if ($Sync.Updating) { 'Updating' } else { 'Setup' })
            $head.Controls.AddRange(@($pic, $title, $sub))
            # Body: what's happening + a slim progress bar
            $status = New-Object Windows.Forms.Label; $status.SetBounds(32, 140, 496, 28); $status.Font = & $font 12.5 'Bold'
            $detail = New-Object Windows.Forms.Label; $detail.SetBounds(32, 170, 496, 40); $detail.ForeColor = & $C '#9aa3b2'
            $track = New-Object Windows.Forms.Panel; $track.SetBounds(32, 216, 496, 8); $track.BackColor = & $C '#2a2f3a'
            $fill = New-Object Windows.Forms.Panel; $fill.SetBounds(0, 0, 0, 8); $fill.BackColor = & $C '#3b82f6'; $track.Controls.Add($fill)
            $stepl = New-Object Windows.Forms.Label; $stepl.SetBounds(32, 230, 300, 20); $stepl.ForeColor = & $C '#6b7384'; $stepl.Font = & $font 8.5
            # Footer buttons
            $line = New-Object Windows.Forms.Panel; $line.SetBounds(0, 268, 560, 1); $line.BackColor = & $C '#262b35'
            $mk = { param($text, $x, $w, $primary)
                $b = New-Object Windows.Forms.Button; $b.Text = $text; $b.SetBounds($x, 282, $w, 34); $b.FlatStyle = 'Flat'; $b.Cursor = [Windows.Forms.Cursors]::Hand
                $b.FlatAppearance.BorderSize = $(if ($primary) { 0 } else { 1 }); $b.FlatAppearance.BorderColor = & $C '#3a4150'
                $b.BackColor = $(if ($primary) { & $C '#3b82f6' } else { & $C '#1f232c' }); $b.ForeColor = [Drawing.Color]::White; $b.Visible = $false; $b }
            # Welcome page (first install / reinstall): like other installers, nothing happens until you press Install
            $chk = New-Object Windows.Forms.CheckBox; $chk.SetBounds(32, 222, 400, 24); $chk.Text = 'Add a shortcut to the desktop'; $chk.Checked = $true; $chk.ForeColor = & $C '#c9d1dc'; $chk.Visible = $false
            $btnInstall = & $mk 'Install' 316 120 $true
            $btnCancel = & $mk 'Cancel' 446 82 $false
            $btnInstall.Add_Click({ $Sync.Desktop = $chk.Checked; $chk.Visible = $false; $btnInstall.Visible = $false; $btnCancel.Visible = $false; $track.Visible = $true; $Sync.Go = $true })
            $btnCancel.Add_Click({ $f.Close() })
            $btnLog = & $mk 'Show details' 32 130 $false
            $btnClose = & $mk 'Close' 428 100 $false
            $btnOpen = & $mk ('Open ' + $Sync.App) 300 228 $true
            $btnLog.Add_Click({ try { Start-Process notepad.exe -ArgumentList ('"' + $Sync.Log + '"') } catch {} })
            $btnClose.Add_Click({ $f.Close() })
            $btnOpen.Add_Click({ try { Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $Sync.Exe + '"') } catch {}; $f.Close() })
            $f.Controls.AddRange(@($head, $status, $detail, $track, $stepl, $line, $chk, $btnInstall, $btnCancel, $btnLog, $btnClose, $btnOpen))
            # Scale the whole window for 125% / 150% / 200% screens (fonts already follow the screen scale)
            $dpi = 96; try { $g = $f.CreateGraphics(); $dpi = $g.DpiX; $g.Dispose() } catch {}
            if ($dpi -gt 96) { $f.Scale((New-Object Drawing.SizeF(($dpi / 96), ($dpi / 96)))) }
            if (-not $Sync.Go) {
                $status.Text = $(if ($Sync.Test) { 'Install a separate test copy' } else { 'Ready to install' })
                $detail.Text = $(if ($Sync.Test) { 'A fresh second copy with its own data, for trying out sharing. Your normal ClearStage isn''t changed.' } else { 'Installs just for you - no admin rights needed. If it''s already installed, your playlists, library and settings are kept.' })
                $track.Visible = $false; $chk.Visible = $true; $btnInstall.Visible = $true; $btnCancel.Visible = $true; $f.AcceptButton = $btnInstall
            }
            # Can't be closed half-way through (that would leave a broken install)
            $f.Add_FormClosing({ param($s, $e) if ($Sync.Go -and -not $Sync.Done) { $e.Cancel = $true } })
            $state = @{ shown = ''; closeAt = $null }
            $t = New-Object Windows.Forms.Timer; $t.Interval = 120
            $t.Add_Tick({
                if (-not $Sync.Go) { return }
                $status.Text = $Sync.Status; $detail.Text = $Sync.Detail
                $p = [Math]::Max([double]0, [Math]::Min([double]1, [double](($Sync.Step - 1) + $Sync.Sub) / 6)); if ($Sync.Done -eq 'ok') { $p = [double]1 }
                $full = $track.ClientSize.Width; $want = [int]($full * $p); if ($fill.Width -lt $want) { $fill.Width = [Math]::Min($want, $fill.Width + [Math]::Max(2, [int](($want - $fill.Width) / 4))) } else { $fill.Width = $want }
                if ($Sync.Step -gt 0 -and -not $Sync.Done) { $stepl.Text = 'Step ' + [Math]::Min($Sync.Step, 6) + ' of 6' }
                if ($Sync.Done -and $state.shown -ne $Sync.Done) {
                    $state.shown = $Sync.Done; $stepl.Text = ''
                    if ($Sync.Done -eq 'ok') {
                        $fill.BackColor = & $C '#22c55e'
                        if ($Sync.Updating) { $state.closeAt = (Get-Date).AddSeconds(2.5) }     # updates: reopen by themselves, window closes itself
                        else { $btnOpen.Visible = $true; $btnClose.Visible = $true; $btnOpen.Focus() }
                    } else {
                        $fill.BackColor = & $C '#ef4444'; $fill.Width = $track.ClientSize.Width; $status.ForeColor = & $C '#fca5a5'
                        $btnLog.Visible = $true; $btnClose.Visible = $true; $btnClose.Focus()
                    }
                }
                if ($state.closeAt -and (Get-Date) -ge $state.closeAt) { $state.closeAt = $null; $f.Close() }
            })
            $f.Add_Shown({ $t.Start(); $f.TopMost = $true; $f.Activate(); $f.TopMost = $false; $Sync.Ready = $true })
            [void]$f.ShowDialog()
            $Sync.Closed = $true
        })
        $GuiHandle = $Gui.BeginInvoke()
        for ($w = 0; $w -lt 50 -and -not $Sync.Ready -and -not $GuiHandle.IsCompleted; $w++) { Start-Sleep -Milliseconds 100 }
        if (-not $Sync.Ready) { $Gui = $null }   # no window possible: carry on in the console
    } catch { $Gui = $null }
}
if (-not $Gui) { $Sync.Go = $true }
# Wait for Install (or Cancel / the window being closed)
if ($Gui) { while (-not $Sync.Go -and -not $Sync.Closed -and -not $GuiHandle.IsCompleted) { Start-Sleep -Milliseconds 150 } }
if (-not $Sync.Go) { try { Stop-Transcript | Out-Null } catch {}; try { $Gui.Dispose() } catch {}; exit 0 }
function Say($text, $color = 'White') { Write-Host ''; Write-Host "  $text" -ForegroundColor $color }
function Step($n, $text, $detail = '') { Write-Host ''; Write-Host "  [$n/6] $text" -ForegroundColor Cyan; $Sync.Step = $n; $Sync.Sub = 0.0; $Sync.Status = $text; $Sync.Detail = $detail }
function Progress($fraction, $detail) { $Sync.Sub = [double]$fraction; if ($detail) { $Sync.Detail = $detail } }

function Download($url, $dest) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    # BITS first (shows progress, copes with school proxies), then a plain download.
    try {
        Import-Module BitsTransfer -ErrorAction Stop
        $job = Start-BitsTransfer -Source $url -Destination $dest -DisplayName 'ClearStage' -Description 'Downloading' -Asynchronous -ErrorAction Stop
        $stuck = 0
        while ($job.JobState -in @('Queued', 'Connecting', 'Transferring', 'TransientError')) {
            if ($job.BytesTotal -gt 0 -and $job.BytesTotal -lt [uint64]::MaxValue) { Progress ($job.BytesTransferred / $job.BytesTotal) ('Downloading… {0:N0} of {1:N0} MB' -f ($job.BytesTransferred / 1MB), ($job.BytesTotal / 1MB)) }
            if ($job.JobState -eq 'TransientError') { $stuck++; if ($stuck -gt 150) { break } } else { $stuck = 0 }
            Start-Sleep -Milliseconds 200
        }
        if ($job.JobState -eq 'Transferred') { Complete-BitsTransfer -BitsJob $job; if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 0) { return } }
        $why = $job.ErrorDescription; Remove-BitsTransfer -BitsJob $job -ErrorAction SilentlyContinue; throw ('BITS: ' + $why)
    } catch { Write-Host "    (BITS unavailable, using a direct download: $($_.Exception.Message))" -ForegroundColor DarkGray }
    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add('User-Agent', 'ClearStage-Installer')
    if ($wc.Proxy) { $wc.Proxy.Credentials = [System.Net.CredentialCache]::DefaultNetworkCredentials }
    Progress 0 'Downloading…'
    $wc.DownloadFile($url, $dest)
}

$LauncherVersion = '1.0.0.0'
function Build-Launcher($target) {
    if (Test-Path -LiteralPath $target) {
        $have = try { [Diagnostics.FileVersionInfo]::GetVersionInfo($target).FileVersion } catch { '' }
        if ($have -eq $LauncherVersion) { return }
    }
    $code = @'
using System; using System.IO; using System.Text; using System.Diagnostics; using System.Reflection; using System.Windows.Forms;
[assembly: AssemblyTitle("ClearStage Installer")]
[assembly: AssemblyDescription("Installs or updates ClearStage")]
[assembly: AssemblyProduct("ClearStage")]
[assembly: AssemblyCompany("ClearStage")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]
static class Launcher {
    [STAThread]
    static int Main() {
        Application.EnableVisualStyles();
        string exe = Application.ExecutablePath, dir = Path.GetDirectoryName(exe);
        try { File.Delete(exe + ".old"); } catch { }
        bool test = Path.GetFileNameWithoutExtension(exe).IndexOf("Test", StringComparison.OrdinalIgnoreCase) >= 0;
        string src = FindSource(dir);
        if (src == null) { MessageBox.Show("Can't find the ClearStage folder.\n\nPut this installer in the ClearStage folder (next to the 'app' folder) and run it from there.", "ClearStage", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
        string setup = Path.Combine(src, "app\\setup"), err;
        int code = Run(setup, test, "-Command \"& ([scriptblock]::Create([IO.File]::ReadAllText($env:BP_SETUP + '\\install.ps1')))\"", out err);
        if (code == 1) code = Run(setup, test, "-File \"" + Path.Combine(setup, "install.ps1") + "\"", out err);
        if (code == 1) { MessageBox.Show("The installer couldn't start on this PC.\n\n" + err + "\n\nTry 'Install ClearStage.bat' in the same folder.", "ClearStage", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
        return 0;
    }
    static string FindSource(string dir) {
        if (File.Exists(Path.Combine(dir, "app\\setup\\install.ps1"))) return dir;
        try {
            string f = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs\\ClearStage\\install-source.txt");
            string s = File.ReadAllText(f).Trim();
            if (File.Exists(Path.Combine(s, "app\\setup\\install.ps1"))) return s;
        } catch { }
        return null;
    }
    static int Run(string setup, bool test, string args, out string err) {
        ProcessStartInfo p = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden " + args);
        p.UseShellExecute = false; p.CreateNoWindow = true; p.RedirectStandardError = true;
        p.WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        p.EnvironmentVariables["BP_SETUP"] = setup;
        if (test) { p.EnvironmentVariables["BP_INSTANCE"] = "test"; p.EnvironmentVariables["BP_FRESH"] = "1"; }
        StringBuilder sb = new StringBuilder();
        try {
            Process proc = Process.Start(p);
            proc.ErrorDataReceived += delegate (object s, DataReceivedEventArgs e) { if (e.Data != null) lock (sb) sb.AppendLine(e.Data); };
            proc.BeginErrorReadLine();
            proc.WaitForExit();
            lock (sb) err = sb.ToString().Trim();
            return proc.ExitCode;
        } catch (Exception ex) { err = ex.Message; return 1; }
    }
}
'@
    $tmp = $target + '.new'
    $cp = New-Object System.CodeDom.Compiler.CompilerParameters
    [void]$cp.ReferencedAssemblies.Add('System.dll'); [void]$cp.ReferencedAssemblies.Add('System.Windows.Forms.dll')
    $cp.GenerateExecutable = $true; $cp.GenerateInMemory = $false; $cp.OutputAssembly = $tmp
    $ico = Join-Path $AppSrc 'assets\icon.ico'
    $cp.CompilerOptions = '/target:winexe /optimize' + $(if (Test-Path -LiteralPath $ico) { ' /win32icon:"' + $ico + '"' } else { '' })
    $res = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($cp, $code)
    if ($res.Errors.HasErrors) { throw (($res.Errors | Where-Object { -not $_.IsWarning } | ForEach-Object { $_.ErrorText }) -join '; ') }
    # A running .exe can't be overwritten but it can be renamed out of the way (the next run deletes the .old)
    if (Test-Path -LiteralPath $target) { try { Remove-Item -LiteralPath $target -Force -ErrorAction Stop } catch { Remove-Item -LiteralPath ($target + '.old') -Force -ErrorAction SilentlyContinue; Rename-Item -LiteralPath $target -NewName ((Split-Path -Leaf $target) + '.old') } }
    Move-Item -LiteralPath $tmp -Destination $target -Force
    Write-Host "    Made $(Split-Path -Leaf $target)" -ForegroundColor DarkGray
}

Write-Host ''
Write-Host '  ==============================================' -ForegroundColor DarkCyan
Write-Host "    $AppName $Version  -  installer" -ForegroundColor White
if ($Test) { Write-Host '    (a separate test copy - your normal ClearStage is not changed)' -ForegroundColor Yellow }
Write-Host '  ==============================================' -ForegroundColor DarkCyan

try {
    New-Item -ItemType Directory -Force -Path $Work | Out-Null

    # 1. Close ClearStage if it's running
    Step 1 $(if ($env:BP_UPDATE) { 'Closing the old version' } else { 'Getting ready' }) 'Making sure nothing is in the way…'
    # Started by "Update now": give ClearStage a few seconds to save and close by itself first
    if ($env:BP_UPDATE) { for ($w = 0; $w -lt 20 -and (Get-Process -Name $AppName -ErrorAction SilentlyContinue); $w++) { Start-Sleep -Milliseconds 500 } }
    Get-Process -Name $AppName -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
    # ClearStage used to be called BetterPresenter: close the old copy, move its data across and remove it
    $OldName = $AppName -replace 'ClearStage', 'BetterPresenter'
    Get-Process -Name $OldName -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 400
    $oldUd = Join-Path $env:APPDATA $OldName; $newUd = Join-Path $env:APPDATA $AppName
    if ((Test-Path -LiteralPath $oldUd) -and -not (Test-Path -LiteralPath (Join-Path $newUd 'settings.json'))) {
        if ((Test-Path -LiteralPath $newUd) -and -not (Get-ChildItem -LiteralPath $newUd -Force)) { Remove-Item -LiteralPath $newUd -Force -ErrorAction SilentlyContinue }
        if (-not (Test-Path -LiteralPath $newUd)) {
            try { Rename-Item -LiteralPath $oldUd -NewName $AppName -ErrorAction Stop; Say "Moved your playlists and library from $OldName." 'Gray' }
            catch { Write-Host "    Couldn't move the old $OldName data yet - ClearStage will move it when it first opens." -ForegroundColor Yellow }
        }
    }
    $oldRuntime = Join-Path $env:LOCALAPPDATA 'BetterPresenter\runtime'
    $newRuntime = Join-Path $env:LOCALAPPDATA 'ClearStage\runtime'
    if ((Test-Path -LiteralPath $oldRuntime) -and -not (Test-Path -LiteralPath $newRuntime)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $newRuntime) | Out-Null
        try { Move-Item -LiteralPath $oldRuntime -Destination $newRuntime -ErrorAction Stop } catch {}
    }
    $oldInstall = Join-Path $env:LOCALAPPDATA ('Programs\' + $OldName)
    if (Test-Path -LiteralPath $oldInstall) { Remove-Item -LiteralPath $oldInstall -Recurse -Force -ErrorAction SilentlyContinue }
    foreach ($l in @((Join-Path ([Environment]::GetFolderPath('Desktop')) ($OldName + '.lnk')), (Join-Path ([Environment]::GetFolderPath('Programs')) ($OldName + '.lnk')))) {
        if (Test-Path -LiteralPath $l) { Remove-Item -LiteralPath $l -Force -ErrorAction SilentlyContinue; $Sync.Desktop = $true }
    }
    Remove-Item -LiteralPath ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\' + ($OldName -replace ' ', '-')) -Recurse -Force -ErrorAction SilentlyContinue
    # Remove the old "BetterPresenter Test" copy completely (its test data goes to the Recycle Bin)
    if (-not $Test) {
        Get-Process -Name 'BetterPresenter Test' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs\BetterPresenter Test') -Recurse -Force -ErrorAction SilentlyContinue
        foreach ($l in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'BetterPresenter Test.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'BetterPresenter Test.lnk'),
                         (Join-Path $env:USERPROFILE 'Downloads\Install BetterPresenter Test.bat'), (Join-Path $env:USERPROFILE 'Downloads\Install BetterPresenter Test.exe'))) {
            Remove-Item -LiteralPath $l -Force -ErrorAction SilentlyContinue
        }
        Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BetterPresenter-Test' -Recurse -Force -ErrorAction SilentlyContinue
        $testData = Join-Path $env:APPDATA 'BetterPresenter Test'
        if (Test-Path -LiteralPath $testData) {
            Add-Type -AssemblyName Microsoft.VisualBasic
            try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($testData, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch {}
        }
    }
    # BP_FRESH=1 (test copy only): start from nothing - the test copy's old data goes to the Recycle Bin
    if ($Test -and $env:BP_FRESH) {
        $oldData = Join-Path $env:APPDATA $AppName
        if (Test-Path -LiteralPath $oldData) {
            Add-Type -AssemblyName Microsoft.VisualBasic
            try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($oldData, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch { Remove-Item -LiteralPath $oldData -Recurse -Force -ErrorAction SilentlyContinue }
            Write-Host '    Old test data moved to the Recycle Bin - this is a fresh install.' -ForegroundColor DarkGray
        }
    }

    # 2. Get the app runtime (Electron). Re-use a copy already on this PC if there is one.
    Step 2 'Getting the app runtime' 'About 110 MB, only the first time on this PC'
    $zipName = "electron-v$ElectronVersion-win32-x64.zip"
    $cacheDir = Join-Path $env:LOCALAPPDATA 'ClearStage\runtime'
    New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
    $zip = Join-Path $cacheDir $zipName
    if (-not (Test-Path $zip)) {
        $found = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'electron\Cache') -Recurse -Filter $zipName -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found -and $found.Length -gt 50MB) { Copy-Item $found.FullName $zip; Write-Host '    Found a copy already on this PC.' -ForegroundColor DarkGray }
    }
    if (Test-Path $zip) { Progress 1 'Already on this PC' }
    if (-not (Test-Path $zip)) {
        $tmp = "$zip.part"
        Download "https://github.com/electron/electron/releases/download/v$ElectronVersion/$zipName" $tmp
        Move-Item -Force $tmp $zip
    }
    if ((Get-Item $zip).Length -lt 50MB) { Remove-Item $zip -Force; throw 'The runtime download was incomplete. Check the internet connection and run the installer again.' }

    # 3. Unpack into a fresh folder
    Step 3 'Unpacking' 'Getting the files ready…'
    $stage = Join-Path $Work 'ClearStage'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    try { [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage) }
    catch { Remove-Item $zip -Force -ErrorAction SilentlyContinue; throw "The runtime file was damaged and has been removed. Run the installer again to re-download it. ($($_.Exception.Message))" }
    $exe = Join-Path $stage 'electron.exe'
    if (-not (Test-Path $exe)) { throw 'electron.exe is missing after unpacking. Security software may have removed it - ask IT to allow ClearStage, then run the installer again.' }
    [System.IO.File]::Move($exe, (Join-Path $stage ($AppName + '.exe')))
    $defApp = Join-Path $stage 'resources\default_app.asar'
    if ([System.IO.File]::Exists($defApp)) { [System.IO.File]::Delete($defApp) }

    # 4. Add ClearStage itself
    Step 4 ('Adding ' + $AppName) 'Copying the app, backgrounds and PDF support…'
    $appDest = Join-Path $stage 'resources\app'
    New-Item -ItemType Directory -Force -Path $appDest | Out-Null
    foreach ($item in @('main', 'shared', 'ui', 'remote', 'assets', 'preload.js', 'package.json')) {
        Copy-Item -Recurse -Force (Join-Path $AppSrc $item) $appDest
    }
    # PDF support (pdf.js). Re-use a copy if one exists, otherwise download it.
    $pdfDest = Join-Path $appDest 'node_modules\pdfjs-dist\build'
    New-Item -ItemType Directory -Force -Path $pdfDest | Out-Null
    $pdfLocal = @((Join-Path $env:LOCALAPPDATA 'ClearStage\runtime\pdfjs'), (Join-Path $env:LOCALAPPDATA 'ClearStage\app\node_modules\pdfjs-dist\build')) | Where-Object { Test-Path (Join-Path $_ 'pdf.min.js') } | Select-Object -First 1
    try {
        if (-not $pdfLocal) {
            $tgz = Join-Path $Work 'pdfjs.tgz'
            Download "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-$PdfJsVersion.tgz" $tgz
            $pdfx = Join-Path $Work 'pdfjs'
            New-Item -ItemType Directory -Force -Path $pdfx | Out-Null
            & tar.exe -xzf $tgz -C $pdfx 'package/build/pdf.min.js' 'package/build/pdf.worker.min.js'
            $pdfLocal = Join-Path $env:LOCALAPPDATA 'ClearStage\runtime\pdfjs'
            New-Item -ItemType Directory -Force -Path $pdfLocal | Out-Null
            Copy-Item (Join-Path $pdfx 'package\build\*') $pdfLocal -Force
        }
        Copy-Item (Join-Path $pdfLocal 'pdf.min.js') $pdfDest -Force
        Copy-Item (Join-Path $pdfLocal 'pdf.worker.min.js') $pdfDest -Force
    } catch {
        Write-Host '    PDF support could not be downloaded - everything else will work. Run the installer again later to add it.' -ForegroundColor Yellow
    }
    Copy-Item (Join-Path $SetupDir 'uninstall.ps1') $stage -Force
    # Tells the app which copy it is (name, data folder, remote port)
    if ($Test) { Set-Content -LiteralPath (Join-Path $stage 'instance.json') -Value '{ "id": "test", "name": "ClearStage Test", "remotePort": 8766 }' -Encoding ASCII }

    # Keep the folder this PC was first installed from (its Shared workspaces / Library backups) when updating from GitHub
    $prevSource = ''
    try { $prevSource = (Get-Content -LiteralPath (Join-Path $InstallDir 'install-source.txt') -Raw -ErrorAction Stop).Trim() } catch {}
    # 5. Swap the new version into place
    Step 5 'Installing' 'Putting the new version in place…'
    $inPlace = $false
    if (Test-Path $InstallDir) {
        for ($i = 0; $i -lt 6; $i++) {
            try { Remove-Item -Recurse -Force $InstallDir -ErrorAction Stop; break }
            catch {
                # Anything still running from the old folder (the app and its helper processes)
                Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($InstallDir + '\', [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue
                Start-Sleep -Seconds 1
            }
        }
        if (Test-Path $InstallDir) {
            # The folder itself is held open (e.g. a File Explorer window showing it). It can stay - swap what's inside it.
            Write-Host '    The old folder is held open by another program - replacing what is inside it instead.' -ForegroundColor DarkGray
            & robocopy.exe $stage $InstallDir /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
            if ($LASTEXITCODE -ge 8 -or -not (Test-Path (Join-Path $InstallDir ($AppName + '.exe')))) {
                throw "Some of $AppName's files are still in use. Close $AppName (and any File Explorer window showing its folder), then run the installer again."
            }
            $inPlace = $true
        }
    }
    if (-not $inPlace) {
        New-Item -ItemType Directory -Force -Path (Split-Path $InstallDir) | Out-Null
        Move-Item $stage $InstallDir
    }
    $exePath = Join-Path $InstallDir ($AppName + '.exe')
    # Remember where this install came from: the app checks it for updates and finds the 'Shared workspaces' folder there.
    $recordSource = if ($FromUpdate) { $prevSource } else { Split-Path -Parent $AppSrc }
    if ($recordSource) { Set-Content -LiteralPath (Join-Path $InstallDir 'install-source.txt') -Value $recordSource -Encoding UTF8 }
    $icon = Join-Path $InstallDir 'resources\app\assets\icon.ico'

    # 6. Shortcuts + Settings > Apps entry
    Step 6 'Adding shortcuts' 'Desktop, Start menu and Settings > Apps'
    $shell = New-Object -ComObject WScript.Shell
    $deskLink = Join-Path ([Environment]::GetFolderPath('Desktop')) ($AppName + '.lnk')
    $links = @((Join-Path ([Environment]::GetFolderPath('Programs')) ($AppName + '.lnk')))
    if ($Sync.Desktop -or (Test-Path -LiteralPath $deskLink)) { $links += $deskLink }
    foreach ($l in $links) {
        $s = $shell.CreateShortcut($l)
        $s.TargetPath = $exePath
        $s.WorkingDirectory = Split-Path $InstallDir
        $s.IconLocation = "$icon,0"
        $s.Description = $AppName
        $s.Save()
    }
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\' + $(if ($Test) { 'ClearStage-Test' } else { 'ClearStage' })
    $envSet = if ($Test) { "`$env:BP_INSTANCE='test'; " } else { '' }
    New-Item -Path $key -Force | Out-Null
    $size = [int]((Get-ChildItem $InstallDir -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
    $props = @{
        DisplayName = $AppName; DisplayVersion = $Version; Publisher = 'ClearStage'
        DisplayIcon = $icon; InstallLocation = $InstallDir; EstimatedSize = $size; NoModify = 1; NoRepair = 1
        UninstallString = "powershell.exe -NoProfile -WindowStyle Hidden -Command `"$envSet& ([scriptblock]::Create([IO.File]::ReadAllText('$InstallDir\uninstall.ps1')))`""
    }
    foreach ($k in $props.Keys) {
        $type = if ($props[$k] -is [int]) { 'DWord' } else { 'String' }
        New-ItemProperty -Path $key -Name $k -Value $props[$k] -PropertyType $type -Force | Out-Null
    }

    if (-not $Test -and -not $FromUpdate) {
        # Tidy up the old developer copy from "Start ClearStage.bat" (not needed any more)
        Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'ClearStage\app') -ErrorAction SilentlyContinue
        # Remove the two old launch scripts from the ClearStage folder (replaced by this installer)
        $topFolder = Split-Path -Parent $AppSrc
        foreach ($old in @('Start ClearStage.bat', 'Build Installer.bat', 'Start BetterPresenter.bat', 'Install BetterPresenter.bat', 'Install BetterPresenter.exe', 'Uninstall BetterPresenter.bat', 'How to use BetterPresenter.md', 'app\docs\BetterPresenter-Spec.md')) {
            Remove-Item -LiteralPath (Join-Path $topFolder $old) -Force -ErrorAction SilentlyContinue
        }
    }

    # A proper "Install ClearStage.exe" next to the .bat (built here on this PC with Windows' own C# compiler), so
    # installing never shows a console window. A name with "Test" in it installs the test copy.
    if (-not $FromUpdate) { try {
        $topFolder = Split-Path -Parent $AppSrc
        Build-Launcher (Join-Path $topFolder 'Install ClearStage.exe')
        $dl = Join-Path $env:USERPROFILE 'Downloads'
        if (Test-Path -LiteralPath (Join-Path $dl 'Install ClearStage Test.bat')) { Build-Launcher (Join-Path $dl 'Install ClearStage Test.exe') }
    } catch { Write-Host "    (Couldn't make the .exe installer: $($_.Exception.Message))" -ForegroundColor DarkGray } }

    Say "$AppName $Version is installed." 'Green'
    $Sync.Exe = $exePath
    if ($env:BP_UPDATE -and -not $env:BP_QUIET) {
        $Sync.Status = "Updated to $Version"; $Sync.Detail = "$AppName is opening again…"
        # Start it through Explorer so it's completely separate from the installer.
        Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $exePath + '"')
    } elseif ($Gui) {
        $Sync.Status = "$AppName is ready"; $Sync.Detail = 'It''s on your desktop and in the Start menu. Your playlists and library are kept between updates.'
    } elseif (-not $env:BP_QUIET) {
        Say 'Open it from the desktop shortcut or the Start menu. Starting it now...' 'Gray'
        Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $exePath + '"')
        Start-Sleep -Seconds 3
    }
    $Sync.Done = 'ok'
    $ok = $true
}
catch {
    Say 'Installation did not finish.' 'Red'
    Say $_.Exception.Message 'Yellow'
    $Sync.Status = $(if ($env:BP_UPDATE) { 'The update didn''t finish' } else { 'Installation didn''t finish' })
    $Sync.Detail = $_.Exception.Message + $(if ($env:BP_UPDATE) { ' Your current version still works.' } else { '' })
    $Sync.Done = 'error'
    Say "A log was saved to: $LogFile" 'Gray'
    $ok = $false
}
finally {
    try { if (Test-Path -LiteralPath $Work) { [System.IO.Directory]::Delete($Work, $true) } } catch {}
    try { Stop-Transcript | Out-Null } catch {}
}
# Leave the window up until it's closed (updates close it by themselves)
if ($Gui) { while (-not $Sync.Closed -and -not $GuiHandle.IsCompleted) { Start-Sleep -Milliseconds 200 }; try { $Gui.Dispose() } catch {} }
elseif (-not $ok -and -not $env:BP_QUIET) {
    # No installer window (very locked-down PC): the console may be hidden, so say it in a message box
    try { Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show(($Sync.Detail + "`n`nDetails: " + $LogFile), $Sync.Status, 'OK', 'Warning') }
    catch { Write-Host ''; Read-Host '  Press Enter to close' | Out-Null }
}
if (-not $ok) { exit 2 }   # 2 = ran, showed its own error
exit 0
