#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Starts the interface's dev server and this project's debug build together.

.DESCRIPTION
    A debug build does not load the embedded page: it asks the Vite server for its interface, so a
    window opened without that server only shows the browser's error page. This starts the server,
    waits until it answers, then opens the debug executable. The server runs in a window of its own,
    so its output stays readable, and it is closed again when the application exits unless
    -KeepServer was passed.

    The window talks to the data server the application starts for itself, so nothing else has to
    be running.

    The main window may also be set to start in the tray, under hideOnLaunch or startHidden depending
    on the application. -Show turns that off for this launch and puts the file back once the window
    has closed, so a test run always ends with something visible.

.PARAMETER Build
    Build the desktop project first, so the window runs the code in the tree.

.PARAMETER Show
    Keep the window out of the tray (see above).

.PARAMETER KeepServer
    Leave the dev server running after the application exits, for a quick second launch.

.PARAMETER Port
    The dev server's port. It has to match vite.config.ts, because the debug window asks for it.

.EXAMPLE
    pwsh ./scripts/run-debug.ps1 -Build -Show

.EXAMPLE
    pwsh ./scripts/run-debug.ps1
#>
[CmdletBinding()]
param(
    [switch]$Build,
    [switch]$Show,
    [switch]$KeepServer,
    [int]$Port = 3300
)

$ErrorActionPreference = 'Stop'

$name = 'ClipboardSync'
$root = Split-Path $PSScriptRoot -Parent
$ui = Join-Path $root "$name/UserInterface"
$project = Join-Path $root "$name/$name.csproj"
$exe = Join-Path $root "$name/bin/Debug/net11.0/$name.exe"
$settings = Join-Path $env:APPDATA "$name/settings.toml"

# ---- Build -------------------------------------------------------------------------------------

if ($Build) {
    Write-Host 'Building the debug configuration...'
    & dotnet build $project
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet build failed with $LASTEXITCODE"
    }
}

if (-not (Test-Path $exe)) {
    throw "No debug build at $exe. Run this script with -Build the first time."
}

# Only one copy of the application may run: a second launch hands its arguments to the first and
# exits, which would leave this script waiting on a process that is already gone.
$running = Get-Process $name -ErrorAction SilentlyContinue
if ($running) {
    throw "$name is already running (pid $($running.Id -join ', ')). Close it first: a second launch only forwards to it."
}

# ---- Window visibility -------------------------------------------------------------------------

$settingsBackup = $null
if ($Show -and (Test-Path $settings)) {
    # The applications do not agree on the name of this setting, so both spellings are matched.
    $trayKey = '(?m)^(?<indent>\s*)(?<key>hideOnLaunch|startHidden)(?<sep>\s*=\s*)true\s*$'
    $text = Get-Content $settings -Raw

    if ($text -match $trayKey) {
        $settingsBackup = Join-Path ([System.IO.Path]::GetTempPath()) "$name-settings.toml.bak"
        Copy-Item $settings $settingsBackup -Force
        ($text -replace $trayKey, '${indent}${key}${sep}false') | Set-Content $settings -NoNewline
        Write-Host 'The window would have started in the tray; it is shown for this run.'
    }
}

# ---- Dev server --------------------------------------------------------------------------------

$listening = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
$server = $null

if ($listening) {
    Write-Host "Dev server already answering on port $Port."
} else {
    Write-Host "Starting the dev server on port $Port..."
    $server = Start-Process -FilePath 'pwsh' -ArgumentList @(
        '-NoProfile', '-NoExit', '-Command', "`$Host.UI.RawUI.WindowTitle = '$name dev'; npm run dev"
    ) -WorkingDirectory $ui -PassThru

    $deadline = (Get-Date).AddSeconds(60)
    while (-not (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)) {
        if ($server.HasExited) {
            throw 'The dev server exited before it answered. Its window shows why.'
        }
        if ((Get-Date) -gt $deadline) {
            throw "The dev server did not answer on port $Port within a minute."
        }
        Start-Sleep -Milliseconds 400
    }

    Write-Host "Dev server ready: http://127.0.0.1:$Port/"
}

# ---- Window ------------------------------------------------------------------------------------

Write-Host "Starting $exe"
$app = Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe -Parent) -PassThru

Write-Host 'Close the application window to finish.'
Wait-Process -Id $app.Id -ErrorAction SilentlyContinue

if ($settingsBackup) {
    Copy-Item $settingsBackup $settings -Force
    Remove-Item $settingsBackup -Force -ErrorAction SilentlyContinue
    Write-Host 'The start-in-tray setting is back to what it was.'
}

if ($server -and -not $KeepServer) {
    # The window may have forwarded its arguments to another copy and left at once, so the server is
    # stopped by the port it holds rather than by the process this script started.
    $owner = (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Select-Object -First 1).OwningProcess
    if ($owner) {
        Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
    }
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    Write-Host 'Dev server stopped.'
} elseif ($server) {
    Write-Host 'The dev server keeps running; close its window when you are done.'
}