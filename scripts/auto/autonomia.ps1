# Funciones de control del ejecutor. Usan el repo, los registros y el candado de tanda.ps1.

function Stop-Auto($Code, $Reason, $Action, [string[]]$DecisionIds = @()) {
    $error = [InvalidOperationException]::new($Reason)
    $error.Data['StopCode'] = $Code
    $error.Data['StopAction'] = $Action
    if ($DecisionIds.Count) { $error.Data['DecisionIds'] = $DecisionIds }
    throw $error
}

function ConvertTo-TableCell([string]$Text) {
    ($Text.Trim() -replace '\|', '\|' -replace '[\r\n]+', ' ' -replace '<', '&lt;' -replace '>', '&gt;')
}

function Add-MarkdownRow($Path, $Header, [string[]]$Cells) {
    $absolute = Join-Path $repo $Path
    $original = if (Test-Path -LiteralPath $absolute) { [IO.File]::ReadAllText($absolute) } else { '' }
    if (!$original) {
        $separator = '| ' + ((@($Cells | ForEach-Object { '---' })) -join ' | ') + ' |'
        $original = "# Pendientes de ti$nl$nl$Header$nl$separator$nl"
    }
    $lines = [Collections.Generic.List[string]]::new([string[]]($original -split '\r?\n'))
    $start = $lines.IndexOf($Header)
    if ($start -lt 0 -or $start + 1 -ge $lines.Count) { throw "Falta la tabla esperada en $Path." }
    $end = $start + 2
    while ($end -lt $lines.Count -and $lines[$end].TrimStart().StartsWith('|')) { $end++ }
    $row = '| ' + (($Cells | ForEach-Object { ConvertTo-TableCell $_ }) -join ' | ') + ' |'
    $lines.Insert($end, $row)
    Write-Text $absolute ($lines -join $nl)
}

function Add-Pending($Code, $Reason, $Action, $Module = '—', $Phase = '—') {
    $pendingId = [guid]::NewGuid().ToString('N').Substring(0, 12)
    Add-MarkdownRow 'docs/pendientes.md' '| ID | Módulo | Fase | Motivo | Acción | Estado |' @(
        $pendingId, $Module, $Phase, $Reason, $Action, 'pendiente'
    )
    $batch.pending.Add("$pendingId · $Code · $Module · $Reason · $Action")
    return $pendingId
}

function Complete-Pending($PendingId) {
    if ($PendingId -cnotmatch '^[a-f0-9]{12}$' -or !(Test-Path -LiteralPath 'docs/pendientes.md')) { return }
    $path = Join-Path $repo 'docs/pendientes.md'
    $original = [IO.File]::ReadAllText($path)
    $updated = $original -creplace "(?m)^(\| $PendingId \|[^\r\n]+)\| pendiente \|(?=\r?$)", '$1| atendido |'
    if ($updated -cne $original) { Write-Text $path $updated }
}

function Register-HardStop($Code, $Reason, $Action) {
    $batch.result = 'parada dura'
    $batch.message = $Reason
    $run.parada_dura = $Code
    $run.pendiente_id = Add-Pending $Code $Reason $Action $id $run.fase
    $run.reintento = $null
    Save-Run 'parado' $Reason
}

function Write-BatchReport {
    $date = $batch.started.ToString('yyyy-MM-dd')
    $relative = "docs/informes/tanda-$date.md"
    $path = Join-Path $repo $relative
    $original = if (Test-Path -LiteralPath $path) { [IO.File]::ReadAllText($path).TrimEnd() + $nl * 2 } else { "# Tandas del $date$nl$nl" }
    $lines = @(
        "## $($batch.started.ToString('HH:mm:ss zzz')) · $($batch.id)"
        ''
        "Resultado: $($batch.result). $($batch.message)"
        ''
        '### Módulos y comprobaciones'
        if ($batch.modules.Count) { $batch.modules | ForEach-Object { "- $_" } } else { '- Esta invocación no avanzó módulos.' }
        if ($batch.events.Count) { $batch.events | ForEach-Object { "- $_" } }
        ''
        '### Decisiones automáticas'
        if ($batch.decisions.Count) { $batch.decisions | ForEach-Object { "- $_" } } else { '- Ninguna en esta invocación.' }
        ''
        '### Evidencias'
        if ($batch.evidence.Count) { $batch.evidence | ForEach-Object { "- $_" } } else { '- No se generaron evidencias nuevas.' }
        ''
        '### Pendientes'
        if ($batch.pending.Count) { $batch.pending | ForEach-Object { "- $_" } } else { '- Ninguna parada nueva.' }
        if (Test-Path -LiteralPath 'docs/pendientes.md') { '- [Bandeja de pendientes](../pendientes.md).' }
    )
    Write-Text $path ($original + ($lines -join $nl) + $nl)
    return $relative
}

