function Read-TandaRuns([string[]]$Ids) {
    $runs = @{}
    foreach ($moduleId in $Ids) {
        $path = Join-Path $repo "docs/runs/$moduleId.json"
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            $runs[$moduleId] = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json -AsHashtable
        }
    }
    return $runs
}

function Read-TandaDecisions {
    $decisions = @{}
    foreach ($line in Get-Content -LiteralPath 'docs/cola-decisiones.md') {
        if ($line -notmatch '^\s*\|.*\|\s*$') { continue }
        $fields = $line.Trim().Trim('|') -split '(?<!\\)\|'
        if ($fields.Count -ne 5) { throw "Fila inválida en docs/cola-decisiones.md: $line" }
        $state = $fields[4].Trim().ToLowerInvariant()
        if ($state -notin @('pendiente', 'resuelta')) { continue }
        $key = $fields[0].Trim()
        if (!$key -or $decisions.ContainsKey($key)) { throw 'La cola contiene un identificador ambiguo.' }
        $targets = foreach ($value in ($fields[3] -split ',')) {
            $target = $value.Trim()
            if ($target -ne 'todos' -and $target -notmatch '^M\d{2}(?:\s*[-–—]\s*M\d{2})?$') {
                throw "Campo Bloquea inválido en la decisión $key."
            }
            $target
        }
        $decisions[$key] = @{ state = $state; targets = @($targets) }
    }
    foreach ($line in Get-Content -LiteralPath 'docs/decisions.md') {
        if ($line -notmatch '^\s*\|.*\|\s*$') { continue }
        $fields = $line.Trim().Trim('|') -split '(?<!\\)\|'
        if ($fields.Count -ne 6 -or $fields[2].Trim() -notin @('acordado', 'técnica (auto)')) { continue }
        $key = $fields[0].Trim()
        if ($decisions.ContainsKey($key)) { $decisions[$key].hasAnswer = $true }
    }
    return $decisions
}

function Get-PendingDecisionIds([string]$Module, $Decisions) {
    foreach ($key in ($Decisions.Keys | Sort-Object)) {
        if ($Decisions[$key].state -ne 'pendiente') { continue }
        foreach ($target in $Decisions[$key].targets) {
            if ($target -eq 'todos' -or $target -eq $Module -or
                ($target -match '^(M\d{2})\s*[-–—]\s*(M\d{2})$' -and $Module -ge $Matches[1] -and $Module -le $Matches[2])) {
                $key
                break
            }
        }
    }
}

function Test-DecisionResolution([string]$Module, $Run, $Decisions) {
    if (!$Run.parada_dura -or !$Run.decision_ids -or @(Get-PendingDecisionIds $Module $Decisions).Count) { return $false }
    foreach ($key in $Run.decision_ids) {
        if ($Decisions[$key].state -ne 'resuelta' -or !$Decisions[$key].hasAnswer) { return $false }
    }
    return $true
}

function Invoke-DecisionBoundary {
    $applied = @(Invoke-TandaDecisionCheckpoint)
    if (!$applied.Count) { return }
    foreach ($key in $applied) { $batch.events.Add("Respuesta registrada en un punto seguro · $key") }
    if ($journal -and $run) { Save-Run $run.estado $run.motivo -Remember }
    if ($dependencies -and $authorized) { Write-TandaPlan $id }
}

function Write-TandaPlan([string]$Active = '') {
    $runs = Read-TandaRuns $authorized
    $decisions = Read-TandaDecisions
    $items = [ordered]@{}
    foreach ($module in $authorized) {
        $current = $runs[$module]
        $deps = @(Get-TandaBlockingDependencies $module $dependencies $runs)
        $pending = @(Get-PendingDecisionIds $module $decisions)
        $reason = ''
        $status = if ($module -eq $Active) { 'en_curso' } elseif ($current.estado -eq 'hecho') { 'hecho' }
            elseif ($current.parada_dura -and !(Test-DecisionResolution $module $current $decisions)) {
                $reason = $current.motivo
                'requiere_atencion'
            } elseif ($pending.Count) {
                $reason = "Decisión pendiente · $($pending -join ', ')"
                'requiere_atencion'
            } elseif ($deps.Count) {
                $reason = "Depende de $($deps -join ', ')"
                'espera_dependencias'
            } else { 'disponible' }
        $items[$module] = @{ status = $status; blockedBy = $deps; reason = $reason }
    }
    $data = @{ activeModule = $Active; modules = $items; batchId = $batch.id }
    Write-Text $planPath (($data | ConvertTo-Json -Depth 5) + $nl)
}

function Read-ManagedRuns {
    if (!(Test-Path -LiteralPath $managedPath -PathType Leaf)) { return @{} }
    Get-Content -Raw -LiteralPath $managedPath | ConvertFrom-Json -AsHashtable
}

function Remember-ManagedRun {
    $managedRuns[$runRelative] = (Get-FileHash -LiteralPath $runPath).Hash
    Write-Text $managedPath (($managedRuns | ConvertTo-Json) + $nl)
}

function Forget-ManagedRun {
    if (!$managedRuns.Contains($runRelative)) { return }
    $managedRuns.Remove($runRelative)
    Write-Text $managedPath (($managedRuns | ConvertTo-Json) + $nl)
}

function Test-ManagedChange($Entry) {
    if ($Entry.Path -ceq $runRelative -or $Entry.Status[0] -notin @(' ', '?') -or !$managedRuns[$Entry.Path]) { return $false }
    $path = Join-Path $repo $Entry.Path
    (Test-Path -LiteralPath $path -PathType Leaf) -and (Get-FileHash -LiteralPath $path).Hash -ceq $managedRuns[$Entry.Path]
}

function Get-OtherManagedRunPaths {
    foreach ($entry in $managedRuns.GetEnumerator()) {
        if ($entry.Key -ceq $runRelative -or $entry.Key -cnotmatch '^docs/runs/M\d{2}\.json$') { continue }
        $file = Join-Path $repo $entry.Key
        if ((Test-Path -LiteralPath $file -PathType Leaf) -and (Get-FileHash -LiteralPath $file).Hash -ceq $entry.Value) {
            $entry.Key
        }
    }
}

function Get-PlanAuthorizationDigest {
    $hashes = foreach ($path in @('docs/tanda.md', 'roadmap.md', 'docs/dependencias-tanda.json')) {
        if (Test-Path -LiteralPath $path -PathType Leaf) { (Get-FileHash -LiteralPath $path).Hash }
        else { '-' }
    }
    $hashes -join '-'
}

function Assert-PlanAuthorization {
    if ((Get-PlanAuthorizationDigest) -cne $configDigest) {
        Stop-Auto 'configuracion_global' 'Cambió la autorización o el orden de dependencias durante la tanda.' 'Comprueba el roadmap, las dependencias y los ajustes antes de continuar.'
    }
}
