param(
    [Parameter(Mandatory = $true)] [string] $NodePath,
    [ValidatePattern('^[a-f0-9]{64}$')] [string] $Checkout,
    [switch] $Service
)

$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'launch.mjs'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path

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
