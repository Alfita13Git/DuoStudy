# Política de cuota de la tanda. Las lecturas son porcentajes restantes.

$quotaLimits = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'limites-cuota.json') | ConvertFrom-Json

function Test-CodexUsageLimit([string]$Text) {
    $errors = [regex]::Matches($Text, '(?im)^\s*ERROR:[ \t]*(.+)$')
    return $errors.Count -gt 0 -and $errors[$errors.Count - 1].Groups[1].Value -match
        '^(?:you(?:[\u2019\x27]ve| have) hit your usage limit\b|usage_limit_reached\b)'
}

function Invoke-WithQuotaRecovery($Step, [scriptblock]$Operation) {
    while ($true) {
        Wait-ForQuota $Step
        try {
            return & $Operation
        } catch {
            if (!$_.Exception.Data['CodexUsageLimit']) { throw }
            $quota.requireFull = $true
            Write-Host "$id — Codex agotó la cuota. Se conserva el paso $Step."
        }
    }
}

function Test-QuotaPercentage($Value) {
    ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal]) -and
        $Value -ge 0 -and $Value -le 100
}

function Get-QuotaStatus($Reading, [bool]$RequireFull, [bool]$ManualResume = $false) {
    $five = $Reading.fiveHour.remaining
    $week = $Reading.weekly.remaining
    $fiveKnown = Test-QuotaPercentage $five
    $weekKnown = Test-QuotaPercentage $week
    if ($fiveKnown -and $five -le $quotaLimits.fiveHour) { $RequireFull = $true }
    if ($weekKnown -and $week -le $quotaLimits.weekly) {
        return @{ status = 'limite_semanal'; requireFull = $RequireFull; reason = "Queda un $($quotaLimits.weekly) % semanal o menos. El ciclo automático ha terminado." }
    }
    if ($Reading.verified -isnot [bool] -or !$Reading.verified -or !$fiveKnown -or !$weekKnown) {
        $detail = if ($Reading.reason) { ' ' + $Reading.reason }
        return @{ status = 'cuota_no_verificable'; requireFull = $RequireFull; reason = "Cuota no verificable.$detail" }
    }
    if ($five -le $quotaLimits.fiveHour -or ($RequireFull -and !$ManualResume -and $five -lt 100)) {
        return @{ status = 'espera_5h'; requireFull = $true; reason = 'La reanudación automática espera al 100 % de la ventana de 5 h.' }
    }
    return @{ status = 'lista'; requireFull = $false; reason = '' }
}

function Read-QuotaState {
    if (!(Test-Path -LiteralPath $quotaPath -PathType Leaf)) { return @{} }
    Get-Content -Raw -LiteralPath $quotaPath | ConvertFrom-Json -AsHashtable
}

function Write-QuotaState {
    Write-Text $quotaPath (($quota | ConvertTo-Json -Depth 8) + $nl)
}

function Test-QuotaResume($State, [bool]$Manual) {
    if (!$State.resume -or !$State.checkpoint.nextStep) { return $false }
    $waiting = $State.status -cin @('espera_5h', 'cuota_no_verificable')
    return ($State.active -eq $true -and $waiting) -or
        ($Manual -and $State.active -eq $false -and ($waiting -or $State.status -ceq 'limite_semanal'))
}

function Initialize-QuotaCycle($ResumeArguments) {
    $previous = Read-QuotaState
    $quota.Clear()
    if ($previous.resume.cycleId -and $previous.resume.cycleId -ceq $ResumeArguments.cycleId -and $previous.checkpoint) {
        foreach ($key in @('status', 'reason', 'moduleId', 'phase', 'checkpoint', 'fiveHour', 'weekly', 'checkedAt', 'nextCheck')) {
            $quota[$key] = $previous[$key]
        }
    } else {
        $quota.status = 'lista'
    }
    $quota.requireFull = $previous.requireFull -eq $true
    $quota.active = $true
    $quota.resume = $ResumeArguments
}

function Read-AvailableQuota {
    try {
        $path = Join-Path $controlRoot 'scripts/panel/quota.mjs'
        $raw = & node $path --read --codex $codexExecutable 2>&1
        if ($LASTEXITCODE -ne 0) { throw 'El lector de Codex no respondió.' }
        return ConvertFrom-Json -InputObject ($raw -join $nl) -AsHashtable
    } catch {
        return @{ verified = $false; fiveHour = $null; weekly = $null; reason = 'Vuelve a comprobar la sesión de Codex.'; checkedAt = [DateTimeOffset]::Now.ToString('o') }
    }
}

