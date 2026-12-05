#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidatePattern('^M[0-9]{2}$')][string]$Modulo,
    [ValidateRange(1, 5)][int]$HastaFase = 5,
    [switch]$Simulacro,
    [switch]$ResolverParada,
    [switch]$ContinuarTanda,
    [switch]$RecuperarCiclo,
    [switch]$ReanudarCuota,
    [ValidatePattern('^M[0-9]{2}$')][string]$Aceptar,
    [ValidatePattern('^M[0-9]{2}$')][string]$Fallo
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$controlRoot = $repo
$logs = Join-Path $PSScriptRoot 'logs'
$quotaPath = Join-Path $logs 'cuota.json'
$planPath = Join-Path $logs 'plan-tanda.json'
$managedPath = Join-Path $logs 'tanda-runs-aparcados.json'
$quota = @{}
$manualQuotaResume = [bool]$ReanudarCuota
$managedRuns = @{}
$nl = [Environment]::NewLine
$utf8 = [Text.UTF8Encoding]::new($false)
$uiWaitReason = 'pendiente de aceptación en navegador'
$panelJob = $env:DUOSTUDY_PANEL_JOB
$panelPath = if ($panelJob -match '\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z') {
    Join-Path $logs "panel-$panelJob"
}
$nextPanelActivity = [DateTimeOffset]::MinValue
$decisionFiles = @('docs/cola-decisiones.md', 'docs/decisions.md')
$batch = @{
    id = [guid]::NewGuid().ToString('N').Substring(0, 12)
    started = [DateTimeOffset]::Now
    result = 'completada'
    message = ''
    exitCode = 0
    modules = [Collections.Generic.List[string]]::new()
    decisions = [Collections.Generic.List[string]]::new()
    evidence = [Collections.Generic.List[string]]::new()
    pending = [Collections.Generic.List[string]]::new()
    events = [Collections.Generic.List[string]]::new()
}
. (Join-Path $PSScriptRoot 'autonomia.ps1')
. (Join-Path $PSScriptRoot 'autonomia-criterios.ps1')
. (Join-Path $PSScriptRoot 'plan-tanda.ps1')
. (Join-Path $PSScriptRoot 'seleccion-tanda.ps1')
. (Join-Path $PSScriptRoot 'cuota-tanda.ps1')
$claudeArgs = @('-p', '--permission-mode', 'plan', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '', '--no-session-persistence', '--no-chrome')

function Write-Text($Path, [string]$Content) {
    $parent = Split-Path -Parent $Path
    [void][IO.Directory]::CreateDirectory($parent)
    $tempPath = Join-Path $parent ([IO.Path]::GetRandomFileName() + '.tmp')
    [IO.File]::WriteAllText($tempPath, $Content, $utf8)
    $delays = @(20, 50, 100, 200, 400)
    for ($attempt = 0; ; $attempt++) {
        try {
            [IO.File]::Move($tempPath, $Path, $true)
            return
        } catch {
            $cause = $_.Exception.GetBaseException()
            $code = $cause.HResult -band 0xffff
            if ($attempt -ge $delays.Count -or $code -notin @(5, 32, 33)) { throw }
            Start-Sleep -Milliseconds $delays[$attempt]
        }
    }
}

function Assert-PanelRunning {
    if ($panelPath -and !$Simulacro -and (Test-Path -LiteralPath "$panelPath.stop" -PathType Leaf)) {
        throw [OperationCanceledException]::new('Parada solicitada desde el panel.')
    }
}

function Invoke-Git {
    $output = & git -C $repo -c core.quotePath=false @args
    if ($LASTEXITCODE -ne 0) { throw "Git falló ($LASTEXITCODE): $args" }
    $output
}

function Get-Changed {
    $status = (Invoke-Git status --porcelain=v1 --untracked-files=all --no-renames -z) -join $nl
    foreach ($line in $status.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)) {
        $entry = [pscustomobject]@{ Status = $line.Substring(0, 2); Path = $line.Substring(3) }
        if (!(Test-ManagedChange $entry)) { $entry }
    }
}

function Get-Snapshot([string[]]$Except = @(), [switch]$FrontendOnly) {
    # La ficha de ejecución cambia al registrar cada transición.
    $excluded = @($runRelative) + $Except
    foreach ($change in Get-Changed) {
        if ($change.Path -in $excluded -or ($FrontendOnly -and $change.Path -notlike 'frontend/*')) { continue }
        $path = Join-Path $repo $change.Path
        $hash = if (Test-Path -LiteralPath $path -PathType Leaf) { (Get-FileHash -LiteralPath $path).Hash } else { '-' }
        "$($change.Status) $($change.Path) $hash"
    }
    $pathspec = @($excluded | ForEach-Object { ":(exclude,literal)$_" })
    $directory = if ($FrontendOnly) { 'frontend/' } else { '.' }
    Invoke-Git diff --cached --raw --no-renames -- $directory @pathspec
}

function Get-AcceptanceSection {
    if (!(Test-Path -LiteralPath $ficha -PathType Leaf)) { return '' }
    $lines = Get-Content -LiteralPath $ficha
    $level = 0
    $section = foreach ($line in $lines) {
        if ($line -match '^(#{1,6})\s+(.+?)\s*$') {
            $headingLevel = $Matches[1].Length
            $heading = $Matches[2]
            if ($level -and $headingLevel -le $level) { break }
            if (!$level -and $heading -match '^Criterios\b') { $level = $headingLevel }
        }
        if ($level -and $line -match '^(?: {0,3}\d+[.)]\s|\s{2,}\S|\t\S)') { $line.TrimEnd() }
    }
    return ($section -join $nl).Trim()
}

function Get-BrowserProductSnapshot {
    Get-Snapshot | Where-Object { $_ -cmatch '^[^ ]{2} (?:backend|frontend)/|^ [^ ] (?:backend|frontend)/' }
}

function Test-NeedsBrowser($Frontend) {
    $Frontend.Count -gt 0 -or (Test-Path -LiteralPath "frontend/e2e/$id.json" -PathType Leaf) -or
        (Get-AcceptanceSection) -match '(?i)\b(?:navegador|interfaz|teclado|pantalla)\b'
}

function Show-UIAcceptance {
    Write-Host "$id — $uiWaitReason."
    Write-Host "Prueba en el navegador los criterios de $ficha."
    $level = 0
    $hasSteps = $false
    foreach ($line in (Get-Content -LiteralPath $ficha -ErrorAction SilentlyContinue)) {
        if ($line -match '^(#{1,6})\s+(.+?)\s*$') {
            $headingLevel = $Matches[1].Length
            $heading = $Matches[2]
            if ($level -and $headingLevel -le $level) { break }
            if (!$level -and $heading -match '^Criterios\b') {
                $level = $headingLevel
                continue
            }
        }
        if ($level -and $line.Trim()) {
            $hasSteps = $true
            Write-Host $line
        }
    }
    if (!$hasSteps) { Write-Host 'Busca los pasos en la ficha. El ejecutor no encontró una sección de criterios con contenido.' }
    Write-Host ('.\scripts\auto\tanda.ps1 -Aceptar ' + $id)
}

function Stop-ForUIAcceptance {
    $journal.ui = 'pendiente'
    $journal.uiSnapshot = @(Get-Snapshot -FrontendOnly)
    $run.fase = 3
    $journal.uiPhase = 3
    $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
    Save-Run 'en curso' $uiWaitReason -Remember
    Show-UIAcceptance
    Stop-Auto 'aceptacion_humana' $uiWaitReason "Comprueba los criterios de $ficha y usa Aceptar $id si se cumplen."
}

function Register-UIFailure {
    Assert-PanelRunning
    $original = [IO.File]::ReadAllText((Join-Path $repo $ficha))
    $quoted = ($failureNote -split '\r?\n' | ForEach-Object { '> ' + $_ }) -join $nl
    $date = [DateTimeOffset]::Now.ToString('yyyy-MM-dd HH:mm zzz')
    $entry = "## Fallo comprobado en navegador — $date$nl$nl$quoted$nl"
    Write-Text (Join-Path $repo $ficha) ($original.TrimEnd() + $nl * 2 + $entry)
    $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
    $batch.result = 'parada dura'
    $batch.message = $uiWaitReason
    $batch.exitCode = 2
    $batch.pending.Add("$($run.pendiente_id) · $id · $uiWaitReason")
    Save-Run 'parado' $uiWaitReason -Remember
    Write-Host "$id — fallo anotado en $ficha. La aceptación sigue pendiente."
}

function Assert-Scope([string[]]$Allowed, [switch]$AllowRun) {
    $unexpected = @(Get-Changed | Where-Object {
        $_.Path -notin $Allowed -and !($AllowRun -and $_.Path -eq $runRelative)
    })
    if ($unexpected) {
        Stop-Auto 'alcance' "Cambios ajenos al módulo: $($unexpected.Path -join ', ')." 'Inspecciona git status y conserva los cambios ajenos antes de reanudar.'
    }
}

function Assert-Decisions {
    $blocks = @(Get-PendingDecisionIds $id (Read-TandaDecisions))
    if ($blocks.Count) {
        Stop-Auto 'decision_pendiente' "Decisión bloqueante: $($blocks -join ', ')." 'Responde en Pendientes para devolver el módulo a la cola.' $blocks
    }
}

function Write-PanelProgress([string]$Message, [int]$Percent = -1) {
    if (!$panelPath -or !$id -or !$run.fase) { return }
    try {
        if ($script:panelProgress.moduleId -cne $id -or $script:panelProgress.phase -ne $run.fase) {
            $script:panelProgress = @{ moduleId = $id; phase = $run.fase; events = @() }
        }
        if ($script:panelProgress.events.Count -and $script:panelProgress.events[-1].message -ceq $Message) { return }
        $script:panelProgress.events = @((@($script:panelProgress.events) + @{
            at = [DateTimeOffset]::Now.ToString('o'); message = $Message; percent = $Percent
        }) | Select-Object -Last 12)
        Write-Text "$panelPath.progreso.json" ($script:panelProgress | ConvertTo-Json -Depth 4 -Compress)
    } catch {
        # La telemetría del panel no debe interrumpir la tanda.
    }
}

function Save-Run($State, $Reason, [switch]$Remember) {
    $stillParked = !$Remember -and $State -ceq 'parado' -and (Test-TandaParkedRun)
    if ($Remember) {
        $journal.head = Invoke-Git rev-parse HEAD
        $journal.snapshot = @(Get-Snapshot)
        $journal.reviewHash = if (Test-Path -LiteralPath $reviewRelative -PathType Leaf) {
            (Get-FileHash -LiteralPath $reviewRelative).Hash
        } else { '-' }
    }
    $run.estado = $State
    $run.motivo = $Reason
    $run.actualizado = [DateTimeOffset]::Now.ToString('o')
    if ($journal -and !$stillParked) { Write-Text $journalPath (($journal | ConvertTo-Json -Depth 10) + $nl) }
    Write-Text $runPath (($run | ConvertTo-Json) + $nl)
    if ($stillParked) { Remember-ManagedRun }
    if ($State -ceq 'en curso') { Write-PanelProgress $Reason }
}

