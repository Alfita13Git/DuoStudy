[CmdletBinding(DefaultParameterSetName = 'Task')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Task')]
    [Parameter(Mandatory = $true, ParameterSetName = 'Service')]
    [Parameter(Mandatory = $true, ParameterSetName = 'Shortcut')]
    [Parameter(ParameterSetName = 'App')]
    [string] $NodePath,
    [Parameter(Mandatory = $true, ParameterSetName = 'Task')]
    [ValidatePattern('^[a-f0-9]{64}$')] [string] $Checkout,
    [Parameter(Mandatory = $true, ParameterSetName = 'Service')] [switch] $Service,
    [Parameter(Mandatory = $true, ParameterSetName = 'Shortcut')] [switch] $InstallShortcut,
    [Parameter(Mandatory = $true, ParameterSetName = 'App')] [switch] $OpenApp,
    [Parameter(Mandatory = $true, ParameterSetName = 'App')]
    [ValidateSet('http://duostudy.localhost/', 'http://127.0.0.1:4317/')] [string] $PanelUrl
)

$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'launch.mjs'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path

if ($InstallShortcut) {
    if (![IO.Path]::IsPathRooted($NodePath) -or !(Test-Path -LiteralPath $NodePath -PathType Leaf)) {
        throw 'No se encontró el ejecutable de Node.js para el acceso directo.'
    }
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    if (!$desktop -or !(Test-Path -LiteralPath $desktop -PathType Container)) {
        throw 'No se encontró el escritorio de este usuario.'
    }
    $shortcutPath = Join-Path $desktop 'Panel de DuoStudy.lnk'
    $shellLinks = New-Object -ComObject WScript.Shell
    $shortcut = $shellLinks.CreateShortcut($shortcutPath)
    $arguments = '"' + $launcher + '" --app'
    if (Test-Path -LiteralPath $shortcutPath) {
        if ($shortcut.TargetPath -ne $NodePath -or $shortcut.Arguments -ne $arguments -or
            $shortcut.WorkingDirectory -ne $projectRoot) {
            throw 'Ya existe un acceso directo distinto llamado Panel de DuoStudy en el escritorio.'
        }
    } else {
        $shortcut.TargetPath = $NodePath
        $shortcut.Arguments = $arguments
        $shortcut.WorkingDirectory = $projectRoot
        $shortcut.Description = 'Abre el panel local de DuoStudy.'
        $shortcut.WindowStyle = 7
        $shortcut.Save()
    }
    Write-Output $shortcutPath
    return
}

if ($OpenApp) {
    $chromeCandidates = @(
        foreach ($registry in @('HKCU:', 'HKLM:')) {
            $key = Join-Path $registry 'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
            $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
            if ($entry) { $entry.GetValue('') }
        }
        foreach ($directory in @($env:LOCALAPPDATA, $env:ProgramW6432, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
            if ($directory) { Join-Path $directory 'Google\Chrome\Application\chrome.exe' }
        }
    )
    $chrome = $chromeCandidates | Where-Object {
        $_ -and [IO.Path]::IsPathRooted($_) -and (Test-Path -LiteralPath $_ -PathType Leaf)
    } | Select-Object -First 1
    if (!$chrome) { throw 'No se encontró Google Chrome para abrir DuoStudy como aplicación.' }
    Start-Process -FilePath $chrome -ArgumentList ('--app=' + $PanelUrl)
    return
}

if ($Service) {
    $panelProcess = Start-Process -FilePath $NodePath -ArgumentList @('"' + $launcher + '"', '--service') `
        -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -Wait
    exit $panelProcess.ExitCode
}

if (-not $Checkout) { throw 'Falta identificar el repositorio del panel.' }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$taskName = 'DuoStudy Panel ' + $identity.User.Value + ' ' + $Checkout.Substring(0, 16)
$shell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' +
    $PSCommandPath + '" -NodePath "' + $NodePath + '" -Service'
$task = Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue

if (-not $task -or $task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ne $shell -or
    $task.Actions[0].Arguments -ne $arguments -or $task.Actions[0].WorkingDirectory -ne $projectRoot) {
    $action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $projectRoot
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
        -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    $task = Register-ScheduledTask -TaskPath '\' -TaskName $taskName -Action $action -Trigger $trigger `
        -Principal $principal -Settings $settings -Description 'Mantiene disponible el panel local de DuoStudy.' -Force
}

if ($task.State -eq 'Disabled') { Enable-ScheduledTask -InputObject $task | Out-Null }
if ($task.State -ne 'Running') { Start-ScheduledTask -InputObject $task }