function Get-ControlSnapshot([switch]$AllowScope) {
    Invoke-Git rev-parse --symbolic-full-name HEAD
    Invoke-Git rev-parse HEAD
    Invoke-Git for-each-ref '--format=%(refname) %(objectname)' refs
    $files = @('docs/tanda.md', 'docs/dependencias-tanda.json', 'docs/pendientes.md', $journalPath, $reviewRelative,
        $managedPath, $quotaPath, $planPath) + $decisionFiles + @($managedRuns.Keys)
    if (!$AllowScope) { $files += "scripts/auto/logs/$id-alcance.txt" }
    $files += @(Get-ChildItem -LiteralPath (Join-Path $repo 'docs/informes') -Filter 'tanda-*.md' -File -ErrorAction SilentlyContinue |
        ForEach-Object FullName)
    foreach ($file in $files) {
        if ($file -and (Test-Path -LiteralPath $file -PathType Leaf)) { (Get-FileHash -LiteralPath $file).Hash + ' ' + $file }
    }
}

function Assert-AutoContext {
    Assert-PanelRunning
    Assert-PlanAuthorization
    Assert-Resume
    Invoke-DecisionBoundary
    Assert-Decisions
}

function Wait-AutoRetry([DateTimeOffset]$Until) {
    while (($seconds = ($Until - [DateTimeOffset]::Now).TotalSeconds) -gt 0) {
        Assert-PanelRunning
        Start-Sleep -Seconds ([Math]::Min(5, $seconds))
    }
}

function Invoke-WithAutoRetry($Key, [scriptblock]$Operation) {
    if (!$autonomous) { return & $Operation }
    $delays = @(15, 30, 45, 60, 90, 120)
    if ($journal.retry -and $journal.retry.key -cne $Key) {
        throw 'El paso guardado para el reintento no coincide con el punto de control.'
    }
    while ($true) {
        if ($journal.retry) {
            Wait-AutoRetry ([DateTimeOffset]$journal.retry.hasta)
            Assert-AutoContext
        }
        try {
            $value = & $Operation
            if ($journal.retry) {
                $journal.retry = $null
                $run.reintento = $null
                Save-Run 'en curso' 'Transporte recuperado.' -Remember
            }
            return $value
        } catch {
            if (!$_.Exception.Data['AutoTransient']) { throw }
            Assert-AutoContext
            $attempt = if ($journal.retry) { $journal.retry.intento + 1 } else { 1 }
            if ($attempt -gt $delays.Count) {
                Stop-Auto 'cuota_agotada' $_.Exception.Message 'Espera el restablecimiento ordinario o corrige la conectividad. Confirma la resolución para iniciar otro ciclo.'
            }
            $until = [DateTimeOffset]::Now.AddMinutes($delays[$attempt - 1])
            $reason = $_.Exception.Message
            $journal.retry = @{ key = $Key; intento = $attempt; maximo = $delays.Count; hasta = $until.ToString('o'); motivo = $reason }
            $run.reintento = @{ intento = $attempt; maximo = $delays.Count; hasta = $until.ToString('o'); motivo = $reason }
            Save-Run 'en curso' $reason -Remember
            $batch.events.Add("$id · transporte · reintento $attempt/$($delays.Count) desde $($until.ToString('HH:mm:ss zzz')).")
            Write-Host "$id — reintento $attempt/$($delays.Count) tras $($delays[$attempt - 1]) min. $reason"
        }
    }
}

function Save-CloseUsage([string]$Step, [int]$Phase, $Result) {
    $usage = [regex]::Match($Result.Text, '(?im)^tokens used[ \t]*\r?\n[ \t]*([0-9][0-9., ]*)[ \t]*\r?$')
    $profile = $phaseProfiles[[string]$Phase]
    $entry = @{
        fecha = [DateTimeOffset]::Now.ToString('o')
        paso = $Step
        candidato = $run.commit
        modelo = $profile.model
        esfuerzo = $profile.reasoningEffort
        salida = $Result.Code
        tokens_cli = if ($usage.Success) { [long]($usage.Groups[1].Value -replace '[^0-9]', '') } else { $null }
    }
    try {
        Add-Content -LiteralPath (Join-Path $logs "$id-f5-consumo.jsonl") -Encoding utf8 -Value ($entry | ConvertTo-Json -Compress)
    } catch {
        Write-Verbose "No se pudo guardar el consumo de $Step."
    }
}

