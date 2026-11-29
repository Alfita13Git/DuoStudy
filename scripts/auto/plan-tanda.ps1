# Planificación y respuestas del panel. El ejecutor invoca estos pasos con el candado de la tanda.

function Read-TandaDependencies([string[]]$Roadmap) {
    $path = Join-Path $repo 'docs/dependencias-tanda.json'
    $overrides = if (Test-Path -LiteralPath $path) {
        [IO.File]::ReadAllText($path) | ConvertFrom-Json -AsHashtable -ErrorAction Stop
    } else { @{} }
    if ($overrides -isnot [System.Collections.IDictionary]) {
        throw 'docs/dependencias-tanda.json debe ser un objeto con módulos y listas de prerrequisitos.'
    }

    $dependencies = @{}
    $preceding = [System.Collections.Generic.List[string]]::new()
    foreach ($module in $Roadmap) {
        $dependencies[$module] = if ($overrides.Contains($module)) {
            $required = $overrides[$module]
            if ($required -isnot [System.Collections.IList] -or
                @($required | Sort-Object -Unique).Count -ne $required.Count -or
                @($required | Where-Object { $_ -isnot [string] -or $_ -cnotin $preceding }).Count) {
                throw "Dependencias inválidas de $module. Declara módulos anteriores del roadmap sin duplicados."
            }
            ,@($required)
        } else { ,$preceding.ToArray() }
        $preceding.Add($module)
    }

    foreach ($declared in $overrides.Keys) {
        if ($declared -cnotin $Roadmap) { throw "La dependencia declarada para $declared no corresponde a un módulo del roadmap." }
    }
    return $dependencies
}

function Get-TandaBlockingDependencies([string]$Module, $Dependencies, $Runs) {
    $seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $queue = [System.Collections.Generic.Queue[string]]::new()
    foreach ($dependency in $Dependencies[$Module]) { $queue.Enqueue($dependency) }
    $blocked = while ($queue.Count) {
        $dependency = $queue.Dequeue()
        if (!$seen.Add($dependency)) { continue }
        if ($Runs[$dependency].estado -ne 'hecho') { $dependency }
        foreach ($required in $Dependencies[$dependency]) { $queue.Enqueue($required) }
    }
    $blocked | Sort-Object
}

function Invoke-TandaDecisionCheckpoint {
    $json = & node (Join-Path $repo 'scripts/panel/decision-checkpoint.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron aplicar las respuestas guardadas en el panel.' }
    $result = ($json -join $nl) | ConvertFrom-Json -AsHashtable
    foreach ($failure in $result.errors) {
        Write-Host "Respuesta pendiente sin registrar · $($failure.id) · $($failure.message)"
    }
    foreach ($response in $result.applied) {
        Write-Host "Respuesta del panel registrada · $response"
        $response
    }
}

function Save-TandaDecisionOptions($Proposal, $Choice) {
    $options = foreach ($option in ($Proposal.opciones | Select-Object -First 3)) {
        @{
            id = $option.id
            text = $option.texto
            reason = $option.razon
            recommended = $option.texto.Trim() -ceq $Choice.Recommendation
        }
    }
    $document = @{
        id = $Choice.Id
        question = $Choice.Question
        recommendation = $Choice.Recommendation
        blocks = $Choice.Modules -join ', '
        rationale = $Choice.Reasons
        choices = @($options)
    }
    $folder = Join-Path $logs 'opciones-decision'
    Write-Text (Join-Path $folder "$($Choice.Id).json") (($document | ConvertTo-Json -Depth 5) + $nl)
}

function Read-TandaShelf($Path) {
    [IO.File]::ReadAllText($Path) | ConvertFrom-Json -AsHashtable
}