function Assert-Resume {
    $head = Invoke-Git rev-parse HEAD
    $operatorFiles = @(if ($run.estado -eq 'parado') { $decisionFiles })
    if ($head -ne $journal.head) {
        & git -C $repo merge-base --is-ancestor $journal.head $head
        $descends = $LASTEXITCODE -eq 0
        $range = "$($journal.head)..$head"
        if (!$descends -or (Invoke-Git rev-list --merges $range)) {
            throw 'HEAD dejó de continuar linealmente desde el punto de control.'
        }
        $control = @('docs/tanda.md', 'docs/operacion-autonoma.md',
            'scripts/auto/autonomia.ps1', 'scripts/auto/autonomia-criterios.ps1', 'scripts/auto/autonomia-revision.schema.json',
            'scripts/auto/plan-tanda.ps1', 'scripts/auto/tanda.ps1',
            'scripts/auto/tests/pruebas-cierre.ps1', 'scripts/panel/models.mjs', 'scripts/panel/state.mjs', 'AGENTS.md') + $operatorFiles
        $manualScope = @($ficha) + $journal.scope
        $manualFix = $run.fase -eq 5 -and !$autonomous -and $reviewer -eq 'manual' -and
            ($journal.correction -eq 'con hallazgos' -or ($resolveForModule -and $run.parada_dura -eq 'revision_desacuerdo'))
        $beforePreparation = $run.estado -eq 'parado' -and $run.fase -eq 1 -and
            !$run.commit -and !$journal.base -and !$journal.scope -and !$journal.snapshot
        foreach ($commit in (Invoke-Git rev-list --reverse $range)) {
            $paths = @(Get-CommitPaths $commit)
            if (!($paths | Where-Object { $_ -notin $control })) { continue }
            $subject = Invoke-Git show -s '--format=%s' $commit
            if ($beforePreparation -and $subject -cmatch '^Docs: ' -and !($paths | Where-Object {
                $_ -cnotin ($control + @('AGENTS.md', '.gitignore', 'Abrir panel.cmd', 'docs/dependencias-tanda.json',
                    'docs/analisis-autonomia.md', 'docs/decisiones-flujo.md', 'docs/operacion-autonoma.md')) -and
                $_ -cnotmatch '^(?:scripts/(?:auto|panel|roadmap)/|frontend/e2e/|docs/fases/fase[1-5]\.md$)'
            })) { continue }
            if (!$manualFix -or $subject -cnotmatch ('^' + $id + ': ') -or
                ($paths | Where-Object { $_ -notin $manualScope })) {
                throw "Cambios ajenos al punto de control en el commit $commit."
            }
            if ($uiMode -eq 'manual' -and @($paths | Where-Object { $_ -clike 'frontend/*' }).Count) {
                if ($acceptForModule) {
                    throw "El frontend cambió desde que se solicitó la aceptación. Usa -Modulo $id -ResolverParada para actualizar el candidato."
                }
                $journal.ui = 'pendiente'
                $journal.uiPhase = 5
                $journal.uiSnapshot = @(Get-Snapshot -FrontendOnly)
                $journal.uiProductSnapshot = @(Get-BrowserProductSnapshot)
                $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
            }
            $run.commit = $commit
        }
    }
    $exceptions = $operatorFiles
    if ($resolveForModule -and $run.parada_dura -in @('pruebas', 'limite_correcciones', 'evidencia_cierre')) {
        $exceptions += @($journal.scope | Where-Object { $_ })
    }
    if ($reviewer -eq 'manual' -and $run.estado -in @('parado', 'pendiente') -and (Test-PanelReviewChange)) {
        $exceptions += $reviewRelative
    }
    $saved = @($journal.snapshot | Where-Object {
        $line = $_
        !($exceptions | Where-Object { $line -match ('\s' + [regex]::Escape($_) + '(?:\s|$)') })
    })
    if (($saved -join $nl) -cne (@(Get-Snapshot $exceptions) -join $nl)) {
        throw 'Cambios ajenos al punto de control. Revisa git status antes de reanudar.'
    }
}

function Get-CodexArgs($Phase, $OutputPath, $Prompt, [switch]$ReadOnly) {
    $profile = $phaseProfiles[[string]$Phase]
    if ($profile.model -cnotmatch '^gpt-\d+(?:\.\d+)*-sol$') { throw "La fase $Phase requiere un modelo Sol de Codex." }
    $isReadOnly = $ReadOnly -or $Phase -eq 4
    $sandbox = if ($isReadOnly) { 'read-only' } else { 'workspace-write' }
    $arguments = @('exec', '-C', $repo, '--sandbox', $sandbox, '-m', $profile.model, '-o', $OutputPath)
    if ($profile.reasoningEffort -ne 'default') {
        $arguments += @('-c', ('model_reasoning_effort="{0}"' -f $profile.reasoningEffort))
    }
    if ($autonomous) { $arguments += @('-c', 'approval_policy="never"') }
    if ($isReadOnly) { $arguments += '--ephemeral' }
    $arguments + $Prompt
}

function Invoke-Logged($Executable, [string[]]$Arguments, $Trace, [string]$InputText) {
    $recordActivity = {
        if ($panelPath -and [DateTimeOffset]::UtcNow -ge $script:nextPanelActivity) {
            $script:nextPanelActivity = [DateTimeOffset]::UtcNow.AddSeconds(5)
            try { Write-Text "$panelPath.actividad" ([DateTimeOffset]::UtcNow.ToString('o')) } catch {}
        }
        $_
    }
    if ($PSBoundParameters.ContainsKey('InputText')) {
        $output = $InputText | & $Executable @Arguments 2>&1 | ForEach-Object -Process $recordActivity
    } else {
        $output = & $Executable @Arguments 2>&1 | ForEach-Object -Process $recordActivity
    }
    $code = $LASTEXITCODE
    $body = $output -join $nl
    Write-Text $Trace ($body + $nl)
    [pscustomobject]@{ Code = $code; Text = $body }
}

function Update-Roadmap($Moment, $StopReason, $StopModule) {
    if ($Simulacro) {
        Write-Host 'node scripts/roadmap/build.mjs'
        return
    }

    $previousExit = $global:LASTEXITCODE
    $trace = Join-Path $logs 'roadmap.log'
    try {
        $arguments = @('scripts/roadmap/build.mjs')
        if ($StopReason) { $arguments += @('--pausa-tanda', $StopReason, $StopModule) }
        $output = & node @arguments 2>&1
        if ($LASTEXITCODE -ne 0) { throw "Node salió con código $LASTEXITCODE. $($output -join $nl)" }
        if ($output) { Write-Host ($output -join $nl) }
    } catch {
        $warning = "Aviso del panel ($Moment): $($_.Exception.Message)"
        Write-Warning $warning -WarningAction Continue
        try {
            [void][IO.Directory]::CreateDirectory($logs)
            $timestamp = [DateTimeOffset]::Now.ToString('o')
            Add-Content -LiteralPath $trace -Encoding utf8 -Value "[$timestamp] $warning"
        } catch {
            Write-Warning "No se pudo escribir el aviso del panel en $trace. $($_.Exception.Message)" -WarningAction Continue
        }
    } finally {
        $global:LASTEXITCODE = $previousExit
    }
}

function Get-PhaseLimitReason {
    "Límite de fases ($HastaFase) alcanzado. Pendiente la fase $($run.fase)."
}

function Assert-Process($Result, $Label, $Trace, $ModelId) {
    if ($Result.Code -eq 0) { return }
    if ($Label -like 'Codex *' -and (Test-CodexUsageLimit $Result.Text)) {
        $failure = [InvalidOperationException]::new("$Label alcanzó el límite de uso. Consulta $Trace.")
        $failure.Data['CodexUsageLimit'] = $true
        throw $failure
    }
    if ($Label -like 'Codex *' -and $Result.Text -match 'model_not_found|model.{0,100}(not supported|not available|does not exist)') {
        throw ('{0}: el modelo configurado «{1}» no está disponible. Corrige el modelo de la fase en docs/tanda.md y consulta {2}.' -f $Label, $ModelId, $Trace)
    }
    $cause = switch -Regex ($Result.Text) {
        'Windows sandbox.*(?:failed|error)|(?:sandbox|elevated).{0,40}helper|CreateProcessAsUserW|sandbox setup failed' { 'fallo de arranque del sandbox de Windows'; break }
        'authentication (?:failed|required)|unauthorized|invalid_api_key|status.{0,15}\b401\b|please log in|not logged in|not authenticated' { 'error de autenticación'; break }
        'usage.limit|quota.{0,25}(?:exceed|exhaust)|rate.limit.{0,40}(?:exceed|reached)|Too Many Requests|(?:HTTP|status|response).{0,30}\b429\b' { 'cuota o límite de solicitudes'; break }
        'connection (?:reset|timed out)|ECONNRESET|ETIMEDOUT|temporarily unavailable|(?:HTTP|status|response).{0,30}\b5(?:00|02|03|04)\b' { 'fallo transitorio de transporte'; break }
        default { 'error de ejecución' }
    }
    $failure = [InvalidOperationException]::new(('{0}: {1} (salida {2}). Consulta {3}.' -f $Label, $cause, $Result.Code, $Trace))
    if ($Label -like 'Codex *' -and $cause -in @('cuota o límite de solicitudes', 'fallo transitorio de transporte')) {
        $failure.Data['AutoTransient'] = $true
    }
    throw $failure
}

function Invoke-Codex($Phase, $Prompt, [string[]]$Allowed, [string]$Suffix = '', [switch]$KeepFrontend) {
    if (!$autonomous -or $Phase -eq 4) {
        return Invoke-CodexOnce $Phase $Prompt $Allowed $Suffix -KeepFrontend:$KeepFrontend
    }
    $key = "codex-f$Phase$Suffix"
    if ($Phase -eq 5 -and $Suffix -ceq '-correccion' -and !$journal.proposal) {
        return Invoke-WithAutoRetry $key {
            Invoke-CodexOnce $Phase $Prompt $Allowed $Suffix -KeepFrontend:$KeepFrontend
        }
    }
    $proposalFile = Join-Path $logs "$id-propuesta.json"
    $instruction = @(
        'Antes de proponer nada, compara el alcance con docs/decisions.md, docs/cola-decisiones.md, architecture_and_requirements.md y la ficha. Aplica los acuerdos existentes; no vuelvas a preguntarlos, incluido R11 para M08.'
        "Solo detén la parte afectada si falta una regla importante del flujo principal de estudio y hay dos o tres opciones realmente viables que cambian cómo estudia el usuario. Escribe una propuesta JSON en $proposalFile; avanza antes en el trabajo independiente que ya esté autorizado."
        'Para esa consulta usa categoria flujo-principal. Describe qué regla falta y qué cambia para quien estudia. Cada opción lleva id, texto y razon sobre su efecto para el usuario. La recomendación va primero. Usa un id estable por requisito, sin número de módulo o fase, y reutiliza el id de la cola para el mismo requisito.'
        'Decide detalles de interfaz, funciones secundarias y soluciones de seguridad, protección, integridad y persistencia dentro del alcance. Si hay una decisión técnica relevante que el ejecutor deba registrar, usa tecnica, con la alternativa recomendada primero. No cambies políticas acordadas, borres datos ni amplíes permisos, costes o alcance sin autorización.'
        'Campos: id, pregunta, categoria, modulos y opciones. modulos indica IDs Mxx, tramos Mxx–Myy o todos. No se exige ninguna propuesta por fase.'
        'Si se registra una decisión provisional, la siguiente sesión retomará esta misma fase desde el registro.'
    ) -join $nl
    if ($journal.proposal) {
        if ($journal.proposal.step -cne $key) { throw 'La propuesta guardada corresponde a otro paso.' }
        Resolve-ProposedDecision $journal.proposal.value
    }
    do {
        if (Test-Path -LiteralPath $proposalFile) { Remove-Item -LiteralPath $proposalFile }
        $response = Invoke-WithAutoRetry $key {
            Invoke-CodexOnce $Phase ($Prompt + $nl + $instruction) $Allowed $Suffix -KeepFrontend:$KeepFrontend
        }
        if (!(Test-Path -LiteralPath $proposalFile -PathType Leaf)) { return $response }
        try {
            $proposal = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($proposalFile)) -AsHashtable
        } catch {
            Stop-Auto 'formato' "Propuesta de decisión inválida en $proposalFile." 'Revisa la propuesta antes de continuar.'
        }
        $journal.proposal = @{ step = $key; value = $proposal }
        Save-Run 'en curso' 'Propuesta guardada; falta resolverla.' -Remember
        Resolve-ProposedDecision $proposal
    } while ($true)
}