function Invoke-AutoReadOnly($Prompt, $SchemaName, $Key) {
    $cache = Get-QuotaReadCachePath $Key $Prompt $SchemaName
    if ($cache -and (Test-Path -LiteralPath $cache -PathType Leaf)) {
        return ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($cache)) -AsHashtable
    }
    Invoke-WithQuotaRecovery $Key { Invoke-AutoReadOnlyAttempt $Prompt $SchemaName $Key }
}

function Invoke-AutoReadOnlyAttempt($Prompt, $SchemaName, $Key) {
    $cache = Get-QuotaReadCachePath $Key $Prompt $SchemaName
    Assert-PanelRunning
    $folder = Join-Path ([IO.Path]::GetTempPath()) ('DuoStudy-lectura-' + [guid]::NewGuid())
    [void][IO.Directory]::CreateDirectory($folder)
    $output = Join-Path $folder 'respuesta.json'
    $trace = Join-Path $folder 'sesion.log'
    $tree = (Get-Snapshot) -join $nl
    $controls = (Get-ControlSnapshot) -join $nl
    $runHash = (Get-FileHash -LiteralPath $runPath).Hash
    $profilePhase = if ($Key -like 'review-*') { 4 } else { $run.fase }
    $arguments = @(Get-CodexArgs $profilePhase $output $Prompt -ReadOnly)
    $arguments = @($arguments[0..($arguments.Count - 2)]) +
        @('--output-schema', (Join-Path $PSScriptRoot $SchemaName), $arguments[-1])
    if ($Key -cmatch '^review-M\d{2}-(?:completa|incremental)-([a-f0-9]{40,64})\.\.([a-f0-9]{40,64})-') {
        Assert-ClosePreflight $closeAllowed $Matches[1] -Review
    }
    $result = Invoke-Logged $codexExecutable $arguments $trace
    if ($run.fase -eq 5 -and $Key -clike 'review-*') { Save-CloseUsage $Key $profilePhase $result }
    if ($tree -cne ((Get-Snapshot) -join $nl) -or $controls -cne ((Get-ControlSnapshot) -join $nl) -or
        !(Test-Path -LiteralPath $runPath) -or (Get-FileHash -LiteralPath $runPath).Hash -cne $runHash) {
        Stop-Auto 'alcance' 'Una sesión de solo lectura alteró el punto de control.' 'Inspecciona Git y los registros antes de reanudar.'
    }
    Assert-PanelRunning
    Assert-Process $result "Codex $Key" $trace $phaseProfiles[[string]$profilePhase].model
    try {
        $raw = [IO.File]::ReadAllText($output)
        $parsed = ConvertFrom-Json -InputObject $raw -AsHashtable
    } catch {
        Stop-Auto 'formato' "Respuesta estructurada inválida de $Key." "Revisa la sesión en $trace y confirma la resolución."
    }
    if ($SchemaName -ceq 'autonomia-revision.schema.json') {
        try {
            foreach ($finding in $parsed.hallazgos) {
                if ($finding.archivo -isnot [string] -or !$finding.causa) { continue }
                $finding.archivo = $finding.archivo.Replace('\', '/') -creplace '^\./', ''
                if ($finding.archivo -cmatch '^([^:]+):([1-9][0-9]{0,8})$' -and
                    ($null -eq $finding.linea -or $finding.linea -eq [int]$Matches[2])) {
                    $finding.archivo = $Matches[1]
                    $finding.linea = [int]$Matches[2]
                }
            }
            Assert-AutoReviewResult $parsed $Key
            $raw = $parsed | ConvertTo-Json -Depth 10
        } catch {
            Stop-Auto 'formato' $_.Exception.Message "La respuesta y la traza se conservan en $folder."
        }
    }
    if ($cache) { Write-Text $cache $raw }
    Remove-Item -LiteralPath $output, $trace
    [IO.Directory]::Delete($folder)
    return $parsed
}

function Test-BrowserAcceptance($Phase) {
    $before = (Get-Snapshot) -join $nl
    $controls = (Get-ControlSnapshot) -join $nl
    $runHash = (Get-FileHash -LiteralPath $runPath).Hash
    $validation = [guid]::NewGuid().ToString('N').Substring(0, 12)
    $folder = "docs/evidence/$id/$($batch.id)-f$Phase-$validation"
    $result = $null
    $generated = @()
    for ($attempt = 0; $attempt -le 1; $attempt++) {
        Assert-PanelRunning
        $relative = "$folder-intento$($attempt + 1)"
        [void][IO.Directory]::CreateDirectory((Join-Path $repo $relative))
        $trace = Join-Path $logs "$id-navegador-$($batch.id)-$validation-$attempt.log"
        $response = Invoke-Logged 'node' @('scripts/auto/aceptacion-ui.mjs', $id, (Join-Path $repo $relative)) $trace
        try {
            if ($response.Code -ne 0) { throw "El verificador salió con $($response.Code)." }
            $result = ConvertFrom-Json -InputObject $response.Text -AsHashtable
            if ($result.estado -cnotin @('ok', 'humana', 'fallo') -or $result.pendientes -isnot [array] -or
                $result.evidencias -isnot [array] -or $result.motivo -isnot [string] -or
                ($result.estado -ceq 'ok' -and (!$result.evidencias.Count -or $result.pendientes.Count)) -or
                ($result.estado -ceq 'humana' -and !$result.pendientes.Count)) { throw 'Contrato de navegador inválido.' }
        } catch {
            $result = @{ estado = 'fallo'; motivo = $_.Exception.Message; pendientes = @(); evidencias = @() }
        }
        $evidencePaths = @(Get-Changed | Where-Object { $_.Path.StartsWith("$relative/", [StringComparison]::Ordinal) } | ForEach-Object Path)
        foreach ($path in $result.evidencias) {
            if ($path -isnot [string] -or $path -cnotin $evidencePaths) {
                Stop-Auto 'alcance' 'El verificador declaró evidencia fuera de su carpeta.' 'Revisa la configuración de aceptación y sus rutas.'
            }
            $batch.evidence.Add($path)
        }
        # Las carpetas son únicas. Se conservan ambos intentos para diagnosticar una recuperación.
        $generated += $evidencePaths
        $after = (Get-Snapshot $generated) -join $nl
        if ($before -cne $after -or $controls -cne ((Get-ControlSnapshot) -join $nl) -or
            !(Test-Path -LiteralPath $runPath) -or (Get-FileHash -LiteralPath $runPath).Hash -cne $runHash) {
            Stop-Auto 'alcance' 'El navegador alteró archivos fuera de la evidencia.' 'Inspecciona Git y el verificador.'
        }
        if ($result.estado -ne 'fallo') { break }
        $batch.events.Add("$id · navegador · fallo en intento $($attempt + 1) · $trace")
    }
    $journal.evidence = @($journal.evidence | Where-Object { $_ }) + $generated
    if ($generated.Count) { Save-Run 'en curso' 'Evidencia de navegador registrada.' -Remember }
    Assert-PanelRunning
    if ($result.estado -eq 'fallo') {
        Stop-Auto 'pruebas' "Prueba de navegador fallida tras el reintento. $($result.motivo)" "Revisa $trace y corrige la prueba o el criterio afectado."
    }
    $journal.uiProductSnapshot = @(Get-BrowserProductSnapshot)
    if ($result.estado -eq 'humana') {
        $journal.ui = 'pendiente'
        $journal.uiPhase = $Phase
        $journal.uiSnapshot = @(Get-Snapshot -FrontendOnly)
        $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
        Save-Run 'en curso' 'Evidencia de navegador registrada.' -Remember
        Stop-Auto 'aceptacion_humana' $uiWaitReason ("Comprueba estos criterios: " + ($result.pendientes -join ' · ') + ". Si se cumplen, usa Aceptar $id.")
    }
    $journal.ui = 'automatica'
    $journal.uiPhase = $Phase
    $journal.uiSnapshot = @(Get-Snapshot -FrontendOnly)
    $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
    Save-Run 'en curso' 'Aceptación automática en navegador registrada.' -Remember
}

function Read-DecisionLedger {
    $header = '| ID | Decisión (texto literal) | Estado | Fecha | Módulo | Fuente |'
    $ledger = [IO.File]::ReadAllText((Join-Path $repo 'docs/decisions.md'))
    if (!$ledger.Contains($header)) { throw 'Falta la tabla de decisiones en docs/decisions.md.' }
    return $ledger
}

function Find-QueuedStudyRule($Proposal) {
    $question = ($Proposal.pregunta.Trim() -replace '[¿?]', '' -replace '\s+', ' ').Trim()
    $lines = Get-Content -LiteralPath 'docs/cola-decisiones.md'
    foreach ($line in $lines) {
        if ($line -notmatch '^\s*\|.*\|\s*$') { continue }
        $row = $line.Trim().Trim('|') -split '(?<!\\)\|'
        if ($row.Count -ne 5 -or $row[4].Trim() -notin @('pendiente', 'resuelta')) { continue }
        $previous = ($row[1].Trim() -replace '[¿?]', '' -replace '\s+', ' ').Trim()
        if ($row[0].Trim() -ieq $Proposal.id -or $previous -ieq $question) {
            return @{ Id = $row[0].Trim(); State = $row[4].Trim() }
        }
    }
}

function Apply-RecordedProposal([string]$DecisionId) {
    if ($journal.lastAppliedProposal -ceq $DecisionId) {
        Stop-Auto 'formato' "La fase insiste en volver a proponer $DecisionId pese al acuerdo registrado." 'Consulta el acuerdo y el registro de la fase.'
    }
    $journal.lastAppliedProposal = $DecisionId
    $journal.proposal = $null
    Save-Run 'en curso' "Se aplica la decisión ya registrada $DecisionId." -Remember
}

function Resolve-ProposedDecision($Proposal) {
    $ledger = Read-DecisionLedger
    if ($Proposal.id -is [string] -and $ledger -match ('(?m)^\s*\|\s*' + [regex]::Escape($Proposal.id) +
        '\s*\|.*\|\s*(?:acordado|técnica \(auto\)|provisional(?: \(auto\))?)\s*\|')) {
        Apply-RecordedProposal $Proposal.id
        return
    }
    $choice = Invoke-WithAutoRetry "decision-$($Proposal.id)" { Resolve-AutoDecision $Proposal }
    $header = '| ID | Pregunta | Recomendación | Bloquea | Estado |'
    if ($choice.Status -eq 'fuera_de_alcance') {
        Stop-Auto 'alcance' "La propuesta $($choice.Id) supera el alcance autorizado." 'Comprueba qué parte del trabajo se puede completar con el alcance vigente.'
    }
    if ($choice.Status -eq 'irreversible') {
        $existing = Find-QueuedStudyRule $Proposal
        if ($existing -and $existing.State -eq 'resuelta') {
            Apply-RecordedProposal $existing.Id
            return
        }
        if (!$existing) {
            Add-MarkdownRow 'docs/cola-decisiones.md' $header @(
                $choice.Id, $choice.Question, $choice.Recommendation, ($choice.Modules -join ', '), 'pendiente'
            )
            Save-TandaDecisionOptions $Proposal $choice
        } else {
            $choice.Id = $existing.Id
        }
        $decisionTrace = Join-Path $logs "$($choice.Id)-analisis.md"
        Write-Text $decisionTrace ("# $($choice.Id) · $($choice.Status)$nl$nl$($choice.Question)$nl$nl$($choice.Reasons)$nl")
        $batch.evidence.Add("scripts/auto/logs/$($choice.Id)-analisis.md")
        Save-Run 'en curso' 'Decisión registrada para resolución humana.' -Remember
        $judgment = if ($choice.Status -eq 'irreversible') { 'Requiere una decisión humana' } else { 'Los análisis discrepan o plantean una objeción de riesgo' }
        Stop-Auto $choice.Status "Decisión bloqueante $($choice.Id). $judgment. $($choice.Question)" ($choice.Action + " Consulta scripts/auto/logs/$($choice.Id)-analisis.md.") @($choice.Id)
    }
    $reason = "$($choice.Recommendation) $($choice.Reasons)"
    Add-MarkdownRow 'docs/decisions.md' '| ID | Decisión (texto literal) | Estado | Fecha | Módulo | Fuente |' @(
        $choice.Id, $reason, 'técnica (auto)', [DateTimeOffset]::Now.ToString('yyyy-MM-dd'), $id, 'tanda autónoma · criterio técnico'
    )
    $batch.decisions.Add("$($choice.Id) · $reason")
    $journal.proposal = $null
    Save-Run 'en curso' "Decisión técnica $($choice.Id) registrada. La fase comprobará la solución." -Remember
}