function Get-TandaCandidateBeforeRestore([string]$Requested, [string[]]$Candidates) {
    $shelfPath = Join-Path $logs "$Requested-estacionado.json"
    if (!(Test-Path -LiteralPath $shelfPath -PathType Leaf) -or (Read-TandaShelf $shelfPath).estado -cne 'estacionado') { return }
    $runs = Read-TandaRuns $Candidates
    $head = Invoke-Git rev-parse HEAD
    $owners = @(foreach ($candidate in $Candidates) {
        $entry = $runs[$candidate]
        if ($candidate -ceq $Requested -or !$entry.commit -or $entry.estado -ceq 'hecho') { continue }
        $checkpointPath = Join-Path $logs "$candidate-estado.json"
        if ((Test-Path -LiteralPath $checkpointPath -PathType Leaf) -and (Read-TandaShelf $checkpointPath).head -ceq $head) {
            $candidate
        }
    })
    if ($owners.Count -eq 1) { $owners[0] }
}

function Test-TandaParkedRun {
    $record = Join-Path $logs "$id-estacionado.json"
    if (!$managedRuns[$runRelative] -or !(Test-Path -LiteralPath $runPath -PathType Leaf) -or
        (Get-FileHash -LiteralPath $runPath).Hash -cne $managedRuns[$runRelative] -or
        !(Test-Path -LiteralPath $record -PathType Leaf) -or !(Test-Path -LiteralPath $journalPath -PathType Leaf)) { return $false }
    $shelf = Read-TandaShelf $record
    return $shelf.version -eq 1 -and $shelf.module -ceq $id -and $shelf.estado -ceq 'estacionado' -and
        (Get-FileHash -LiteralPath $journalPath).Hash -ceq $shelf.journalHash
}

function Write-TandaShelf($Path, $Shelf) {
    Write-Text $Path (($Shelf | ConvertTo-Json -Depth 10) + $nl)
}

function Get-TandaStash($Message) {
    $rows = @(Invoke-Git stash list '--format=%H%x09%gs')
    $matching = @($rows | Where-Object { $_.EndsWith(": $Message", [StringComparison]::Ordinal) })
    if ($matching.Count -ne 1) { return }
    ($matching[0] -split '\t', 2)[0]
}

function Write-TandaBytes($Path, [byte[]]$Bytes) {
    $directory = [IO.Path]::GetDirectoryName($Path)
    $temporary = Join-Path $directory ([IO.Path]::GetRandomFileName() + '.tmp')
    [IO.File]::WriteAllBytes($temporary, $Bytes)
    [IO.File]::Move($temporary, $Path, $true)
}

function Get-TandaPathHash($Path) {
    $full = Join-Path $repo $Path
    if (!(Test-Path -LiteralPath $full)) { return '-' }
    $entry = Get-Item -LiteralPath $full -Force
    if ($entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "No se puede estacionar una ruta que no sea un archivo normal: $Path."
    }
    (Get-FileHash -LiteralPath $full -Algorithm SHA256).Hash
}