function Invoke-CodexOnce($Phase, $Prompt, [string[]]$Allowed, [string]$Suffix, [switch]$KeepFrontend) {
    Invoke-WithQuotaRecovery "Codex fase $Phase$Suffix" {
        Invoke-CodexAttempt $Phase $Prompt $Allowed $Suffix -KeepFrontend:$KeepFrontend
    }
}

function Invoke-CodexAttempt($Phase, $Prompt, [string[]]$Allowed, [string]$Suffix, [switch]$KeepFrontend) {
    Assert-PanelRunning
    $technicalCorrection = $autonomous -and $Phase -eq 5 -and $Suffix -ceq '-correccion'
    if ($autonomous -and $Phase -eq 5) {
        Assert-ClosePreflight $Allowed $journal.base
        if ($technicalCorrection -and $journal.retry.key -cne "codex-f$Phase$Suffix" -and
            $journal.correctionQuotaBase -cne $run.commit) {
            Register-CloseCorrectionAttempt @(Get-CloseFindingRecords $run.commit)
            $journal.correctionBase = $run.commit
            Save-Run 'en curso' 'Corrección preparada para los hallazgos abiertos.' -Remember
        }
    }
    $description = if ($Suffix -eq '-correccion') { 'Codex está corrigiendo los hallazgos de revisión.' }
        elseif ($Phase -eq 5) { 'Codex está preparando el informe de cierre.' }
        else { 'Sesión de Codex iniciada para esta fase.' }
    Write-PanelProgress $description
    $name = "$id-f$Phase$Suffix"
    $outputFile = Join-Path $logs "$name.md"
    $trace = Join-Path $logs "$name.log"
    if (Test-Path -LiteralPath $outputFile) { Remove-Item -LiteralPath $outputFile }
    $head = Invoke-Git rev-parse HEAD
    $before = (Get-FileHash -LiteralPath $runPath).Hash
    $index = (Invoke-Git diff --cached --raw --no-renames) -join $nl
    $frontendBefore = if ($KeepFrontend) { (Get-Snapshot -FrontendOnly) -join $nl }
    $criteria = if (($autonomous -or $KeepFrontend) -and $Phase -in @(2, 3, 5)) { Get-AcceptanceSection }
    $controls = if ($autonomous) { (Get-ControlSnapshot -AllowScope:($Phase -eq 1)) -join $nl }
    $arguments = Get-CodexArgs $Phase $outputFile $Prompt
    $result = Invoke-Logged $codexExecutable $arguments $trace
    if ($autonomous -and $Phase -eq 5) {
        $step = if ($Suffix -ceq '-correccion') { 'correccion' } else { 'informe' }
        Save-CloseUsage $step $Phase $result
    }
    if ((Invoke-Git rev-parse HEAD) -ne $head) { throw 'Cambió HEAD fuera del commit controlado por el ejecutor.' }
    if (!(Test-Path -LiteralPath $runPath) -or (Get-FileHash -LiteralPath $runPath).Hash -ne $before) {
        throw "Un proceso externo modificó $runRelative."
    }
    if ($index -cne ((Invoke-Git diff --cached --raw --no-renames) -join $nl)) {
        throw 'El índice de Git cambió durante la fase.'
    }
    Assert-Scope $Allowed -AllowRun
    if ($autonomous -and $controls -cne ((Get-ControlSnapshot -AllowScope:($Phase -eq 1)) -join $nl)) {
        Stop-Auto 'alcance' 'Codex modificó archivos de gobierno, la rama o las referencias.' 'Inspecciona Git y los registros antes de reanudar.'
    }
    if ($null -ne $criteria -and $criteria -cne (Get-AcceptanceSection)) {
        Stop-Auto 'alcance' 'La fase cambió los criterios de aceptación establecidos.' 'Comprueba la ficha y restaura los criterios aprobados antes de continuar.'
    }
    if ($KeepFrontend -and $frontendBefore -cne ((Get-Snapshot -FrontendOnly) -join $nl)) {
        throw 'El frontend cambió durante la fase 3. Restaura el diff de interfaz anterior a esta fase.'
    }
    if ($result.Code -ne 0 -and $Phase -ne 4) {
        Save-Run 'en curso' 'Ejecución interrumpida dentro del alcance.' -Remember
    }
    Assert-PanelRunning
    $hasProposal = $autonomous -and $Phase -ne 4 -and (Test-Path -LiteralPath (Join-Path $logs "$id-propuesta.json") -PathType Leaf)
    try {
        Assert-Process $result "Codex $id fase $Phase" $trace $phaseProfiles[[string]$Phase].model
    } catch {
        if ($technicalCorrection -and $_.Exception.Data['CodexUsageLimit']) {
            $journal.correctionQuotaBase = $run.commit
            Save-Run 'en curso' 'Corrección pendiente por cuota de Codex.' -Remember
        } elseif ($technicalCorrection) {
            $journal.correctionQuotaBase = $null
        }
        if (!$hasProposal -or !($_.Exception.Data['AutoTransient'] -or $_.Exception.Data['CodexUsageLimit'])) { throw }
        if ($_.Exception.Data['CodexUsageLimit']) { $quota.requireFull = $true }
        $batch.events.Add("$id · se conservó una propuesta antes de la interrupción. $trace")
    }
    if ($technicalCorrection) { $journal.correctionQuotaBase = $null }
    if ($hasProposal) { return '' }
    if (!(Test-Path -LiteralPath $outputFile -PathType Leaf)) { throw "Codex no produjo $outputFile." }
    $milestone = switch ($Phase) {
        1 { 12 }
        2 { 30 }
        3 { 50 }
        5 { if ($Suffix -eq '-correccion') { 84 } else { 96 } }
        default { -1 }
    }
    Write-PanelProgress 'Codex entregó el resultado. Comprobando los cambios.' $milestone
    return [IO.File]::ReadAllText($outputFile).Trim()
}

function Get-PhasePrompt($Phase, $Extra = '') {
    $uiInstructions = if ($uiMode -eq 'automática' -and $Phase -in @(1, 2)) {
        "Si hay cambios de interfaz, incluye frontend/e2e/$id.json en el alcance y sigue frontend/e2e/README.md para automatizar los criterios comprobables."
    }
    $phaseText = [IO.File]::ReadAllText((Join-Path $repo "docs/fases/fase$Phase.md"))
    @(
        "Fase $Phase — $id. Trabaja únicamente en este módulo."
        "Ficha: $ficha. Autorización: docs/tanda.md. Aplica AGENTS.md."
        'El ejecutor administra Git, docs/runs y docs/reviews. No hagas staging, commits, push, cambios de configuración, cambios de referencias ni borrado de datos. Usa solo datos de prueba sintéticos.'
        $phaseText
        if ($uiInstructions) { $uiInstructions }
        $Extra
    ) -join $nl
}

function Test-Product($Phase, $Suffix = '') {
    Write-PanelProgress 'Ejecutando las pruebas del proyecto.'
    Assert-PanelRunning
    $before = @(Get-Snapshot)
    $controls = (Get-ControlSnapshot) -join $nl
    $runHash = (Get-FileHash -LiteralPath $runPath).Hash
    $head = Invoke-Git rev-parse HEAD
    $commands = @(
        @{ Folder = 'backend'; Exe = '.\.venv\Scripts\python.exe'; Args = @('-m', 'pytest', '-q', '-s') }
        @{ Folder = 'frontend'; Exe = 'npm.cmd'; Args = @('run', 'build') }
    )
    $failed = @()
    foreach ($command in $commands) {
        $trace = Join-Path $logs "$id-f$Phase$Suffix-$($command.Folder).log"
        Push-Location -LiteralPath (Join-Path $repo $command.Folder)
        try {
            if (!(Get-Command $command.Exe -ErrorAction SilentlyContinue)) {
                Write-Text $trace "No se encontró $($command.Exe)."
                $failed += $command.Folder
                continue
            }
            $result = Invoke-Logged $command.Exe $command.Args $trace
            if ($result.Code -ne 0) { $failed += $command.Folder }
        } finally {
            Pop-Location
        }
    }
    if ((Invoke-Git rev-parse HEAD) -ne $head -or ($before -join $nl) -cne (@(Get-Snapshot) -join $nl) -or
        $controls -cne ((Get-ControlSnapshot) -join $nl) -or
        !(Test-Path -LiteralPath $runPath) -or (Get-FileHash -LiteralPath $runPath).Hash -cne $runHash) {
        throw 'El árbol de Git cambió durante las pruebas.'
    }
    $run.pruebas = if ($failed) { 'fallo' } else { 'ok' }
    Assert-PanelRunning
    $failed
}

function Get-RetrySuffix($Attempt) {
    switch ($Attempt) {
        0 { return '' }
        1 { return '-reintento' }
        default { return "-reintento$Attempt" }
    }
}

function Assert-Tests($Phase) {
    for ($attempt = 0; $attempt -le $retries; $attempt++) {
        $failures = @(Test-Product $Phase (Get-RetrySuffix $attempt))
        if (!$failures) {
            if ($attempt) { $batch.events.Add("$id · fase $Phase · pruebas recuperadas tras un fallo. Consulta $logs.") }
            return
        }
    }
    Stop-Auto 'pruebas' "Pruebas fallidas en $($failures -join ', ') tras $($retries + 1) intento(s)." "Revisa $logs, corrige el fallo y confirma la resolución."
}

function Get-CommitPaths($Commit) {
    $names = (Invoke-Git diff-tree --no-commit-id --name-only --no-renames -z -r $Commit) -join $nl
    $names.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)
}

function New-ModuleCommit($Subject, [string[]]$Allowed, [switch]$IncludeRun, [string[]]$ExceptPaths = @()) {
    Assert-PanelRunning
    Assert-Scope $Allowed -AllowRun
    Assert-Decisions
    $paths = @(Get-Changed | Where-Object { $_.Path -cnotin $ExceptPaths -and ($IncludeRun -or $_.Path -ne $runRelative) } | ForEach-Object Path)
    if (!$paths) { throw 'No hay cambios comprobados para el commit.' }
    $parent = Invoke-Git rev-parse HEAD
    $literalPaths = @($paths | ForEach-Object { ":(literal)$_" })
    Invoke-Git add -A -- @literalPaths | Out-Host
    $expectedTree = Invoke-Git write-tree
    Invoke-Git commit --only -m $Subject -- @literalPaths | Out-Host
    $commit = Invoke-Git rev-parse HEAD
    $actualParent = Invoke-Git show -s '--format=%P' $commit
    $actualSubject = Invoke-Git show -s '--format=%s' $commit
    $actualPaths = @(Get-CommitPaths $commit)
    if ($commit -eq $parent -or $actualParent -ne $parent -or $actualSubject -cne $Subject -or
        (Invoke-Git rev-parse ($commit + '^{tree}')) -ne $expectedTree -or
        (Compare-Object @($paths | Sort-Object) @($actualPaths | Sort-Object))) {
        throw "El commit nuevo no coincide con el alcance comprobado: $commit."
    }
    if ($IncludeRun -and @(Get-Changed).Count) { throw 'git status no quedó limpio tras el commit.' }
    return $commit
}

