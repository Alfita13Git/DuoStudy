#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../cuota-tanda.ps1')

$cases = @(
    @{ five = 4; week = 2; verified = $true; status = 'lista'; paused = $false }
    @{ five = 3; week = 2; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = $null; week = $null; verified = $false; status = 'cuota_no_verificable'; paused = $true }
    @{ five = 99; week = 30; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = 100; week = 30; verified = $true; status = 'lista'; paused = $false }
    @{ five = 100; week = 2; verified = $true; status = 'lista'; paused = $false }
    @{ five = 3; week = 1; verified = $true; status = 'limite_semanal'; paused = $true }
    @{ five = 100; week = 1; verified = $true; status = 'limite_semanal'; paused = $true }
    @{ five = $null; week = 1; verified = $false; status = 'limite_semanal'; paused = $true }
    @{ five = 100; week = 2; verified = $true; status = 'lista'; paused = $false }
    @{ five = 95; week = 1; verified = $true; status = 'limite_semanal'; paused = $false }
    @{ five = 95; week = 2; verified = $true; status = 'lista'; paused = $false }
)
$requireFull = $false
foreach ($case in $cases) {
    $reading = @{ verified = $case.verified; fiveHour = @{ remaining = $case.five }; weekly = @{ remaining = $case.week } }
    $outcome = Get-QuotaStatus $reading $requireFull
    if ($outcome.status -cne $case.status -or $outcome.requireFull -ne $case.paused) {
        throw "Resultado inesperado con $($case.five) % de 5 h y $($case.week) % semanal: $($outcome.status)."
    }
    $requireFull = $outcome.requireFull
}

$now = [DateTimeOffset]::Parse('2026-11-27T12:00:00Z')
$reset = @{ fiveHour = @{ resetsAt = $now.AddMinutes(1).UtcDateTime } }
if ((Get-QuotaNextCheck $reset 'espera_5h' $now) -ne $now.AddSeconds(62)) {
    throw 'La comprobación siguiente debe considerar el reinicio publicado por Codex.'
}
if ((Get-QuotaNextCheck @{} 'cuota_no_verificable' $now) -ne $now.AddMinutes(1)) {
    throw 'Una lectura incompleta debe volver a consultarse.'
}

$checkpoint = @{ nextStep = 'Segunda revisión'; tests = 'ok'; review = 'pendiente' }
$resume = @{ cycleId = 'c0dec0dec0de'; modulo = 'M09'; hastaFase = 4 }
$saved = @{ status = 'limite_semanal'; active = $false; checkpoint = $checkpoint; resume = $resume; requireFull = $true }
if ((Test-QuotaResume $saved $false) -or !(Test-QuotaResume $saved $true)) {
    throw 'Una parada semanal exige Continuar para reanudar el punto guardado.'
}
$saved.status = 'espera_5h'
if ((Test-QuotaResume $saved $false) -or !(Test-QuotaResume $saved $true)) {
    throw 'Una espera cancelada solo puede reanudarse manualmente.'
}
$saved.active = $true
if (!(Test-QuotaResume $saved $false) -or !(Test-QuotaResume $saved $true) -or
    (Test-QuotaResume @{ status = 'espera_5h'; active = $true; resume = $resume } $true)) {
    throw 'La recuperación requiere un punto de control de cuota.'
}
function Read-QuotaState { $saved }
$quota = @{}
Initialize-QuotaCycle $resume
if ($quota.checkpoint.nextStep -cne 'Segunda revisión' -or $quota.resume.hastaFase -ne 4 -or !$quota.requireFull) {
    throw 'La recuperación perdió el siguiente paso, el límite de fase o la espera vigente.'
}
'Política de cuota verificada.'