function Suspend-TandaModule([string[]]$OtherRunPaths = @()) {
    $record = Join-Path $logs "$id-estacionado.json"
    if (Test-Path -LiteralPath $record) {
        $saved = Read-TandaShelf $record
        if ($saved.estado -eq 'estacionado') {
            $shared = @($runRelative) + $OtherRunPaths + $decisionFiles
            $foreign = @(Get-Changed | Where-Object { $_.Status[0] -notin @(' ', '?') -or $_.Path -cnotin $shared })
            $conflicts = @(@($foreign.Path) + @(Invoke-Git diff --cached --name-only --) | Sort-Object -Unique)
            if ($conflicts.Count) {
                return @{ Safe = $false; Conflicts = $conflicts; Reason = "El árbol tiene cambios pendientes en $($conflicts -join ', ')." }
            }
            if ((Invoke-Git rev-parse --symbolic-full-name HEAD) -cne $saved.branch -or
                !(Test-Path -LiteralPath $journalPath) -or
                (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash -cne $saved.journalHash) {
                return @{ Safe = $false; Reason = 'La rama o el punto de control cambió después del estacionado.' }
            }
            return @{ Safe = $true; Paths = @($saved.files | ForEach-Object path); Stash = $saved.stash }
        }
        if ($saved.estado -ne 'restaurado') {
            return @{ Safe = $false; Reason = 'Existe un estacionado incompleto. Comprueba el registro antes de mover cambios.' }
        }
    }
    if ($run.commit) {
        return @{ Safe = $false; Reason = 'El candidato ya está en HEAD. Necesita revisión antes de usarse en otro módulo.' }
    }

    $changes = @(Get-Changed)
    $staged = @($changes | Where-Object { $_.Status[0] -notin @(' ', '?') })
    if ($staged.Count -or (Invoke-Git diff --cached --name-only --)) {
        return @{ Safe = $false; Conflicts = @($staged.Path); Reason = 'El índice contiene cambios preparados.' }
    }

    $checkpoint = if (Test-Path -LiteralPath $journalPath) { Read-TandaShelf $journalPath }
    $owned = @($ficha, $reviewRelative) + @($checkpoint.scope | Where-Object { $_ }) + @($checkpoint.evidence | Where-Object { $_ })
    $ignored = @($runRelative) + $OtherRunPaths + $decisionFiles
    $work = @($changes | Where-Object { $_.Path -cnotin $ignored })
    $conflicts = @($work | Where-Object {
        $_.Path -cnotin $owned -or $_.Path -cnotmatch '^(?:backend/|frontend/|shared/|contracts/|docs/)' -or
        $_.Status -cnotin @('??', ' M', ' D') -or
        $_.Path -cmatch '^(?:docs/(?:tanda\.md|dependencias-tanda\.json|pendientes\.md|informes/|fases/)|docs/runs/)'
    })
    if ($conflicts.Count) {
        return @{ Safe = $false; Conflicts = @($conflicts.Path); Reason = 'Hay rutas compartidas o sin un alcance de módulo verificado.' }
    }
    $head = Invoke-Git rev-parse HEAD
    if (!$checkpoint -or $checkpoint.head -cne $head -or
        (@(Get-Snapshot) -join $nl) -cne (@($checkpoint.snapshot) -join $nl)) {
        return @{ Safe = $false; Conflicts = @($work.Path); Reason = 'Los cambios no coinciden con el punto de control guardado.' }
    }

    $journalHash = (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash
    if (!$work.Count) {
        $shelf = @{
            version = 1; module = $id; estado = 'estacionado'; stash = $null
            base = $head; branch = Invoke-Git rev-parse --symbolic-full-name HEAD
            backup = $null; files = @(); journalHash = $journalHash
        }
        Write-TandaShelf $record $shelf
        return @{ Safe = $true; Paths = @(); Stash = $null }
    }

    $nonce = [guid]::NewGuid().ToString('N')
    $backup = Join-Path $logs "estacionado-$id-$nonce"
    [void][IO.Directory]::CreateDirectory($backup)
    $files = @(
        foreach ($change in $work) {
            $hash = Get-TandaPathHash $change.Path
            $rawName = [guid]::NewGuid().ToString('N') + '.bin'
            if ($hash -ne '-') {
                [IO.File]::Copy((Join-Path $repo $change.Path), (Join-Path $backup $rawName))
                if ((Get-FileHash -LiteralPath (Join-Path $backup $rawName) -Algorithm SHA256).Hash -cne $hash) {
                    throw "El archivo cambió mientras se preparaba el estacionado: $($change.Path)."
                }
            }
            @{ path = $change.Path; hash = $hash; raw = $rawName; status = $change.Status }
        }
    )
    $paths = @($files | ForEach-Object path)
    $literal = @($paths | ForEach-Object { ":(literal)$_" })
    $remaining = @(Get-Snapshot $paths) -join $nl
    $message = "DuoStudy $id $nonce"
    $shelf = @{
        version = 1; module = $id; estado = 'preparando'; stash = $null; message = $message
        base = $head; branch = Invoke-Git rev-parse --symbolic-full-name HEAD
        backup = [IO.Path]::GetFileName($backup); files = $files; journalHash = $journalHash
    }
    Write-TandaShelf $record $shelf
    if ((Invoke-Git rev-parse HEAD) -cne $head -or
        (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash -cne $journalHash -or
        (@(Get-Snapshot) -join $nl) -cne (@($checkpoint.snapshot) -join $nl)) {
        throw 'El árbol cambió antes de guardar el estacionado.'
    }

    Invoke-Git stash push --include-untracked -m $message -- @literal | Out-Null
    $shelf.stash = Get-TandaStash $message
    if (!$shelf.stash -or (Invoke-Git rev-parse HEAD) -cne $head -or
        (@(Get-Snapshot $paths) -join $nl) -cne $remaining -or
        @(Get-Changed | Where-Object { $_.Path -cin $paths }).Count) {
        Write-TandaShelf $record $shelf
        throw 'El estacionado no dejó intactos HEAD y las rutas ajenas. Comprueba el registro antes de continuar.'
    }
    $shelf.estado = 'estacionado'
    Write-TandaShelf $record $shelf
    return @{ Safe = $true; Paths = $paths; Stash = $shelf.stash }
}

function Restore-TandaModule([string[]]$OtherRunPaths = @()) {
    $record = Join-Path $logs "$id-estacionado.json"
    if (!(Test-Path -LiteralPath $record)) { return }
    $shelf = Read-TandaShelf $record
    if ($shelf.estado -eq 'restaurado') { return }
    $hasFiles = [bool]$shelf.files.Count
    $invalidStash = if ($hasFiles) {
        $shelf.stash -cnotmatch '^(?:[0-9a-f]{40}|[0-9a-f]{64})$' -or
            $shelf.backup -cnotmatch "^estacionado-$id-[0-9a-f]{32}$"
    } else { $shelf.stash -or $shelf.backup }
    if ($shelf.version -ne 1 -or $shelf.module -cne $id -or $shelf.estado -ne 'estacionado' -or
        $shelf.base -cnotmatch '^(?:[0-9a-f]{40}|[0-9a-f]{64})$' -or $invalidStash -or
        (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash -cne $shelf.journalHash) {
        Stop-Auto 'alcance' 'El estacionado requiere comprobarse antes de restaurar.' "Consulta $record y conserva los cambios locales."
    }

    $head = Invoke-Git rev-parse HEAD
    if ((Invoke-Git rev-parse --symbolic-full-name HEAD) -cne $shelf.branch -or
        ($hasFiles -and (Invoke-Git rev-parse "$($shelf.stash)^1") -cne $shelf.base)) {
        Stop-Auto 'alcance' 'La rama o base del estacionado cambió.' "Comprueba $record antes de restaurarlo."
    }
    & git -C $repo merge-base --is-ancestor $shelf.base $head
    if ($LASTEXITCODE -ne 0) {
        Stop-Auto 'alcance' 'El historial ya no contiene la base del estacionado.' "Comprueba $record antes de restaurarlo."
    }

    $foreign = @(Get-Changed | Where-Object {
        $_.Status[0] -notin @(' ', '?') -or $_.Path -cnotin (@($runRelative) + $OtherRunPaths + $decisionFiles)
    })
    $staged = @(Invoke-Git diff --cached --name-only --)
    if ($foreign.Count -or $staged.Count) {
        $paths = @($foreign.Path) + $staged | Sort-Object -Unique
        Stop-Auto 'alcance' "Hay cambios que impiden recuperar ${id}: $($paths -join ', ')." "Conserva esas rutas y consulta $record."
    }
    if (!$hasFiles) {
        $journal.head = $head
        $journal.snapshot = @(Get-Snapshot)
        Write-TandaShelf $journalPath $journal
        $shelf.estado = 'restaurado'
        Write-TandaShelf $record $shelf
        return
    }

    $paths = @($shelf.files | ForEach-Object path)
    $literal = @($paths | ForEach-Object { ":(literal)$_" })
    $third = & git -C $repo rev-parse --verify --quiet "$($shelf.stash)^3"
    $pathsInStash = @((@(
        Invoke-Git diff --name-only --no-renames -z $shelf.base $shelf.stash --
        if ($third) { Invoke-Git ls-tree -r --name-only -z $third }
    ) -join ([char]0)) -split [char]0 | Where-Object { $_ } | Sort-Object -Unique)
    if (($pathsInStash -join $nl) -cne (@($paths | Sort-Object -Unique) -join $nl)) {
        Stop-Auto 'alcance' 'El contenido del estacionado no corresponde al alcance guardado.' "Comprueba $record antes de restaurarlo."
    }

    if (Invoke-Git diff --name-only --no-renames $shelf.base $head -- @literal) {
        Stop-Auto 'alcance' 'Los commits posteriores tocaron rutas del estacionado.' "Comprueba las rutas compartidas y el alcance en $record."
    }

    $backup = Join-Path $logs $shelf.backup
    foreach ($file in $shelf.files) {
        if ($file.raw -cnotmatch '^[0-9a-f]{32}\.bin$' -or $file.path -cin (@($runRelative, 'context.md') + $decisionFiles) -or
            ($file.hash -ne '-' -and (Get-FileHash -LiteralPath (Join-Path $backup $file.raw) -Algorithm SHA256).Hash -cne $file.hash)) {
            Stop-Auto 'alcance' 'Falta una copia íntegra del estacionado.' "Comprueba $record y $backup."
        }
    }

    $remaining = @(Get-Snapshot $paths) -join $nl
    $shelf.estado = 'restaurando'
    Write-TandaShelf $record $shelf
    Invoke-Git stash apply $shelf.stash | Out-Null
    if ((Invoke-Git rev-parse HEAD) -cne $head -or (@(Get-Snapshot $paths) -join $nl) -cne $remaining -or
        (@(Get-Changed | Where-Object { $_.Path -cin $paths } | ForEach-Object { "$($_.Status) $($_.Path)" } | Sort-Object) -join $nl) -cne
        (@($shelf.files | ForEach-Object { "$($_.status) $($_.path)" } | Sort-Object) -join $nl)) {
        Stop-Auto 'alcance' 'La restauración dejó una diferencia inesperada.' "Conserva el árbol y consulta $record."
    }

    # Git puede convertir los finales de línea al materializar el estacionado.
    foreach ($file in $shelf.files) {
        $actual = Get-TandaPathHash $file.path
        if ($file.hash -eq '-' -or $actual -ceq $file.hash) { continue }
        $copy = Join-Path $backup $file.raw
        $target = Join-Path $repo $file.path
        if ($actual -eq '-' -or (Invoke-Git hash-object "--path=$($file.path)" -- $copy) -cne
            (Invoke-Git hash-object "--path=$($file.path)" -- $target)) {
            Stop-Auto 'alcance' 'Una ruta reaplicada no coincide con su copia.' "Conserva el árbol y consulta $record."
        }
        Write-TandaBytes $target ([IO.File]::ReadAllBytes($copy))
    }
    if ((Invoke-Git rev-parse HEAD) -cne $head -or (@(Get-Snapshot $paths) -join $nl) -cne $remaining) {
        Stop-Auto 'alcance' 'El árbol cambió al restaurar los archivos guardados.' "Conserva el árbol y consulta $record."
    }
    $journal.head = $head
    $journal.snapshot = @(Get-Snapshot)
    Write-TandaShelf $journalPath $journal
    $shelf.estado = 'restaurado'
    Write-TandaShelf $record $shelf
}