function Ensure-ModuleTag {
    $prefix = '{0}: ' -f $id
    $subject = Invoke-Git show -s '--format=%s' $run.commit
    if (!$subject.StartsWith($prefix, [StringComparison]::Ordinal)) {
        throw "El commit de aceptación de $id debe tener el prefijo $prefix"
    }

    $reference = "refs/tags/$id"
    & git -C $repo show-ref --verify --quiet $reference
    if ($LASTEXITCODE -eq 1) {
        Invoke-Git tag --no-sign $id $run.commit | Out-Host
    } elseif ($LASTEXITCODE -ne 0) {
        throw "No se pudo comprobar la etiqueta $id."
    }
    $target = Invoke-Git rev-parse --verify --end-of-options ($reference + '^{commit}')
    if ($target -ne $run.commit) {
        throw "La etiqueta $id ya apunta a otro commit. Se ha conservado."
    }
}

function Get-ReviewResult($Body) {
    $lines = @($Body.Trim() -split '\r?\n')
    $findings = @($lines | Select-Object -Skip 1 | Where-Object { $_ -match '^\s*\d+[.)]\s+' })
    if ($lines[0] -ceq 'OK' -and !$findings) { return 'OK' }
    if ($lines[0] -ceq 'Hallazgos' -and $findings.Count -in (1..3)) { return 'hallazgos' }
    throw 'Formato de revisión inválido: primera línea OK o Hallazgos y hasta tres puntos numerados.'
}

function Get-PanelReviewSection($Target, $Body) {
    "## Revisión de $($Target)`n`n" + ($Body.Trim() -replace "`r`n", "`n") + "`n"
}

function Test-PanelReviewChange {
    $again = $run.fase -eq 5 -and $journal.correction -in @('probada', 'con hallazgos') -and !$journal.verified
    if (($run.fase -ne 4 -or $run.revision -eq 'no aplica') -and !$again) { return $false }
    if (!$journal.base -or !$run.commit) { return $false }
    $change = Get-Changed | Where-Object Path -eq $reviewRelative
    if (!$change -or $change.Status[0] -notin @(' ', '?')) { return $false }

    $suffix = if ($again) { '-verificacion' } else { '' }
    $folder = Join-Path $logs $id
    $binding = Join-Path $folder "objetivo$suffix.txt"
    $resultPath = Join-Path $folder "resultado$suffix.md"
    $target = "$($journal.base)..$($run.commit)"
    if (!(Test-Path -LiteralPath $binding -PathType Leaf) -or
        !(Test-Path -LiteralPath $resultPath -PathType Leaf) -or
        !(Test-Path -LiteralPath $reviewRelative -PathType Leaf) -or
        [IO.File]::ReadAllText($binding) -cne $target) { return $false }

    $body = [IO.File]::ReadAllText($resultPath)
    try { $null = Get-ReviewResult $body } catch { return $false }
    $section = Get-PanelReviewSection $target $body
    $content = $utf8.GetString([IO.File]::ReadAllBytes((Join-Path $repo $reviewRelative)))
    $appendAutonomous = $run.fase -eq 4 -and $run.parada_dura -eq 'revision_desacuerdo'
    if (!$again -and !$appendAutonomous) { return $content -ceq $section }

    $previousHash = $journal.reviewHash
    if (!$previousHash) {
        $pathPattern = '^.{2} ' + [regex]::Escape($reviewRelative) + ' ([0-9a-fA-F]{64}|-)$'
        foreach ($line in $journal.snapshot) {
            if ($line -match $pathPattern) { $previousHash = $Matches[1]; break }
        }
    }
    if ($previousHash -eq '-') { return $content -ceq $section }
    $tail = "`n" + $section
    if (!$previousHash -or !$content.EndsWith($tail, [StringComparison]::Ordinal)) { return $false }

    $prior = $content.Substring(0, $content.Length - $tail.Length)
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try {
        $hash = [BitConverter]::ToString($sha256.ComputeHash($utf8.GetBytes($prior))).Replace('-', '')
        return $hash -eq $previousHash
    } finally {
        $sha256.Dispose()
    }
}

function Invoke-Review([switch]$Again, [string]$DeltaBase) {
    Assert-PanelRunning
    if ($autonomous) {
        $base = if ($DeltaBase) { $DeltaBase } else { $journal.base }
        Assert-ClosePreflight $closeAllowed $base -Review
        if ($run.fase -eq 5 -and !$DeltaBase) { Assert-CloseFullReviewEvidence }
        $pair = Invoke-AutoReview $base -Delta:([bool]$DeltaBase)
        $report = Join-Path $repo $reviewRelative
        $previous = if (Test-Path -LiteralPath $report) { [IO.File]::ReadAllText($report).TrimEnd() }
        if (!$previous -or !$previous.Contains($pair.Body, [StringComparison]::Ordinal)) {
            $prefix = if ($previous) { $previous + $nl * 2 } else { '' }
            Write-Text $report ($prefix + $pair.Body + $nl)
        }
        $journal.lastCloseReview = $run.commit
        $batch.evidence.Add($reviewRelative)
        if ($pair.Status -eq 'desacuerdo') {
            Save-Run 'en curso' 'Informes independientes conservados.' -Remember
            if ($run.fase -eq 5 -and $pair.Insufficient) {
                Stop-Auto 'evidencia_cierre' 'La revisión del candidato requiere evidencia adicional.' $pair.Action
            }
            Stop-Auto 'revision_desacuerdo' 'La revisión requiere resolver una discrepancia o aportar evidencia.' $pair.Action
        }
        if (!$Again -and !$DeltaBase) { $journal.initialReview = $pair.Body }
        if (!$DeltaBase -and $pair.Status -ceq 'OK') { $journal.reviewedAuto = $run.commit }
        Save-Run 'en curso' 'Revisión del candidato registrada.' -Remember
        return $pair.Status
    }
    $head = Invoke-Git rev-parse HEAD
    $reviewedCommit = $run.commit
    $suffix = if ($Again) { '-verificacion' } else { '' }
    $before = @(Get-Snapshot)
    $context = "Base: $($journal.base). Final: $reviewedCommit. Lee context.md y la ficha; revisa el diff entre estas referencias."
    $reviewPrompt = Get-PhasePrompt 4 $context
    switch ($reviewer) {
        'manual' {
            $manualFolder = Join-Path $logs $id
            [void][IO.Directory]::CreateDirectory($manualFolder)
            $packet = Join-Path $manualFolder 'revision.md'
            $manualResult = Join-Path $manualFolder "resultado$suffix.md"
            $binding = Join-Path $manualFolder "objetivo$suffix.txt"
            $target = "$($journal.base)..$reviewedCommit"
            $newTarget = !(Test-Path -LiteralPath $binding) -or [IO.File]::ReadAllText($binding) -ne $target
            if ($newTarget -or !(Test-Path -LiteralPath $packet)) {
                & (Join-Path $repo 'scripts/revision.ps1') -Base $journal.base -Final $reviewedCommit -OutputPath $packet | Out-Host
                if ($newTarget -and (Test-Path -LiteralPath $manualResult)) { Remove-Item -LiteralPath $manualResult }
                Write-Text $binding $target
            }
            if (!(Test-Path -LiteralPath $manualResult -PathType Leaf)) {
                $run.revision = 'pendiente'
                throw "Revisión manual pendiente. Lee $packet y guarda la respuesta en $manualResult."
            }
            $body = [IO.File]::ReadAllText($manualResult).Trim()
        }
        'claude' {
            Wait-ForQuota 'Revisión de Claude'
            if (!(Get-Command claude -CommandType Application -ErrorAction SilentlyContinue)) { throw 'Claude no está instalado.' }
            $trace = Join-Path $logs "$id-f4$suffix.log"
            $inputs = @(
                $reviewPrompt
                [IO.File]::ReadAllText((Join-Path $repo 'AGENTS.md'))
                [IO.File]::ReadAllText((Join-Path $repo 'context.md'))
                [IO.File]::ReadAllText((Join-Path $repo $ficha))
                (Invoke-Git diff --no-color --no-ext-diff --no-textconv $journal.base $reviewedCommit --) -join $nl
            ) -join ($nl * 2)
            $result = Invoke-Logged 'claude' $claudeArgs $trace $inputs
            Assert-Process $result 'Claude' $trace
            $body = $result.Text.Trim()
            Write-Text (Join-Path $logs "$id-f4$suffix.md") ($body + $nl)
        }
        'codex' {
            $body = Invoke-Codex 4 $reviewPrompt @($decisionFiles + $reviewRelative) $suffix
        }
    }
    if ((Invoke-Git rev-parse HEAD) -ne $head -or
        ($before -join $nl) -cne (@(Get-Snapshot) -join $nl)) {
        throw 'La revisión de solo lectura cambió el árbol de trabajo.'
    }
    $result = Get-ReviewResult $body
    $target = "$($journal.base)..$reviewedCommit"
    $previous = if (Test-Path -LiteralPath $reviewRelative -PathType Leaf) {
        [IO.File]::ReadAllText((Join-Path $repo $reviewRelative))
    }
    if ($reviewer -eq 'manual' -and $previous) {
        $section = Get-PanelReviewSection $target $body
        if (($previous -replace "`r`n", "`n").EndsWith($section, [StringComparison]::Ordinal)) {
            return $result
        }
    }
    $report = "## Revisión de $target$nl$nl$body$nl"
    if ($Again -and $previous) {
        $report = $previous.TrimEnd() + $nl * 2 + $report
    }
    Write-Text (Join-Path $repo $reviewRelative) $report
    return $result
}

function Show-Plan($Phase) {
    $extra = if ($Phase -eq 1) { "Ruta para guardar la lista de alcance: scripts/auto/logs/$id-alcance.txt." } else { '' }
    $prompt = Get-PhasePrompt $Phase $extra
    if ($Phase -eq 4) {
        if ($autonomous) {
            $profile = $phaseProfiles['4']
            Write-Host "Dos sesiones codex exec --sandbox read-only con $($profile.model) · esfuerzo $($profile.reasoningEffort) y esquemas, sobre el mismo rango."
            return
        }
        $prompt = "Si la fase 3 requiere revisión. $prompt"
        switch ($reviewer) {
            'manual' { Write-Host ('& scripts/revision.ps1 -Base <base> -Final <commit> -OutputPath "scripts/auto/logs/{0}/revision.md"' -f $id); return }
            'claude' { Write-Host ('<prompt y diff> | claude ' + ($claudeArgs -join ' ')); return }
        }
    }
    $arguments = Get-CodexArgs $Phase (Join-Path $logs "$id-f$Phase.md") $prompt
    $quoted = $arguments | ForEach-Object { "'" + $_.Replace("'", "''") + "'" }
    $command = if ($codexExecutable -eq 'codex') { 'codex' } else { "& '" + $codexExecutable.Replace("'", "''") + "'" }
    Write-Host ($command + " " + ($quoted -join ' '))
}

function Read-Scope($Path) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Falta el alcance de fase 1 en $Path." }
    foreach ($entry in Get-Content -LiteralPath $Path) {
        $path = $entry.Trim().Replace('\', '/')
        if ($path -eq $ficha -or !$path) { continue }
        if ($path -ne 'README.md' -and ($path -notmatch '^(backend|frontend|docs|scripts|shared|contracts)/[^:*?"<>|]+$' -or
            $path -match '(?:^|/)\.|/$|^(?:docs/(?:fases|reviews|runs|modules)/|docs/(?:tanda|roadmap)\.(?:md|html)$|scripts/(?:auto/|revision\.ps1$))') -or
            (Test-Path -LiteralPath $path -PathType Container)) {
            throw "Ruta de alcance inválida: $path."
        }
        if ($autonomous -and $path -cmatch '^(?:scripts/(?:auto|panel|roadmap)/|docs/(?:informes/|evidence/M[0-9]{2}/|acceptance/|cola-decisiones\.md$|decisions\.md$|pendientes\.md$|operacion-autonoma\.md$|decisiones-flujo\.md$|analisis-autonomia\.md$))') {
            Stop-Auto 'alcance' "Ruta de gobierno propuesta en el alcance: $path." 'Corrige la ficha y el alcance del módulo.'
        }
        $path
    }
}

