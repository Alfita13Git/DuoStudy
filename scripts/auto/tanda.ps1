#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidatePattern('^M[0-9]{2}$')][string]$Modulo,
    [ValidateRange(1, 5)][int]$HastaFase = 5,
    [switch]$Simulacro,
    [ValidatePattern('^M[0-9]{2}$')][string]$Aceptar,
    [ValidatePattern('^M[0-9]{2}$')][string]$Fallo
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$logs = Join-Path $PSScriptRoot 'logs'
$nl = [Environment]::NewLine
$utf8 = [Text.UTF8Encoding]::new($false)
$uiWaitReason = 'pendiente de aceptación en navegador'
$panelJob = $env:DUOSTUDY_PANEL_JOB
$panelPath = if ($panelJob -match '\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z') {
    Join-Path $logs "panel-$panelJob"
}
$decisionFiles = @('docs/cola-decisiones.md', 'docs/decisions.md')
$claudeArgs = @('-p', '--permission-mode', 'plan', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '', '--no-session-persistence', '--no-chrome')

function Write-Text($Path, [string]$Content) {
    $parent = Split-Path -Parent $Path
    [void][IO.Directory]::CreateDirectory($parent)
    $tempPath = Join-Path $parent ([IO.Path]::GetRandomFileName() + '.tmp')
    [IO.File]::WriteAllText($tempPath, $Content, $utf8)
    [IO.File]::Move($tempPath, $Path, $true)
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
        [pscustomobject]@{ Status = $line.Substring(0, 2); Path = $line.Substring(3) }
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
    Save-Run 'parado' $uiWaitReason -Remember
    Show-UIAcceptance
}

function Register-UIFailure {
    Assert-PanelRunning
    $original = [IO.File]::ReadAllText((Join-Path $repo $ficha))
    $quoted = ($failureNote -split '\r?\n' | ForEach-Object { '> ' + $_ }) -join $nl
    $date = [DateTimeOffset]::Now.ToString('yyyy-MM-dd HH:mm zzz')
    $entry = "## Fallo comprobado en navegador — $date$nl$nl$quoted$nl"
    Write-Text (Join-Path $repo $ficha) ($original.TrimEnd() + $nl * 2 + $entry)
    Save-Run 'parado' $uiWaitReason -Remember
    Write-Host "$id — fallo anotado en $ficha. La aceptación sigue pendiente."
}

function Assert-Scope([string[]]$Allowed, [switch]$AllowRun) {
    $unexpected = @(Get-Changed | Where-Object {
        $_.Path -notin $Allowed -and !($AllowRun -and $_.Path -eq $runRelative)
    })
    if ($unexpected) { throw "Cambios ajenos al módulo: $($unexpected.Path -join ', ')." }
}

function Assert-Decisions {
    $blocks = foreach ($line in Get-Content -LiteralPath 'docs/cola-decisiones.md') {
        if ($line -notmatch '^\s*\|.*\|\s*$') { continue }
        $fields = $line.Trim().Trim('|') -split '(?<!\\)\|'
        if ($fields.Count -ne 5) { throw "Fila inválida en docs/cola-decisiones.md: $line" }
        if ($fields[4].Trim() -ne 'pendiente') { continue }
        foreach ($target in ($fields[3] -split ',')) {
            $target = $target.Trim()
            if ($target -eq 'todos' -or $target -eq $id -or
                ($target -match '^(M\d{2})\s*[-–—]\s*(M\d{2})$' -and $id -ge $Matches[1] -and $id -le $Matches[2])) {
                $fields[0].Trim()
                break
            }
            if ($target -notmatch '^M\d{2}(?:\s*[-–—]\s*M\d{2})?$') {
                throw "Campo Bloquea inválido en la decisión $($fields[0].Trim())."
            }
        }
    }
    if ($blocks) { throw "Decisión bloqueante: $($blocks -join ', '). Consultar docs/cola-decisiones.md." }
}

