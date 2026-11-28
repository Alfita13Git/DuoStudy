#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../cuota-tanda.ps1')

$cases = @(
    @{ five = 11; week = 30; verified = $true; status = 'lista'; paused = $false }
    @{ five = 10; week = 30; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = $null; week = $null; verified = $false; status = 'cuota_no_verificable'; paused = $true }
    @{ five = 99; week = 30; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = 100; week = 30; verified = $true; status = 'lista'; paused = $false }
    @{ five = 9; week = 30; verified = $true; status = 'espera_5h'; paused = $true }
    @{ five = 100; week = 5; verified = $true; status = 'limite_semanal'; paused = $true }
    @{ five = $null; week = 5; verified = $false; status = 'limite_semanal'; paused = $true }
    @{ five = 100; week = 6; verified = $true; status = 'lista'; paused = $false }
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
'Política de cuota verificada.'