function Test-AutoReviewResume($Entry) {
    return $autonomous -and $Entry.fase -eq 5 -and $Entry.parada_dura -ceq 'hallazgos_persistentes'
}

function Invoke-Module {
    $hasCheckpoint = Test-Path -LiteralPath $journalPath
    $journal = if ($hasCheckpoint) {
        Get-Content -Raw -LiteralPath $journalPath | ConvertFrom-Json -AsHashtable
    } else {
        @{ head = Invoke-Git rev-parse HEAD; snapshot = @(); base = $null; scope = @()
            phase2 = 0; correction = ''; verified = $false; closing = '' }
    }

    try {
        if ($resolveForModule -and $run.decision_ids -and !(Test-DecisionResolution $id $run (Read-TandaDecisions))) {
            $resolveForModule = $false
        }
        if ($run.parada_dura -and !$resolveForModule -and !($acceptForModule -and $run.parada_dura -eq 'aceptacion_humana') -and !$Fallo) {
            $batch.result = 'parada dura'
            $batch.message = $run.motivo
            $batch.exitCode = 2
            $batch.pending.Add("$($run.pendiente_id) · $id · $($run.motivo)")
            Write-Host "$id — $($run.motivo) Consulta docs/pendientes.md."
            return
        }
        if ($hasCheckpoint) {
            Restore-TandaModule @(Get-OtherManagedRunPaths)
            if ($autonomous -and $run.fase -in @(4, 5)) {
                $allowedAtResume = @($ficha, $reviewRelative) + $decisionFiles + @($journal.scope) + @($journal.evidence)
                if ($journal.closing -or $journal.verified -or (Test-CloseFinalReview)) { $allowedAtResume += 'context.md' }
                Assert-CloseTree $allowedAtResume
            }
            Assert-Resume
        } else {
            Assert-Scope $decisionFiles
            if ($run.fase -ne 1) {
                $journal = $null
                throw "Falta el punto de control $journalPath para reanudar $id."
            }
            $journal.snapshot = @(Get-Snapshot)
        }
        Assert-PanelRunning
        if ($Fallo) {
            Register-UIFailure
            return
        }
        Invoke-DecisionBoundary
        Assert-Decisions
        $resumeCorrection = Test-AutoReviewResume $run
        if ($resumeCorrection -and ($journal.correction -cne 'con hallazgos' -or $run.revision -cne 'hallazgos' -or $journal.verified)) {
            Stop-Auto 'alcance' 'El punto de control de la revisión no permite reanudar la corrección.' 'Comprueba el registro y las evidencias de la revisión.'
        }
        if ($resolveForModule -and !$autonomous -and $reviewer -eq 'manual' -and
            $run.parada_dura -in @('hallazgos_persistentes', 'aceptacion_humana') -and $run.fase -eq 5 -and
            $uiMode -eq 'manual' -and $journal.uiPhase -eq 5 -and $journal.ui -eq 'pendiente') {
            $journal.head = Invoke-Git rev-parse HEAD
            if ($run.parada_dura -eq 'aceptacion_humana') { Save-Run 'parado' $uiWaitReason }
            Show-UIAcceptance
            Stop-Auto 'aceptacion_humana' $uiWaitReason "Prueba los criterios de $ficha y usa Aceptar $id antes de la revisión manual."
        }
        if ($autonomous -and $resolveForModule -and $run.parada_dura -in @('limite_correcciones', 'evidencia_cierre')) {
            $newEvidence = @(Get-Changed | Where-Object { $_.Path -cin $journal.scope })
            if (!$newEvidence.Count) {
                $batch.result = 'parada dura'
                $batch.exitCode = 2
                $batch.message = 'Incorpora la corrección o la prueba al árbol de trabajo dentro del alcance antes de confirmar.'
                $batch.pending.Add("$($run.pendiente_id) · $id · $($batch.message)")
                Write-Host $batch.message
                return
            }
            if ($run.parada_dura -eq 'limite_correcciones' -or !$journal.correctionBase) {
                $journal.correctionBase = $run.commit
            }
            $journal.correction = 'preparada'
            $journal.verified = $false
        }
        if (!$resumeCorrection -and $resolveForModule -and $run.parada_dura -in @('revision_desacuerdo', 'hallazgos_persistentes') -and
            ($autonomous -or $reviewer -ne 'manual' -or !(Test-PanelReviewChange))) {
            $batch.result = 'parada dura'
            $batch.exitCode = 2
            $batch.message = 'Guarda el resultado manual del rango y luego confirma. Requiere Autónomo: no y Revisor: manual.'
            $batch.pending.Add("$($run.pendiente_id) · $id · $($run.motivo)")
            Write-Host $batch.message
            return
        }
        if ($resolveForModule -and $run.parada_dura -and $run.parada_dura -ne 'aceptacion_humana') {
            Complete-Pending $run.pendiente_id
            if ($run.parada_dura -ne 'cuota_agotada') { $journal.proposal = $null }
            $run.parada_dura = $null
            $run.pendiente_id = $null
            $run.decision_ids = $null
            $journal.retry = $null
            $run.reintento = $null
            $resumeReason = if ($resumeCorrection) { 'Se retoma la corrección automática desde la última revisión.' }
                else { 'Resolución confirmada por el operador.' }
            Save-Run 'pendiente' $resumeReason -Remember
        }
        $phaseAllowed = @($ficha) + $decisionFiles
        $scopeFile = Join-Path $logs "$id-alcance.txt"
        $closureFiles = @('context.md', $reviewRelative) + $decisionFiles
        if ($journal.ui -eq 'pendiente' -and $run.fase -in @(3, 5)) {
            if (!$acceptForModule) {
                if (!$run.parada_dura) {
                    Show-UIAcceptance
                    Stop-Auto 'aceptacion_humana' $uiWaitReason "Prueba los criterios de $ficha y usa Aceptar $id."
                }
                $batch.result = 'parada dura'
                $batch.exitCode = 2
                $batch.message = $uiWaitReason
                $batch.pending.Add("$($run.pendiente_id) · $id · $uiWaitReason")
                return
            }
            if (($journal.uiSnapshot -join $nl) -cne ((Get-Snapshot -FrontendOnly) -join $nl) -or
                ($journal.uiFicha -and $journal.uiFicha -cne (Get-FileHash -LiteralPath $ficha).Hash)) {
                Stop-Auto 'alcance' 'El frontend o la ficha cambió desde que se solicitó la aceptación.' 'Revisa el diff y el punto de control antes de volver a verificar la UI.'
            }
            $journal.ui = 'aceptada'
            Complete-Pending $run.pendiente_id
            $run.parada_dura = $null
            $run.pendiente_id = $null
            Save-Run 'pendiente' 'Aceptación en navegador registrada.' -Remember
        } elseif ($run.fase -eq 3 -and !$run.commit -and $uiMode -eq 'manual' -and
            $journal.ui -ne 'aceptada' -and (Get-Snapshot -FrontendOnly)) {
            Stop-ForUIAcceptance
        }
        for ($phase = [int]$run.fase; $phase -le $HastaFase; $phase++) {
            Assert-PanelRunning
            Assert-PlanAuthorization
            Invoke-DecisionBoundary
            Assert-Decisions
            Save-Run 'en curso' "Fase $phase en curso." -Remember
            Write-Host "$id — fase $phase"
            $moduleFiles = $phaseAllowed + @($journal.scope | Where-Object { $_ }) + @($journal.evidence | Where-Object { $_ })
            $closeAllowed = $moduleFiles + $reviewRelative
            switch ($phase) {
                1 {
                    if (Test-Path -LiteralPath $scopeFile) { Remove-Item -LiteralPath $scopeFile }
                    $prompt = Get-PhasePrompt 1 "Ruta para guardar la lista de alcance: scripts/auto/logs/$id-alcance.txt."
                    $null = Invoke-Codex 1 $prompt $phaseAllowed
                    Save-Run 'en curso' 'Preparación comprobada.' -Remember
                    Assert-Decisions
                    if (!(Test-Path -LiteralPath $ficha -PathType Leaf)) { throw "Falta la ficha $ficha." }
                    $journal.scope = @(Read-Scope $scopeFile | Sort-Object -Unique)
                }
                2 {
                    while ($true) {
                        if ($journal.phase2 -gt 0) {
                            $failures = @(Test-Product 2 (Get-RetrySuffix ($journal.phase2 - 1)))
                            Assert-Scope $moduleFiles -AllowRun
                            if (!$failures) {
                                if ($journal.phase2 -gt 1) { $batch.events.Add("$id · fase 2 · pruebas recuperadas tras corrección. Consulta $logs.") }
                                break
                            }
                            if ($journal.phase2 -ge (1 + $retries)) {
                                Stop-Auto 'pruebas' "Pruebas fallidas en $($failures -join ', ') tras $($journal.phase2) intento(s)." "Revisa $logs, corrige el fallo y confirma la resolución."
                            }
                        }
                        $extra = "Archivos previstos para esta fase: $($moduleFiles -join ', ')."
                        if ($journal.phase2 -gt 0) {
                            $extra += " Corrige solo fallos propios; revisa los logs de pruebas de fase 2 para $id."
                        }
                        $attemptSuffix = Get-RetrySuffix $journal.phase2
                        $null = Invoke-Codex 2 (Get-PhasePrompt 2 $extra) $moduleFiles $attemptSuffix
                        $journal.phase2++
                        Save-Run 'en curso' 'Implementación comprobada en Git.' -Remember
                        Assert-Decisions
                    }
                }
                3 {
                    $keepFrontend = $uiMode -in @('manual', 'automática') -or $journal.ui -eq 'aceptada'
                    $frontend = @(Get-Snapshot -FrontendOnly)
                    if (!$run.commit -and $uiMode -eq 'automática' -and (Test-NeedsBrowser $frontend) -and
                        $journal.ui -ne 'aceptada' -and
                        ($journal.ui -ne 'automatica' -or ($journal.uiSnapshot -join $nl) -cne ($frontend -join $nl) -or
                        $journal.uiFicha -cne (Get-FileHash -LiteralPath $ficha).Hash)) {
                        Test-BrowserAcceptance 3
                        $moduleFiles = $moduleFiles + $journal.evidence
                    }
                    $browserApproved = $journal.ui -in @('automatica', 'aceptada')
                    $acceptanceDocs = @($ficha) + $decisionFiles
                    $uiCandidate = if ($browserApproved) { (Get-Snapshot $acceptanceDocs) -join $nl }
                    if (!$journal.subject) {
                        $extra = "Escribe aceptación y marca de revisión en $ficha. El ejecutor verificará las pruebas y creará el commit."
                        if ($journal.ui -eq 'automatica') {
                            $extra += " El ejecutor ya aprobó los criterios de navegador en este candidato. Lee la evidencia: $($journal.evidence -join ', '). Usa esos resultados para la ficha y revisa las comprobaciones técnicas. El navegador se ejecuta fuera del sandbox de esta sesión."
                        } elseif ($journal.ui -eq 'aceptada') {
                            $extra += ' El ejecutor ya registró la aceptación humana en navegador. Conserva el candidato y registra la modalidad.'
                        }
                        $response = Invoke-Codex 3 (Get-PhasePrompt 3 $extra) $moduleFiles -KeepFrontend:$keepFrontend
                        if ($browserApproved -and $uiCandidate -cne ((Get-Snapshot $acceptanceDocs) -join $nl)) {
                            Stop-Auto 'alcance' 'La fase 3 cambió el candidato comprobado en navegador.' 'Compara el diff del módulo con la evidencia antes de reanudar.'
                        }
                        if ($journal.ui -eq 'automatica') { $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash }
                        Save-Run 'en curso' 'Ficha de aceptación comprobada en Git.' -Remember
                        Assert-Decisions
                        $subject = ($response -split '\r?\n')[0]
                        if ($subject -cnotmatch ('^' + $id + ': \S.*$')) { throw "Fase 3 requiere un asunto que comience por $id seguido de dos puntos." }
                        $journal.subject = $subject
                    }
                    $marks = @(Select-String -LiteralPath $ficha -Pattern '^Revisión externa: (sí|no)\s*$')
                    if ($marks.Count -ne 1) {
                        $journal.subject = $null
                        throw "Falta una única marca Revisión externa en $ficha."
                    }
                    $requestedReview = $marks[0].Matches[0].Groups[1].Value -eq 'sí'
                    $run.revision = if ($requestedReview -or $autonomous) { 'pendiente' } else { 'no aplica' }
                    if ($autonomous) { $run.candidato_autonomo = $true }
                    Save-Run 'en curso' 'Aceptación registrada en la ficha.' -Remember
                    Assert-Tests 3
                    if (!$run.commit) {
                        $frontend = @(Get-Snapshot -FrontendOnly)
                        if ($browserApproved -and $uiCandidate -cne ((Get-Snapshot $acceptanceDocs) -join $nl)) {
                            Stop-Auto 'alcance' 'El candidato difiere del comprobado en navegador.' 'Compara el diff del módulo con la evidencia antes de reanudar.'
                        }
                        if ($keepFrontend -and ($journal.uiSnapshot -join $nl) -cne ($frontend -join $nl)) {
                            throw 'El frontend difiere del diff de interfaz autorizado para el commit.'
                        }
                        $base = Invoke-Git rev-parse HEAD
                        $run.commit = New-ModuleCommit $journal.subject $moduleFiles -IncludeRun
                        $journal.base = $base
                    }
                    $matchingPaths = @(foreach ($path in (Get-CommitPaths $run.commit)) {
                        foreach ($pattern in $reviewPatterns) {
                            if ($pattern.IsMatch($path)) {
                                $path
                                break
                            }
                        }
                    })
                    $run.revision_forzada = !$requestedReview -and ($autonomous -or $matchingPaths.Count -gt 0)
                    if ($run.revision_forzada) {
                        $run.revision = 'pendiente'
                        Write-Host "$id — revisión independiente requerida."
                    }
                    Save-Run 'en curso' 'Commit de aceptación verificado.' -Remember
                    if ($autonomous) {
                        $journal.deferTag = $true
                        Save-Run 'en curso' 'Commit candidato a revisión independiente.' -Remember
                    } else { Ensure-ModuleTag }
                }
                4 {
                    if ($autonomous -or $run.revision -ne 'no aplica') { $run.revision = Invoke-Review }
                }
                5 {
                    if ($autonomous -and !$journal.correction -and $run.revision -cne 'hallazgos' -and !(Test-CloseFinalReview)) {
                        $run.revision = Invoke-Review
                        Save-Run 'en curso' 'Revisión autónoma del candidato registrada.' -Remember
                    }
                    if ($autonomous -and $journal.verified -and !(Test-CloseFinalReview)) {
                        $run.revision = Invoke-Review -Again
                        if ($run.revision -cne 'OK') {
                            $journal.verified = $false
                            $journal.correction = 'con hallazgos'
                            Save-Run 'en curso' 'El candidato completo requiere otra corrección.' -Remember
                        }
                    }
                    while (($run.revision -eq 'hallazgos' -or $journal.correction) -and !$journal.verified) {
                        Assert-PanelRunning
                        Assert-PlanAuthorization
                        Invoke-DecisionBoundary
                        Assert-Decisions
                        $allowed = $moduleFiles + $reviewRelative
                        if ($autonomous -and $journal.correction -ceq 'con hallazgos') {
                            $journal.correction = $null
                            $journal.correctionBase = $null
                            Save-Run 'en curso' 'Nueva corrección técnica a partir de la última revisión.' -Remember
                        }
                        if (!$journal.correction) {
                            if ($autonomous) {
                                Assert-ClosePreflight $allowed $journal.base
                                $findings = @(Get-CloseFindingRecords $run.commit)
                                $prompt = Get-CloseCorrectionPrompt $findings
                                $null = Invoke-Codex 5 $prompt $allowed '-correccion'
                            } else {
                                $extra = "Verifica y corrige los hallazgos del último intervalo de $reviewRelative dentro del alcance."
                                $null = Invoke-Codex 5 (Get-PhasePrompt 5 $extra) $allowed '-correccion'
                            }
                            $journal.correction = 'preparada'
                            Save-Run 'en curso' 'Ciclo de corrección verificado en Git.' -Remember
                        }
                        if ($journal.correction -eq 'preparada') {
                            if ($autonomous) { Assert-ClosePreflight $allowed $journal.base }
                            Assert-Tests 5
                            $frontend = @(Get-Snapshot -FrontendOnly)
                            if ($uiMode -eq 'manual' -and $frontend.Count -and
                                ($journal.uiPhase -ne 5 -or $journal.ui -ne 'aceptada' -or
                                ($journal.uiSnapshot -join $nl) -cne ($frontend -join $nl) -or
                                $journal.uiFicha -cne (Get-FileHash -LiteralPath $ficha).Hash)) {
                                $journal.ui = 'pendiente'
                                $journal.uiPhase = 5
                                $journal.uiSnapshot = $frontend
                                $journal.uiProductSnapshot = @(Get-BrowserProductSnapshot)
                                $journal.uiFicha = (Get-FileHash -LiteralPath $ficha).Hash
                                Save-Run 'en curso' $uiWaitReason -Remember
                                Stop-Auto 'aceptacion_humana' $uiWaitReason "Vuelve a probar en navegador los criterios afectados por la corrección y usa Aceptar $id."
                            }
                            $changesBrowserProduct = @(Get-Changed | Where-Object { $_.Path -cmatch '^(?:backend|frontend)/' -and $_.Path -in $moduleFiles }).Count
                            if ($uiMode -eq 'automática' -and $changesBrowserProduct -and ($journal.uiPhase -or (Test-NeedsBrowser $frontend)) -and
                                ($journal.uiPhase -ne 5 -or $journal.ui -notin @('aceptada', 'automatica') -or
                                ($journal.uiSnapshot -join $nl) -cne ($frontend -join $nl) -or
                                ($journal.uiProductSnapshot -join $nl) -cne ((Get-BrowserProductSnapshot) -join $nl) -or
                                $journal.uiFicha -cne (Get-FileHash -LiteralPath $ficha).Hash)) {
                                Test-BrowserAcceptance 5
                                $moduleFiles = $moduleFiles + $journal.evidence
                                $allowed = $moduleFiles + $reviewRelative
                            }
                            $changed = @(Get-Changed | Where-Object { $_.Path -cin $moduleFiles -and $_.Path -cnotin $decisionFiles })
                            if ($autonomous -and !$changed.Count) {
                                Stop-Auto 'correccion_sin_avance' 'La corrección terminó sin cambios comprobables.' "Consulta $reviewRelative y las trazas de la fase."
                            }
                            if ($changed.Count -or (!$autonomous -and @(Get-Changed | Where-Object Path -in $moduleFiles).Count)) {
                                $run.commit = New-ModuleCommit ('{0}: corregir hallazgos de revisión' -f $id) $allowed -ExceptPaths @($reviewRelative)
                                if ($autonomous) { $journal.closeTestedCommit = $run.commit }
                            }
                            $journal.correction = 'probada'
                            Save-Run 'en curso' 'Ciclo de corrección probado.' -Remember
                        }
                        if ($journal.correction -eq 'con hallazgos' -and ($autonomous -or $reviewer -ne 'manual')) {
                            Stop-Auto 'hallazgos_persistentes' 'Quedan hallazgos tras un ciclo de corrección.' "Revisa $reviewRelative y decide la corrección. Usa el revisor manual para validarla."
                        }
                        $incremental = $null
                        if ($autonomous) {
                            $closeAllowed = $allowed
                            $previousCandidate = $journal.correctionBase
                            if (!$previousCandidate) {
                                $previousCandidate = Get-LatestCloseReview
                                if ($previousCandidate -ceq $run.commit) { $previousCandidate = $null }
                            }
                            if ($previousCandidate) {
                                if (!$journal.correctionBase) {
                                    $journal.correctionBase = $previousCandidate
                                    Save-Run 'en curso' 'Intervalo de corrección guardado.' -Remember
                                }
                                $incremental = Invoke-Review -Again -DeltaBase $previousCandidate
                            }
                            if (!$previousCandidate) {
                                Stop-ClosePreflight "Falta el candidato anterior de la corrección de $id." 'Recupera el intervalo antes de solicitar otra revisión.'
                            }
                        }
                        $run.revision = if (!$autonomous -or $incremental -ceq 'OK') { Invoke-Review -Again } else { $incremental }
                        if ($run.revision -ne 'OK') {
                            $journal.correction = 'con hallazgos'
                            Save-Run 'en curso' 'Verificación con hallazgos.' -Remember
                            if ($autonomous -and $run.revision -ceq 'hallazgos') { continue }
                            Stop-Auto 'hallazgos_persistentes' 'Quedan hallazgos tras un ciclo de corrección.' "Revisa $reviewRelative y decide la corrección. Usa el revisor manual para validarla."
                        }
                        $journal.verified = $true
                        Save-Run 'en curso' 'Revisión de la corrección OK.' -Remember
                    }
                    if ($autonomous -and !(Test-CloseFinalReview)) {
                        throw "Faltan los dos OK del candidato final de $id."
                    }
                    if (!$journal.closing) {
                        $extra = "Commit verificado: $($run.commit). Revisión registrada: $($run.revision). Solo actualiza context.md y da el informe de cinco líneas. El ejecutor regenera el panel. No modifiques código."
                        $response = Invoke-Codex 5 (Get-PhasePrompt 5 $extra) $closureFiles
                        Save-Run 'en curso' 'Cambios de cierre comprobados en Git.' -Remember
                        $headers = @('Módulo en curso','Estado de módulos','Autorizaciones vigentes','Decisiones abiertas','Próxima acción')
                        $contextLines = @(Get-Content -LiteralPath 'context.md')
                        $actualHeaders = @($contextLines | Where-Object { $_ -match '^## ' } | ForEach-Object { $_.Substring(3) })
                        if (!(Get-Changed | Where-Object Path -eq 'context.md') -or
                            $contextLines.Count -gt 100 -or ($actualHeaders -join '|') -cne ($headers -join '|') -or
                            @($response -split '\r?\n' | Where-Object { $_.Trim() }).Count -ne 5) {
                            throw 'Fase 5 requiere context.md con sus secciones fijas y un informe de cinco líneas.'
                        }
                        $journal.closing = $response
                        Save-Run 'en curso' 'Informe de cierre comprobado.' -Remember
                    }
                    Assert-Tests 5
                    Assert-Scope $closureFiles -AllowRun
                    Assert-Decisions
                    if ($journal.deferTag) { Ensure-ModuleTag }
                    Save-Run 'hecho' 'Cierre verificado.' -Remember
                    $null = New-ModuleCommit "Docs: cerrar $id" $closureFiles -IncludeRun
                    Write-Host $journal.closing
                }
            }
            if ($phase -eq 2 -and $uiMode -eq 'manual' -and (Get-Snapshot -FrontendOnly)) {
                Stop-ForUIAcceptance
            }
            if ($phase -lt 5) {
                $run.fase = $phase + 1
                if ($phase -eq $HastaFase) {
                    $batch.result = 'pausa solicitada'
                    $batch.message = Get-PhaseLimitReason
                    Save-Run 'parado' $batch.message -Remember
                } else {
                    Save-Run 'pendiente' "Fase $phase completada." -Remember
                }
                if ($phase -eq 3) {
                    # El registro apunta al commit del módulo, por eso se guarda en el commit siguiente.
                    try {
                        $null = New-ModuleCommit "Docs: registrar aceptación de $id" @() -IncludeRun
                        $journal.head = Invoke-Git rev-parse HEAD
                        Write-Text $journalPath (($journal | ConvertTo-Json -Depth 10) + $nl)
                    } catch {
                        $run.fase = 3
                        throw
                    }
                }
            }
            Update-Roadmap "$id fase $phase"
            if ($run.estado -ne 'hecho') { Assert-PanelRunning }
        }
    } catch {
        $reason = $_.Exception.Message
        if ($_.Exception.Data['QuotaWeekly']) {
            Save-Run 'pendiente' $reason
            throw
        }
        if ($_.Exception.Data['StopCode'] -eq 'configuracion_global') { throw }
        if ($_.Exception -is [OperationCanceledException]) {
            $batch.result = 'pausa solicitada'
            $batch.message = $reason
            Save-Run 'parado' $reason
        } elseif (!$run.parada_dura -or ($resolveForModule -and $_.Exception.Data['StopCode'] -and
            ($_.Exception.Data['StopCode'] -cne $run.parada_dura -or
                ($run.parada_dura -ceq 'preflight_cierre' -and $reason -cne $run.motivo)))) {
            if ($run.pendiente_id) { Complete-Pending $run.pendiente_id }
            $code = $_.Exception.Data['StopCode']
            $action = $_.Exception.Data['StopAction']
            if (!$code) {
                $code = 'ejecucion'
                $action = 'Resuelve la causa indicada. Comprueba git status y las trazas antes de confirmar la resolución.'
            }
            $run.decision_ids = @($_.Exception.Data['DecisionIds'] | Where-Object { $_ })
            Register-HardStop $code $reason $action
            $batch.exitCode = 2
        } else {
            $batch.result = 'parada dura'
            $batch.exitCode = 2
            $batch.message = $reason
            $batch.pending.Add("$($run.pendiente_id) · $id · $($run.motivo) · $reason")
        }
        Write-Host "$id fase $($run.fase) — $reason"
    }
}