function Save-Run($State, $Reason, [switch]$Remember) {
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
    if ($journal) { Write-Text $journalPath (($journal | ConvertTo-Json -Depth 5) + $nl) }
    Write-Text $runPath (($run | ConvertTo-Json) + $nl)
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
        $control = @('docs/tanda.md') + $operatorFiles
        $manualScope = @($ficha) + $journal.scope
        $manualFix = $run.fase -eq 5 -and $journal.correction -eq 'con hallazgos' -and $reviewer -eq 'manual'
        $beforePreparation = $run.estado -eq 'parado' -and $run.fase -eq 1 -and
            !$run.commit -and !$journal.base -and !$journal.scope -and !$journal.snapshot
        foreach ($commit in (Invoke-Git rev-list --reverse $range)) {
            $paths = @(Get-CommitPaths $commit)
            if (!($paths | Where-Object { $_ -notin $control })) { continue }
            $subject = Invoke-Git show -s '--format=%s' $commit
            if ($beforePreparation -and $subject -cmatch '^Docs: ' -and
                !($paths | Where-Object { $_ -cnotin @('AGENTS.md', 'scripts/auto/tanda.ps1') -and $_ -cnotlike 'scripts/panel/*' })) {
                continue
            }
            if (!$manualFix -or $subject -cnotmatch ('^' + $id + ': ') -or
                ($paths | Where-Object { $_ -notin $manualScope })) {
                throw "Cambios ajenos al punto de control en el commit $commit."
            }
            $run.commit = $commit
        }
    }
    $exceptions = $operatorFiles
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

function Get-CodexArgs($Phase, $OutputPath, $Prompt) {
    $sandbox = if ($Phase -eq 4) { 'read-only' } else { 'workspace-write' }
    $arguments = @('exec', '-C', $repo, '--sandbox', $sandbox, '-m', $model, '-o', $OutputPath)
    if ($effort -ne 'default') { $arguments += @('-c', ('model_reasoning_effort="{0}"' -f $effort)) }
    if ($Phase -eq 4) { $arguments += '--ephemeral' }
    $arguments + $Prompt
}

