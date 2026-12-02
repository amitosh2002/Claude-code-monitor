$ErrorActionPreference = 'Stop'

$sourceDir = Join-Path $PSScriptRoot '..\dist\win-unpacked'
if (-not (Test-Path (Join-Path $sourceDir 'Claude Code Monitor.exe'))) {
  Write-Error "Unpacked app not found at $sourceDir. Run 'npm run pack' first."
  exit 1
}

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\ClaudeCodeMonitor'
Write-Host "Installing Claude Code Monitor to $installDir ..."
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item -Path (Join-Path $sourceDir '*') -Destination $installDir -Recurse -Force

$exePath = Join-Path $installDir 'Claude Code Monitor.exe'
$wsh = New-Object -ComObject WScript.Shell

# Desktop shortcut
$desktopShortcut = $wsh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Claude Code Monitor.lnk'))
$desktopShortcut.TargetPath = $exePath
$desktopShortcut.WorkingDirectory = $installDir
$desktopShortcut.Description = 'Claude Code Monitor'
$desktopShortcut.Save()

# Start Menu shortcut
$startMenuDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$startShortcut = $wsh.CreateShortcut((Join-Path $startMenuDir 'Claude Code Monitor.lnk'))
$startShortcut.TargetPath = $exePath
$startShortcut.WorkingDirectory = $installDir
$startShortcut.Description = 'Claude Code Monitor'
$startShortcut.Save()

Write-Host "Installed! Shortcuts created on Desktop and Start Menu."
Write-Host "Tip: Enable 'Launch on Windows startup' inside the widget's Settings tab so it starts automatically on login."