Push-Location -LiteralPath $repo
$lock = $null
$roadmapStopReason = $null
$roadmapStopModule = $null
try {
    if (!$Simulacro) {
        [void][IO.Directory]::CreateDirectory($logs)
        try {
            $lock = [IO.File]::Open((Join-Path $logs 'tanda.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        } catch {
            throw 'El ejecutor ya está activo o no pudo abrir su bloqueo en scripts/auto/logs.'
        }
    }
    $tanda = Get-Content -Raw -LiteralPath 'docs/tanda.md'
    $configDigest = Get-PlanAuthorizationDigest
    if ($RecuperarCiclo -or $ReanudarCuota) {
        if (($RecuperarCiclo -and $ReanudarCuota) -or $Simulacro -or $Modulo -or $Aceptar -or $ResolverParada -or
            $ContinuarTanda -or $Fallo -or $PSBoundParameters.ContainsKey('HastaFase')) {
            throw 'La recuperación usa la autorización registrada del ciclo anterior.'
        }
        $previous = Read-QuotaState
        if (!(Test-QuotaResume $previous $ReanudarCuota)) {
            $batch.result = 'pausa solicitada'
            $batch.message = 'No hay un punto de control de cuota que se pueda recuperar.'
            return
        }
        $quota = $previous
        if ($previous.resume.configDigest -cne $configDigest) {
            Stop-Auto 'configuracion' 'La autorización de tanda cambió durante la espera.' 'Comprueba los ajustes antes de pulsar Continuar.'
        }
        if ($previous.resume.modulo) { $Modulo = $previous.resume.modulo }
        if ($previous.resume.aceptar) { $Aceptar = $previous.resume.aceptar }
        $HastaFase = [int]$previous.resume.hastaFase
        $ResolverParada = [bool]$previous.resume.resolverParada
        $ContinuarTanda = [bool]$previous.resume.continuarTanda
    }
    $fields = @{}
    $known = @('Autónomo', 'Límite', 'Revisor', 'Reintentos', 'Modelo', 'Esfuerzo', 'Aceptación UI', 'Rutas con revisión', 'Aviso', 'Chat de revisión', 'Política de cierre')
    foreach ($number in (1..5)) { $known += @("Modelo fase $number", "Esfuerzo fase $number") }
    foreach ($line in ($tanda -split '\r?\n')) {
        if (!$line.Trim()) { continue }
        if ($line -notmatch '^([^:]+):\s*(.*?)\s*$') { throw "Línea inválida en docs/tanda.md: $line" }
        $key = $Matches[1].Trim()
        if ($key -notin $known -or $fields.ContainsKey($key)) { throw "Campo desconocido o repetido en docs/tanda.md: $key" }
        $fields[$key] = $Matches[2]
    }
    if (($fields['Autónomo'] ?? 'no') -cnotin @('sí', 'no')) { throw '«Autónomo» debe ser sí o no.' }
    $autonomous = $fields['Autónomo'] -ceq 'sí'
    $limit = $fields['Límite']
    $reviewer = $fields['Revisor']
    $model = $fields['Modelo']
    $effort = $fields['Esfuerzo'] ?? 'default'
    $uiMode = $fields['Aceptación UI'] ?? 'manual'
    if ($limit -cnotmatch '^M[0-9]{2}$' -or $reviewer -cnotin @('codex', 'claude', 'manual') -or $fields['Reintentos'] -cnotmatch '^[0-3]$') {
        throw 'Formato inválido en docs/tanda.md. Se requieren Límite, Revisor y Reintentos entre 0 y 3.'
    }
    if (($fields['Aviso'] ?? 'no') -cnotin @('sí', 'no')) { throw '«Aviso» debe ser sí o no.' }
    if (($fields['Chat de revisión'] ?? 'chatgpt') -cnotin @('chatgpt', 'claude')) { throw '«Chat de revisión» debe ser chatgpt o claude.' }
    $modelPattern = '^gpt-\d+(?:\.\d+)*-sol$'
    $efforts = @('default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra')
    if ($model -ceq 'auto' -or $model -cnotmatch $modelPattern) { throw 'Configura un modelo Sol en «Modelo» de docs/tanda.md.' }
    if ($effort -cnotin $efforts) { throw '«Esfuerzo» debe ser default, none, minimal, low, medium, high, xhigh, max o ultra.' }
    $phaseProfiles = @{}
    foreach ($number in (1..5)) {
        $modelKey = "Modelo fase $number"
        $effortKey = "Esfuerzo fase $number"
        $phaseModel = $fields[$modelKey] ?? $model
        $phaseEffort = $fields[$effortKey] ?? $effort
        if (($phaseModel -cne 'auto' -and $phaseModel -cnotmatch $modelPattern) -or $phaseEffort -cnotin ($efforts + 'auto')) {
            throw "Modelo o esfuerzo inválido para la fase $number en docs/tanda.md."
        }
        $phaseProfiles[[string]$number] = @{ model = $phaseModel; reasoningEffort = $phaseEffort }
    }
    $preferences = @{ model = $model; reasoningEffort = $effort; phaseProfiles = $phaseProfiles } | ConvertTo-Json -Depth 4 -Compress
    $planOutput = $preferences | & node scripts/panel/models.mjs --plan 2>&1
    if ($LASTEXITCODE -ne 0) { throw "No se pudo preparar la configuración de Codex. $($planOutput -join $nl)" }
    $modelPlan = $planOutput | ConvertFrom-Json -AsHashtable
    $codexExecutable = $modelPlan.executable
    $phaseProfiles = $modelPlan.profiles
    if ($modelPlan.warning) { Write-Warning $modelPlan.warning }
    if ($uiMode -cnotin @('manual', 'delegada', 'automática')) { throw '«Aceptación UI» debe ser manual, delegada o automática.' }
    $reviewPaths = @(([string]$fields['Rutas con revisión'] -split ',') | ForEach-Object { $_.Trim().Replace('\', '/') })
    if (!$reviewPaths.Count -or @($reviewPaths | Where-Object { !$_ -or $_ -match '^/|:|(?:^|/)\.\.(?:/|$)' }).Count) {
        throw '«Rutas con revisión» requiere patrones relativos al repositorio separados por comas.'
    }
    $reviewPatterns = foreach ($pathPattern in $reviewPaths) {
        try {
            $wildcard = [System.Management.Automation.WildcardPattern]::new($pathPattern, 'IgnoreCase')
            $null = $wildcard.IsMatch('')
            $wildcard
        } catch {
            throw "Patrón inválido en «Rutas con revisión»: $pathPattern"
        }
    }
    $retries = if ($autonomous) { 1 } else { [int]$fields['Reintentos'] }
    $roadmap = @(Get-Content -LiteralPath 'roadmap.md' | ForEach-Object {
        if ($_ -cmatch '^\s*\|\s*(M\d{2}|\[(M\d{2})\]\([^)]+\))\s*\|') {
            if ($Matches[2]) { $Matches[2] } else { $Matches[1] }
        }
    })
    if ($limit -notin $roadmap) { throw "$limit no aparece en roadmap.md." }
    $modules = @($roadmap | Select-Object -First (1 + [array]::IndexOf($roadmap, $limit)))
    if (($roadmap | Sort-Object -Unique).Count -ne $roadmap.Count) { throw 'Hay módulos duplicados en el roadmap.' }
    $authorized = @($modules)
    $dependencies = Read-TandaDependencies $roadmap
    if (!$Simulacro) { $managedRuns = Read-ManagedRuns }
    if ($Fallo) {
        $Fallo = $Fallo.ToUpperInvariant()
        if ($Aceptar -or ($Modulo -and $Modulo -ne $Fallo)) { throw '«-Fallo» debe indicar por sí solo el módulo de la tanda.' }
        $Modulo = $Fallo
        if (!$Simulacro) {
            if (!$panelPath -or !(Test-Path -LiteralPath "$panelPath.fallo.txt" -PathType Leaf)) {
                throw 'Falta la nota del fallo registrada desde el panel.'
            }
            $failureNote = [IO.File]::ReadAllText("$panelPath.fallo.txt").Trim()
            if (!$failureNote -or $failureNote.Length -gt 2000 -or $failureNote -match '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]') {
                throw 'La nota del fallo debe contener entre 1 y 2000 caracteres de texto.'
            }
        }
    }
    if ($Aceptar) {
        $Aceptar = $Aceptar.ToUpperInvariant()
        if ($Modulo -and $Modulo -ne $Aceptar) { throw '«-Modulo» y «-Aceptar» deben indicar el mismo módulo.' }
        if ($HastaFase -lt 3) { throw '«-Aceptar» requiere ejecutar al menos la fase 3.' }
        $Modulo = $Aceptar
    }
    if ($ResolverParada -and (!$Modulo -or $Aceptar -or $Fallo)) { throw '«-ResolverParada» requiere -Modulo Mxx y una resolución ya comprobada.' }
    if ($ContinuarTanda -and (!$Aceptar -and !$ResolverParada)) { throw '«-ContinuarTanda» requiere -Aceptar o -ResolverParada.' }
    if ($Modulo) {
        $Modulo = $Modulo.ToUpperInvariant()
        if ($Modulo -notin $modules) { throw "$Modulo queda fuera de la tanda autorizada por docs/tanda.md." }
        if (!$ContinuarTanda) { $modules = @($Modulo) }
    }

    $savedQuota = if (!$Simulacro) { Read-QuotaState }
    if (!$Simulacro -and !$Fallo) {
        $cycleId = if (($RecuperarCiclo -or $ReanudarCuota) -and
            $savedQuota.resume.configDigest -ceq $configDigest -and $savedQuota.resume.cycleId -cmatch '^[a-f0-9]{12}$') {
            $savedQuota.resume.cycleId
        } else { $batch.id }
        Initialize-QuotaCycle @{
            modulo = $Modulo; aceptar = $Aceptar; hastaFase = $HastaFase; configDigest = $configDigest; cycleId = $cycleId
            resolverParada = [bool]$ResolverParada; continuarTanda = [bool]$ContinuarTanda
        }
    }
    $description = if ($autonomous) { 'dos revisiones Codex' } else { "revisión $reviewer" }
    Write-Host "Tanda hasta $limit · $description"
    $visitedModules = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $operatorUsed = $false
    $priority = if ($Modulo -and $ContinuarTanda) { $Modulo } elseif ($savedQuota.moduleId -cin $modules -and
        "docs/runs/$($savedQuota.moduleId).json" -cnotin @(Get-OtherManagedRunPaths)) { $savedQuota.moduleId }
    $selection = if ($priority) { @($priority) + @($modules | Where-Object { $_ -cne $priority }) } else { @($modules) }
    if ($ResolverParada -and $ContinuarTanda -and !$Simulacro) {
        $owner = Get-TandaCandidateBeforeRestore $Modulo $modules
        if ($owner) {
            Assert-PanelRunning
            Invoke-DecisionBoundary
            $candidate = (Read-TandaRuns @($owner))[$owner]
            $decisions = Read-TandaDecisions
            if (@(Get-PendingDecisionIds $owner $decisions).Count -or
                ($candidate.parada_dura -and !(Test-DecisionResolution $owner $candidate $decisions) -and !(Test-AutoReviewResume $candidate))) {
                $batch.result = 'pendientes'
                $batch.message = "$Modulo espera a que $owner libere el árbol de trabajo. Resuelve primero la parada de $owner en Pendientes."
                Write-Host $batch.message
                return
            }
            $explanation = "$Modulo queda en cola. El ejecutor retoma primero el candidato de $owner que ocupa el árbol de trabajo."
            $batch.events.Add($explanation)
            Write-Host $explanation
            $selection = @($owner) + @($selection | Where-Object { $_ -cne $owner })
        }
    }
    while ($true) {
        Assert-PanelRunning
        $run = $null
        $id = $null
        $runRelative = ''
        if (!$Simulacro) { Invoke-DecisionBoundary }
        $runs = Read-TandaRuns $authorized
        $decisions = Read-TandaDecisions
        $parkedRuns = @(Get-OtherManagedRunPaths)
        foreach ($candidate in $selection) {
            if ($visitedModules.Contains($candidate)) { continue }
            $entry = $runs[$candidate]
            $explicit = !$operatorUsed -and $candidate -eq $Modulo -and ($Aceptar -or $ResolverParada -or $Fallo)
            if ($entry.estado -eq 'hecho' -and !(Test-Path -LiteralPath (Join-Path $logs "$candidate-estado.json"))) { continue }
            if ($entry.estado -eq 'hecho' -and !@(Get-Changed | Where-Object Path -eq "docs/runs/$candidate.json").Count) { continue }
            if (@(Get-TandaBlockingDependencies $candidate $dependencies $runs).Count) { continue }
            $autoResolved = (Test-DecisionResolution $candidate $entry $decisions) -or (Test-AutoReviewResume $entry) -or (Test-CloseLocalResume $candidate $entry)
            if (!$explicit -and (($entry.parada_dura -and !$autoResolved) -or
                @(Get-PendingDecisionIds $candidate $decisions).Count)) {
                # Los bloqueos ya registrados solo se omiten si el árbol que dejaron está aislado.
                if ($entry.parada_dura -and "docs/runs/$candidate.json" -cnotin $parkedRuns -and !$Simulacro) {
                    $id = $candidate
                    break
                }
                continue
            }
            $id = $candidate
            break
        }
        if (!$id) {
            $unfinished = @($modules | Where-Object { $runs[$_].estado -ne 'hecho' })
            if ($unfinished.Count -and !$Simulacro) {
                $batch.result = 'pendientes'
                $batch.exitCode = 0
                $batch.message = 'Quedan módulos pendientes de una decisión o de un prerrequisito. Consulta Pendientes.'
            }
            break
        }
        $run = $runs[$id]
        $acceptForModule = !$operatorUsed -and $Aceptar -and $id -eq $Modulo
        $resolveForModule = (!$operatorUsed -and $ResolverParada -and $id -eq $Modulo) -or
            (Test-DecisionResolution $id $run $decisions) -or (Test-AutoReviewResume $run) -or (Test-CloseLocalResume $id $run)
        if ($id -eq $Modulo) { $operatorUsed = $true }
        if (!$Simulacro) { Write-TandaPlan $id }
        $ficha = "docs/modules/$id.md"
        $runRelative = "docs/runs/$id.json"
        $runPath = Join-Path $repo $runRelative
        $reviewRelative = "docs/reviews/$id.md"
        $journalPath = Join-Path $logs "$id-estado.json"
        if (!$run) {
            $run = [ordered]@{ fase = 1; estado = 'pendiente'; motivo = ''; commit = $null; pruebas = 'sin ejecutar'
                revision = 'no aplica'; revision_forzada = $false; actualizado = $null }
        }
        $uiCheckpoint = if (($acceptForModule -or $run.fase -in @(3, 5)) -and (Test-Path -LiteralPath $journalPath)) {
            (Get-Content -Raw -LiteralPath $journalPath | ConvertFrom-Json -AsHashtable).ui
        }
        if ($acceptForModule -and ($run.fase -lt 3 -or $run.estado -eq 'hecho' -or $uiCheckpoint -notin @('pendiente', 'aceptada'))) {
            throw "$id carece de una aceptación de interfaz que se pueda reanudar."
        }
        if ($Fallo -and ($run.fase -notin @(3, 5) -or $run.estado -ne 'parado' -or $uiCheckpoint -cne 'pendiente')) {
            throw "$id carece de una aceptación de interfaz pendiente en la que anotar el fallo."
        }
        if ($Fallo -and $Simulacro) {
            Write-Host "$id — se anotaría el fallo de navegador y se mantendría la pausa."
            break
        }
        if ($run.estado -eq 'hecho' -and $Simulacro) {
            [void]$visitedModules.Add($id)
            continue
        }
        if ([int]$run.fase -gt $HastaFase) {
            $batch.result = 'pausa solicitada'
            $batch.message = Get-PhaseLimitReason
            Write-Host "$id — siguiente fase: $($run.fase)."
            if ($run.estado -ne 'parado') {
                $roadmapStopReason = Get-PhaseLimitReason
                $roadmapStopModule = $id
            }
            break
        }
        if ($Simulacro) {
            if ($run.parada_dura -and !$resolveForModule -and !$acceptForModule) {
                Write-Host "$id — parada dura: $($run.motivo) Consulta docs/pendientes.md."
                break
            }
            if ($uiCheckpoint -eq 'pendiente') {
                if (!$acceptForModule) {
                    Show-UIAcceptance
                    break
                }
                Write-Host "$id — se registraría la aceptación en navegador y se retomaría la fase 3."
            }
            for ($phase = [int]$run.fase; $phase -le $HastaFase; $phase++) {
                if (!($phase -eq 4 -and $run.fase -ge 4 -and $run.revision -eq 'no aplica')) {
                    Show-Plan $phase
                }
                if ($phase -eq 2 -and $uiMode -eq 'manual') {
                    Write-Host "$id — si el diff toca frontend/, se requiere -Aceptar $id para llegar a la fase 3."
                }
                if ($phase -eq 3) {
                    if (!$autonomous) { Write-Host "git tag --no-sign $id <commit de aceptación, si falta la etiqueta>" }
                    if (!$autonomous) { Write-Host "$id — la revisión se forzaría si el diff coincide con «Rutas con revisión» en docs/tanda.md." }
                }
                Update-Roadmap "$id fase $phase"
            }
            [void]$visitedModules.Add($id)
            continue
        }
        $initial = [int]$run.fase
        Invoke-Module
        $batch.modules.Add("$id · fase $initial → $($run.fase) · $($run.estado) · pruebas $($run.pruebas) · revisión $($run.revision) · $($run.motivo)")
        if ($Fallo -or $batch.result -eq 'pausa solicitada') { break }
        if ($run.estado -eq 'hecho') {
            Forget-ManagedRun
            [void]$visitedModules.Add($id)
            continue
        }
        if (!$run.parada_dura -or $run.parada_dura -eq 'cuota_agotada') { break }
        $parked = Suspend-TandaModule @(Get-OtherManagedRunPaths)
        if (!$parked.Safe) {
            $batch.result = 'parada dura'
            $batch.exitCode = 2
            $batch.message = "$id · $($parked.Reason)"
            Write-Host $batch.message
            break
        }
        Remember-ManagedRun
        $batch.events.Add("$id · punto de control aislado. Se busca trabajo independiente.")
        $batch.result = 'completada'
        $batch.message = ''
        $batch.exitCode = 0
    }
} catch {
    $roadmapStopReason = $_.Exception.Message
    $batch.message = $roadmapStopReason
    if ($_.Exception.Data['QuotaWeekly']) {
        $batch.result = 'limite_semanal'
        $batch.exitCode = 0
        if ($id -and $run) { $batch.modules.Add("$id · fase $($run.fase) · $($run.pruebas) · $($run.revision) · punto guardado.") }
        Write-Host $roadmapStopReason
    } elseif ($_.Exception -is [OperationCanceledException]) {
        $batch.result = 'pausa solicitada'
        Write-Host $roadmapStopReason
    } else {
        $batch.result = 'parada dura'
        $batch.exitCode = 2
        if ($lock -and $_.Exception.Data['StopCode'] -ne 'parada_previa') {
            $code = $_.Exception.Data['StopCode'] ?? 'configuracion'
            $action = $_.Exception.Data['StopAction'] ?? 'Corrige el estado o los ajustes indicados y vuelve a lanzar la tanda.'
            $null = Add-Pending $code $roadmapStopReason $action
        }
        [Console]::Error.WriteLine($roadmapStopReason)
    }
} finally {
    try {
        Update-Roadmap 'salida de la tanda' $roadmapStopReason $roadmapStopModule
        if ($lock) {
            if ($quota.active) {
                $quota.active = $false
                Write-QuotaState
            }
            if ($dependencies -and $authorized) { Write-TandaPlan }
            $report = Write-BatchReport
        }
    } catch {
        $batch.exitCode = 2
        $batch.result = 'parada dura'
        $batch.message = 'No se pudo guardar el informe de tanda. ' + $_.Exception.Message
        [Console]::Error.WriteLine($batch.message)
    } finally {
        try {
            if ($panelPath -and !$Simulacro) {
                $finished = @{
                    exitCode = $batch.exitCode; estado = $batch.result
                    mensaje = if ($batch.message) { $batch.message } else { 'Tanda finalizada.' }
                    informe = $report
                }
                Write-Text "$panelPath.resultado.json" (($finished | ConvertTo-Json) + $nl)
            }
        } finally {
            if ($lock) { $lock.Dispose() }
            Pop-Location
        }
    }
}
exit $batch.exitCode
