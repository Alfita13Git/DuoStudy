#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../cuota-tanda.ps1')

$limit = 'request unauthorized' + [Environment]::NewLine + "ERROR: You$([char]0x2019)ve hit your usage limit."
if (!(Test-CodexUsageLimit $limit) -or (Test-CodexUsageLimit 'ERROR: 401 Unauthorized') -or
    (Test-CodexUsageLimit 'ERROR: Too Many Requests')) {
    throw 'El límite real de uso debe distinguirse de un fallo de sesión y un 429 genérico.'
}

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

$manualCases = @(
    @{ five = 82; week = 97; verified = $true; status = 'lista'; paused = $false }
    @{ five = 4; week = 2; verified = $true; status = 'lista'; paused = $false }
    @{ five = 3; week = 97; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = 82; week = 1; verified = $true; status = 'limite_semanal'; paused = $true }
    @{ five = 82; week = 97; verified = $false; status = 'cuota_no_verificable'; paused = $true }
)
foreach ($case in $manualCases) {
    $reading = @{ verified = $case.verified; fiveHour = @{ remaining = $case.five }; weekly = @{ remaining = $case.week } }
    $auto = Get-QuotaStatus $reading $true
    $manual = Get-QuotaStatus $reading $true $true
    if ($auto.status -eq 'lista' -or $manual.status -cne $case.status -or $manual.requireFull -ne $case.paused) {
        throw "Reanudación manual inesperada con $($case.five) % de 5 h y $($case.week) % semanal: $($manual.status)."
    }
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

$pauseDirectory = Join-Path ([IO.Path]::GetTempPath()) ('DuoStudy-quota-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $pauseDirectory
$panelPath = Join-Path $pauseDirectory 'panel'
function Assert-PanelRunning {}
try {
    [IO.File]::WriteAllText("$panelPath.revisar-cuota", 'Continuar')
    if (!(Wait-QuotaClock ([DateTimeOffset]::Now.AddSeconds(2))) -or (Test-Path -LiteralPath "$panelPath.revisar-cuota")) {
        throw 'Continuar debe solicitar exactamente una lectura manual.'
    }
    if (Wait-QuotaClock ([DateTimeOffset]::Now)) {
        throw 'Una comprobación programada debe seguir el límite automático.'
    }
} finally {
    [IO.File]::Delete("$panelPath.revisar-cuota")
    [IO.Directory]::Delete($pauseDirectory)
}
$attempts = 0
$gateReads = 0
function Wait-ForQuota($Step) {
    $script:gateReads++
    if ($Step -cne 'Codex fase 5' -or ($script:gateReads -eq 2 -and !$quota.requireFull)) {
        throw 'El límite de uso debe devolver el mismo paso a la espera de cuota.'
    }
}
$quota.requireFull = $false
$result = Invoke-WithQuotaRecovery 'Codex fase 5' {
    $script:attempts++
    if ($script:attempts -eq 1) {
        $failure = [InvalidOperationException]::new('Límite de uso simulado.')
        $failure.Data['CodexUsageLimit'] = $true
        throw $failure
    }
    'Recuperado'
}
if ($result -cne 'Recuperado' -or $attempts -ne 2 -or $gateReads -ne 2) { throw 'El paso no se recuperó.' }
'Política de cuota verificada.'