function Get-QuotaNextCheck($Reading, $Status, [DateTimeOffset]$Now) {
    $seconds = 60
    if ($Status -eq 'espera_5h') {
        $reset = [DateTimeOffset]::MinValue
        $value = $Reading.fiveHour.resetsAt
        $hasReset = if ($value -is [DateTime] -or $value -is [DateTimeOffset]) {
            $reset = [DateTimeOffset]$value
            $true
        } else {
            [DateTimeOffset]::TryParse([string]$value, [Globalization.CultureInfo]::InvariantCulture,
                [Globalization.DateTimeStyles]::RoundtripKind, [ref]$reset)
        }
        if ($hasReset) { $seconds = [Math]::Clamp(($reset - $Now).TotalSeconds + 2, 30, 300) }
    }
    return $Now.AddSeconds($seconds)
}

function Wait-QuotaClock([DateTimeOffset]$Until) {
    while (($remaining = ($Until - [DateTimeOffset]::Now).TotalSeconds) -gt 0) {
        Assert-PanelRunning
        if ($panelPath -and (Test-Path -LiteralPath "$panelPath.revisar-cuota" -PathType Leaf)) {
            try {
                [IO.File]::Delete("$panelPath.revisar-cuota")
                return $true
            } catch {
                # Si Windows mantiene ocupado el aviso, sigue el temporizador normal.
            }
        }
        Start-Sleep -Seconds ([Math]::Min(2, $remaining))
    }
    return $false
}

function Set-QuotaCheckpoint($Step) {
    $quota.moduleId = $id
    $quota.phase = $run.fase
    $quota.checkpoint = [ordered]@{
        nextStep = $Step
        tests = $run.pruebas
        review = $run.revision
        reviewFile = if (Test-Path -LiteralPath $reviewRelative -PathType Leaf) { $reviewRelative }
        commit = $run.commit
        changes = @(Get-Changed | Where-Object { $_.Path -ne $runRelative } | ForEach-Object Path)
        evidence = @($journal.evidence | Where-Object { $_ })
    }
}

function Wait-ForQuota($Step) {
    if ($Simulacro) { return }
    $manualResume = $script:manualQuotaResume
    $script:manualQuotaResume = $false
    $haveWaited = $false
    while ($true) {
        Assert-PanelRunning
        $reading = Read-AvailableQuota
        $wasWaitingForFull = $quota.requireFull -eq $true
        $policy = Get-QuotaStatus $reading $wasWaitingForFull $manualResume
        $oldStatus = $quota.status
        foreach ($key in $policy.Keys) { $quota[$key] = $policy[$key] }
        $quota.fiveHour = $reading.fiveHour
        $quota.weekly = $reading.weekly
        $quota.checkedAt = $reading.checkedAt
        $quota.nextCheck = $null
        if ($policy.status -ne 'lista') {
            Set-QuotaCheckpoint $Step
            if ($policy.status -ne 'limite_semanal') {
                $when = Get-QuotaNextCheck $reading $policy.status ([DateTimeOffset]::Now)
                $quota.nextCheck = $when.ToString('o')
            } else {
                $quota.active = $false
            }
        } else {
            $quota.moduleId = $id
            $quota.phase = $run.fase
            $quota.checkpoint = $null
        }
        Write-QuotaState
        if ($oldStatus -ne $policy.status) {
            if ($policy.status -eq 'lista') {
                if ($manualResume -and $wasWaitingForFull -and $reading.fiveHour.remaining -lt 100) {
                    $message = 'Reanudación manual con cuota verificada. Se retoma el punto guardado.'
                    $batch.events.Add("$id · $message")
                    Write-Host $message
                } else {
                    $batch.events.Add("$id · cuota verificada, se retoma el punto guardado.")
                }
            } else {
                $batch.events.Add("$id · $($quota.reason)")
                Write-Host $quota.reason
            }
        }
        if ($policy.status -eq 'limite_semanal') {
            $stop = [InvalidOperationException]::new($quota.reason)
            $stop.Data['QuotaWeekly'] = $true
            throw $stop
        }
        if ($haveWaited) { Assert-AutoContext }
        if ($policy.status -eq 'lista') {
            Assert-PanelRunning
            return
        }
        $haveWaited = $true
        $manualResume = Wait-QuotaClock $when
    }
}


function Get-QuotaReadCachePath($Key, $Prompt, $SchemaName) {
    $cycle = $quota.resume.cycleId
    if ($cycle -cnotmatch '^[a-f0-9]{12}$') { return }
    # Cache outside the working tree so a new independent reader receives no prior result.
    $phase = if ($Key -like 'review-*') { 4 } else { $run.fase }
    $profile = $phaseProfiles[[string]$phase]
    $fingerprint = @(
        $Key
        $Prompt
        $profile.model
        $profile.reasoningEffort
        (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $SchemaName)).Hash
        (Invoke-Git rev-parse HEAD)
        Get-Snapshot
    ) -join $nl
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($hasher.ComputeHash($utf8.GetBytes($fingerprint))).Replace('-', '') }
    finally { $hasher.Dispose() }
    Join-Path ([IO.Path]::GetTempPath()) "DuoStudy-lecturas/$cycle/$digest.json"
}