function Invoke-Logged($Executable, [string[]]$Arguments, $Trace, [string]$InputText) {
    if ($PSBoundParameters.ContainsKey('InputText')) {
        $output = $InputText | & $Executable @Arguments 2>&1
    } else {
        $output = & $Executable @Arguments 2>&1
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

function Assert-Process($Result, $Label, $Trace) {
    if ($Result.Code -eq 0) { return }
    if ($Label -like 'Codex *' -and $Result.Text -match 'model_not_found|model.{0,100}(not supported|not available|does not exist)') {
        throw ('{0}: el modelo configurado «{1}» no está disponible. Corrige «Modelo» en docs/tanda.md y consulta {2}.' -f $Label, $model, $Trace)
    }
    $cause = switch -Regex ($Result.Text) {
        'model_not_found|model.{0,100}(not supported|not available|does not exist)' { 'modelo no disponible para esta cuenta'; break }
        'Windows sandbox.*(?:failed|error)|(?:sandbox|elevated).{0,40}helper|CreateProcessAsUserW|sandbox setup failed' { 'fallo de arranque del sandbox de Windows'; break }
        'usage.limit|quota|rate.limit|Too Many Requests|\b429\b' { 'cuota o límite de solicitudes'; break }
        'authentication (?:failed|required)|unauthorized|invalid_api_key|status.{0,15}\b401\b|please log in|not logged in|not authenticated' { 'error de autenticación'; break }
        default { 'error de ejecución' }
    }
    throw ('{0}: {1} (salida {2}). Consulta {3}.' -f $Label, $cause, $Result.Code, $Trace)
}

function Invoke-Codex($Phase, $Prompt, [string[]]$Allowed, [string]$Suffix = '', [switch]$KeepFrontend) {
    Assert-PanelRunning
    $name = "$id-f$Phase$Suffix"
    $outputFile = Join-Path $logs "$name.md"
    $trace = Join-Path $logs "$name.log"
    if (Test-Path -LiteralPath $outputFile) { Remove-Item -LiteralPath $outputFile }
    $head = Invoke-Git rev-parse HEAD
    $before = (Get-FileHash -LiteralPath $runPath).Hash
    $index = (Invoke-Git diff --cached --raw --no-renames) -join $nl
    $frontendBefore = if ($KeepFrontend) { (Get-Snapshot -FrontendOnly) -join $nl }
    $arguments = Get-CodexArgs $Phase $outputFile $Prompt
    $result = Invoke-Logged 'codex' $arguments $trace
    if ((Invoke-Git rev-parse HEAD) -ne $head) { throw 'Cambió HEAD fuera del commit controlado por el ejecutor.' }
    if (!(Test-Path -LiteralPath $runPath) -or (Get-FileHash -LiteralPath $runPath).Hash -ne $before) {
        throw "Un proceso externo modificó $runRelative."
    }
    if ($index -cne ((Invoke-Git diff --cached --raw --no-renames) -join $nl)) {
        throw 'El índice de Git cambió durante la fase.'
    }
    Assert-Scope $Allowed -AllowRun
    if ($KeepFrontend -and $frontendBefore -cne ((Get-Snapshot -FrontendOnly) -join $nl)) {
        throw 'El frontend cambió durante la fase 3. Restaura el diff de interfaz anterior a esta fase.'
    }
    if ($result.Code -ne 0 -and $Phase -ne 4) {
        Save-Run 'en curso' 'Ejecución interrumpida dentro del alcance.' -Remember
    }
    Assert-Process $result "Codex $id fase $Phase" $trace
    if (!(Test-Path -LiteralPath $outputFile -PathType Leaf)) { throw "Codex no produjo $outputFile." }
    return [IO.File]::ReadAllText($outputFile).Trim()
}

function Get-PhasePrompt($Phase, $Extra = '') {
    $phaseText = [IO.File]::ReadAllText((Join-Path $repo "docs/fases/fase$Phase.md"))
    @(
        "Fase $Phase — $id. Trabaja únicamente en este módulo."
        "Ficha: $ficha. Autorización: docs/tanda.md. Aplica AGENTS.md."
        'El ejecutor administra Git, docs/runs y docs/reviews. No hagas staging, commits ni push.'
        $phaseText
        $Extra
    ) -join $nl
}

function Test-Product($Phase, $Suffix = '') {
    Assert-PanelRunning
    $before = @(Get-Snapshot)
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
    if ((Invoke-Git rev-parse HEAD) -ne $head -or ($before -join $nl) -cne (@(Get-Snapshot) -join $nl)) {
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
        if (!$failures) { return }
    }
    throw "Pruebas fallidas en $($failures -join ', ') tras $($retries + 1) intento(s). Consulta $logs."
}

function Get-CommitPaths($Commit) {
    $names = (Invoke-Git diff-tree --no-commit-id --name-only --no-renames -z -r $Commit) -join $nl
    $names.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)
}

function New-ModuleCommit($Subject, [string[]]$Allowed, [switch]$IncludeRun) {
    Assert-PanelRunning
    Assert-Scope $Allowed -AllowRun
    Assert-Decisions
    $paths = @(Get-Changed | Where-Object { $IncludeRun -or $_.Path -ne $runRelative } | ForEach-Object Path)
    if (!$paths) { throw 'No hay cambios comprobados para el commit.' }
    $parent = Invoke-Git rev-parse HEAD
    $literalPaths = @($paths | ForEach-Object { ":(literal)$_" })
    Invoke-Git add -A -- @literalPaths | Out-Host
    Invoke-Git commit --only -m $Subject -- @literalPaths | Out-Host
    $commit = Invoke-Git rev-parse HEAD
    $actualParent = Invoke-Git show -s '--format=%P' $commit
    $actualSubject = Invoke-Git show -s '--format=%s' $commit
    $actualPaths = @(Get-CommitPaths $commit)
    if ($commit -eq $parent -or $actualParent -ne $parent -or $actualSubject -cne $Subject -or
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
    if (!$again) { return $content -ceq $section }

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

function Invoke-Review([switch]$Again) {
    Assert-PanelRunning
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
        $prompt = "Si la fase 3 requiere revisión. $prompt"
        switch ($reviewer) {
            'manual' { Write-Host ('& scripts/revision.ps1 -Base <base> -Final <commit> -OutputPath "scripts/auto/logs/{0}/revision.md"' -f $id); return }
            'claude' { Write-Host ('<prompt y diff> | claude ' + ($claudeArgs -join ' ')); return }
        }
    }
    $arguments = Get-CodexArgs $Phase (Join-Path $logs "$id-f$Phase.md") $prompt
    $quoted = $arguments | ForEach-Object { "'" + $_.Replace("'", "''") + "'" }
    Write-Host ("codex " + ($quoted -join ' '))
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
        $path
    }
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
        if ($hasCheckpoint) {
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
        Assert-Decisions
        $phaseAllowed = @($ficha) + $decisionFiles
        $scopeFile = Join-Path $logs "$id-alcance.txt"
        $closureFiles = @('context.md', $reviewRelative) + $decisionFiles
        if ($run.fase -eq 3 -and !$run.commit) {
            if ($journal.ui -eq 'pendiente') {
                if (!$Aceptar) {
                    if ($run.motivo -cne $uiWaitReason) { Save-Run 'parado' $uiWaitReason }
                    Show-UIAcceptance
                    return
                }
                if (($journal.uiSnapshot -join $nl) -cne ((Get-Snapshot -FrontendOnly) -join $nl)) {
                    throw 'El frontend cambió desde que se solicitó la aceptación en navegador.'
                }
                $journal.ui = 'aceptada'
                Save-Run 'pendiente' 'Aceptación en navegador registrada.' -Remember
            } elseif ($uiMode -eq 'manual' -and $journal.ui -ne 'aceptada' -and (Get-Snapshot -FrontendOnly)) {
                Stop-ForUIAcceptance
                return
            }
        }
        for ($phase = [int]$run.fase; $phase -le $HastaFase; $phase++) {
            Assert-PanelRunning
            if ((Get-Content -Raw -LiteralPath 'docs/tanda.md') -cne $tanda) { throw 'La autorización de tanda cambió durante la ejecución.' }
            Assert-Decisions
            Save-Run 'en curso' "Fase $phase en curso." -Remember
            Write-Host "$id — fase $phase"
            $moduleFiles = $phaseAllowed + $journal.scope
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
                            if (!$failures) { break }
                            if ($journal.phase2 -ge (1 + $retries)) {
                                throw "Pruebas fallidas en $($failures -join ', ') tras $($journal.phase2) intento(s). Consulta $logs."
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
                    $keepFrontend = $uiMode -eq 'manual' -or $journal.ui -eq 'aceptada'
                    if (!$journal.subject) {
                        $prompt = Get-PhasePrompt 3 "Escribe aceptación y marca de revisión en $ficha. El ejecutor probará y creará el commit."
                        $response = Invoke-Codex 3 $prompt $moduleFiles -KeepFrontend:$keepFrontend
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
                    $run.revision = if ($requestedReview) { 'pendiente' } else { 'no aplica' }
                    Save-Run 'en curso' 'Aceptación registrada en la ficha.' -Remember
                    Assert-Tests 3
                    if (!$run.commit) {
                        if ($keepFrontend -and ($journal.uiSnapshot -join $nl) -cne ((Get-Snapshot -FrontendOnly) -join $nl)) {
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
                    $run.revision_forzada = !$requestedReview -and $matchingPaths.Count -gt 0
                    if ($run.revision_forzada) {
                        $run.revision = 'pendiente'
                        Write-Host ("$id — revisión forzada por rutas: " + ($matchingPaths -join ', '))
                    }
                    Save-Run 'en curso' 'Commit de aceptación verificado.' -Remember
                    Ensure-ModuleTag
                }
                4 {
                    if ($run.revision -ne 'no aplica') { $run.revision = Invoke-Review }
                }
                5 {
                    if (($run.revision -eq 'hallazgos' -or $journal.correction) -and !$journal.verified) {
                        $allowed = $moduleFiles + $reviewRelative
                        if (!$journal.correction) {
                            $extra = "Solo verifica y corrige los hallazgos de $reviewRelative en el alcance: $($moduleFiles -join ', '). Todavía no actualices context.md ni cierres el módulo. Documenta en la ficha qué hallazgos descartas y por qué."
                            $null = Invoke-Codex 5 (Get-PhasePrompt 5 $extra) $allowed '-correccion'
                            $journal.correction = 'preparada'
                            Save-Run 'en curso' 'Ciclo de corrección verificado en Git.' -Remember
                        }
                        if ($journal.correction -eq 'preparada') {
                            Assert-Tests 5
                            if (@(Get-Changed | Where-Object Path -in $moduleFiles).Count) {
                                $run.commit = New-ModuleCommit ('{0}: corregir hallazgos de revisión' -f $id) $allowed
                            }
                            $journal.correction = 'probada'
                            Save-Run 'en curso' 'Ciclo de corrección probado.' -Remember
                        }
                        if ($journal.correction -eq 'con hallazgos' -and $reviewer -ne 'manual') {
                            throw 'Quedan hallazgos tras un ciclo de corrección. Se requiere intervención manual.'
                        }
                        $run.revision = Invoke-Review -Again
                        if ($run.revision -ne 'OK') {
                            $journal.correction = 'con hallazgos'
                            Save-Run 'en curso' 'Verificación con hallazgos.' -Remember
                            throw 'Quedan hallazgos tras un ciclo de corrección. Se requiere intervención manual.'
                        }
                        $journal.verified = $true
                        Save-Run 'en curso' 'Revisión de la corrección OK.' -Remember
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
                    Save-Run 'hecho' 'Cierre verificado.' -Remember
                    $null = New-ModuleCommit "Docs: cerrar $id" $closureFiles -IncludeRun
                    Write-Host $journal.closing
                }
            }
            if ($phase -eq 2 -and $uiMode -eq 'manual' -and (Get-Snapshot -FrontendOnly)) {
                Stop-ForUIAcceptance
                Update-Roadmap "$id fase $phase"
                return
            }
            if ($phase -lt 5) {
                $run.fase = $phase + 1
                if ($phase -eq $HastaFase) {
                    Save-Run 'parado' (Get-PhaseLimitReason) -Remember
                } else {
                    Save-Run 'pendiente' "Fase $phase completada." -Remember
                }
                if ($phase -eq 3) {
                    # El registro apunta al commit del módulo, por eso se guarda en el commit siguiente.
                    try {
                        $null = New-ModuleCommit "Docs: registrar aceptación de $id" @() -IncludeRun
                        $journal.head = Invoke-Git rev-parse HEAD
                        Write-Text $journalPath (($journal | ConvertTo-Json -Depth 5) + $nl)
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
        Save-Run 'parado' $reason
        if ($_.Exception -is [OperationCanceledException]) {
            Write-Host "$id — $reason"
            return
        }
        $failure = [InvalidOperationException]::new("$id fase $($run.fase) — $reason", $_.Exception)
        $failure.Data['ParadaRegistrada'] = $true
        throw $failure
    }
}

Push-Location -LiteralPath $repo
$lock = $null
$roadmapStopReason = $null
$roadmapStopModule = $null
try {
    $tanda = Get-Content -Raw -LiteralPath 'docs/tanda.md'
    $fields = @{}
    $known = @('Límite', 'Revisor', 'Reintentos', 'Modelo', 'Esfuerzo', 'Aceptación UI', 'Rutas con revisión', 'Aviso', 'Chat de revisión')
    foreach ($line in ($tanda -split '\r?\n')) {
        if (!$line.Trim()) { continue }
        if ($line -notmatch '^([^:]+):\s*(.*?)\s*$') { throw "Línea inválida en docs/tanda.md: $line" }
        $key = $Matches[1].Trim()
        if ($key -notin $known -or $fields.ContainsKey($key)) { throw "Campo desconocido o repetido en docs/tanda.md: $key" }
        $fields[$key] = $Matches[2]
    }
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
    if ($model -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._:/-]*$') { throw 'Configura un identificador válido en «Modelo» de docs/tanda.md.' }
    if ($effort -cnotin @('default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra')) {
        throw '«Esfuerzo» debe ser default, none, minimal, low, medium, high, xhigh, max o ultra.'
    }
    if ($uiMode -cnotin @('manual', 'delegada')) { throw '«Aceptación UI» debe ser manual o delegada.' }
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
    $retries = [int]$fields['Reintentos']
    $roadmap = @(Get-Content -LiteralPath 'roadmap.md' | ForEach-Object {
        if ($_ -cmatch '^\s*\|\s*(M\d{2}|\[(M\d{2})\]\([^)]+\))\s*\|') {
            if ($Matches[2]) { $Matches[2] } else { $Matches[1] }
        }
    })
    if ($limit -notin $roadmap) { throw "$limit no aparece en roadmap.md." }
    $modules = @($roadmap | Select-Object -First (1 + [array]::IndexOf($roadmap, $limit)))
    if (($modules | Sort-Object -Unique).Count -ne $modules.Count) { throw 'Hay módulos duplicados en el tramo autorizado del roadmap.' }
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
    if ($Modulo) {
        $Modulo = $Modulo.ToUpperInvariant()
        if ($Modulo -notin $modules) { throw "$Modulo queda fuera de la tanda autorizada por docs/tanda.md." }
        $modules = @($Modulo)
    }

    if (!$Simulacro) {
        [void][IO.Directory]::CreateDirectory($logs)
        try {
            $lock = [IO.File]::Open((Join-Path $logs 'tanda.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        } catch {
            throw 'El ejecutor ya está activo o no pudo abrir su bloqueo en scripts/auto/logs.'
        }
    }
    Write-Host "Tanda hasta $limit · revisión $reviewer"
    foreach ($id in $modules) {
        Assert-PanelRunning
        $ficha = "docs/modules/$id.md"
        $runRelative = "docs/runs/$id.json"
        $runPath = Join-Path $repo $runRelative
        $reviewRelative = "docs/reviews/$id.md"
        $journalPath = Join-Path $logs "$id-estado.json"
        $run = if (Test-Path -LiteralPath $runPath) {
            Get-Content -Raw -LiteralPath $runPath | ConvertFrom-Json -AsHashtable
        } else {
            [ordered]@{ fase = 1; estado = 'pendiente'; motivo = ''; commit = $null; pruebas = 'sin ejecutar'
                revision = 'no aplica'; revision_forzada = $false; actualizado = $null }
        }
        $uiCheckpoint = if (($Aceptar -or $run.fase -eq 3) -and (Test-Path -LiteralPath $journalPath)) {
            (Get-Content -Raw -LiteralPath $journalPath | ConvertFrom-Json -AsHashtable).ui
        }
        if ($Aceptar -and ($run.fase -lt 3 -or $run.estado -eq 'hecho' -or $uiCheckpoint -notin @('pendiente', 'aceptada'))) {
            throw "$id carece de una aceptación de interfaz que se pueda reanudar."
        }
        if ($Fallo -and ($run.fase -ne 3 -or $run.estado -ne 'parado' -or $uiCheckpoint -cne 'pendiente' -or $run.commit)) {
            throw "$id carece de una aceptación de interfaz pendiente en la que anotar el fallo."
        }
        if ($Fallo -and $Simulacro) {
            Write-Host "$id — se anotaría el fallo de navegador y se mantendría la pausa."
            break
        }
        if ($run.estado -eq 'hecho') {
            $pendingClosure = !$Simulacro -and (Test-Path -LiteralPath $journalPath) -and
                (Get-Changed | Where-Object Path -eq $runRelative)
            if (!$pendingClosure) { Write-Host "$id — hecho, se omite."; continue }
        }
        if ([int]$run.fase -gt $HastaFase) {
            Write-Host "$id — siguiente fase: $($run.fase)."
            if ($run.estado -ne 'parado') {
                $roadmapStopReason = Get-PhaseLimitReason
                $roadmapStopModule = $id
            }
            break
        }
        if ($Simulacro) {
            if ($uiCheckpoint -eq 'pendiente') {
                if (!$Aceptar) {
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
                    Write-Host "git tag --no-sign $id <commit de aceptación, si falta la etiqueta>"
                    Write-Host "$id — la revisión se forzaría si el diff coincide con «Rutas con revisión» en docs/tanda.md."
                }
                Update-Roadmap "$id fase $phase"
            }
            continue
        }
        Invoke-Module
        if ($run.estado -ne 'hecho') { break }
    }
} catch {
    if (!$_.Exception.Data['ParadaRegistrada']) { $roadmapStopReason = $_.Exception.Message }
    if ($_.Exception -is [OperationCanceledException]) {
        Write-Host $_.Exception.Message
    } else {
        [Console]::Error.WriteLine($_.Exception.Message)
        exit 1
    }
} finally {
    try {
        Update-Roadmap 'salida de la tanda' $roadmapStopReason $roadmapStopModule
    } finally {
        if ($lock) { $lock.Dispose() }
        Pop-Location
    }
}
