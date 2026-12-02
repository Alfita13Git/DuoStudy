function Assert-AutoShape($Value, [string[]]$Fields, [string]$Label) {
    if ($Value -isnot [System.Collections.IDictionary] -or
        $Value.Count -ne $Fields.Count -or @($Value.Keys | Where-Object { $_ -cnotin $Fields }).Count) {
        throw "Formato inválido de $Label. Se esperaban los campos $($Fields -join ', ')."
    }
}

function Assert-AutoString($Value, [string]$Label, [int]$Max = 2000) {
    if ($Value -isnot [string] -or [string]::IsNullOrWhiteSpace($Value) -or
        $Value.Length -gt $Max -or $Value -match '[\x00-\x1f\x7f]') {
        throw "Formato inválido de $Label. Se esperaba texto de una línea con un máximo de $Max caracteres."
    }
}

function Resolve-AutoDecision($Proposal) {
    Assert-AutoShape $Proposal @('id', 'pregunta', 'categoria', 'modulos', 'opciones') 'propuesta'
    $proposalId = $Proposal.id
    if ($proposalId -isnot [string] -or $proposalId -cnotmatch '^[A-Za-z][A-Za-z0-9._-]{0,63}$') {
        throw 'El identificador de la decisión debe ser único y tener entre 1 y 64 caracteres.'
    }
    Assert-AutoString $Proposal.pregunta 'pregunta'
    $categories = @('flujo-principal', 'tecnica', 'reversible', 'modelo-de-datos', 'exportacion', 'borrado', 'seguridad', 'coste', 'transversal', 'irreversible')
    if ($Proposal.categoria -isnot [string] -or $Proposal.categoria -cnotin $categories) {
        throw "Categoría de decisión inválida para $proposalId."
    }
    if ($Proposal.modulos -isnot [System.Collections.IList] -or !$Proposal.modulos.Count -or
        @($Proposal.modulos | Sort-Object -Unique).Count -ne $Proposal.modulos.Count -or
        ($Proposal.modulos -ccontains 'todos' -and $Proposal.modulos.Count -ne 1)) {
        throw "Ámbito de módulos inválido para $proposalId."
    }
    $applies = $false
    foreach ($module in $Proposal.modulos) {
        if ($module -isnot [string]) { throw "Módulo afectado inválido para $proposalId." }
        if ($module -ceq 'todos' -or $module -ceq $id) {
            $applies = $true
        } elseif ($module -cmatch '^(M[0-9]{2})\s*[-–—]\s*(M[0-9]{2})$') {
            if ($Matches[1] -cgt $Matches[2]) { throw "Tramo invertido en $proposalId." }
            if ($id -cge $Matches[1] -and $id -cle $Matches[2]) { $applies = $true }
        } elseif ($module -cnotmatch '^M[0-9]{2}$') {
            throw "Módulo afectado inválido para $proposalId."
        }
    }
    if (!$applies) { throw "La propuesta $proposalId debe incluir el módulo $id." }

    if ($Proposal.opciones -isnot [System.Collections.IList] -or $Proposal.opciones.Count -lt 1 -or
        $Proposal.opciones.Count -gt 3 -or ($Proposal.categoria -ceq 'flujo-principal' -and $Proposal.opciones.Count -lt 2)) {
        throw "La propuesta $proposalId requiere opciones distintas y el flujo principal requiere dos o tres."
    }
    $options = [ordered]@{}
    foreach ($option in $Proposal.opciones) {
        $fields = @('id', 'texto')
        if ($option -is [System.Collections.IDictionary] -and $option.Contains('razon')) { $fields += 'razon' }
        Assert-AutoShape $option $fields 'opción'
        if ($fields -contains 'razon') { Assert-AutoString $option.razon 'razón de opción' 500 }
        if ($Proposal.categoria -ceq 'flujo-principal' -and !$option.razon) { throw 'Cada alternativa debe explicar el efecto para el usuario.' }
        if ($option.id -isnot [string] -or $option.id -cnotmatch '^[A-Za-z][A-Za-z0-9._-]{0,63}$' -or
            $options.Contains($option.id)) {
            throw "Identificador de opción inválido o repetido para $proposalId."
        }
        Assert-AutoString $option.texto 'texto de opción'
        if ($option.texto.Trim() -in $options.Values) { throw "Opciones repetidas para $proposalId." }
        $options[$option.id] = $option.texto.Trim()
    }

    $alternatives = ($options.GetEnumerator() | ForEach-Object { "$($_.Key) ($($_.Value))" }) -join ' · '
    $result = @{
        Id = $proposalId
        Question = $Proposal.pregunta.Trim()
        Recommendation = [string]($options.Values | Select-Object -First 1)
        Modules = @($Proposal.modulos)
        Reasons = "Opciones $alternatives."
        Status = 'fuera_de_alcance'
        Action = "Responde a $proposalId en docs/cola-decisiones.md."
    }
    if ($Proposal.categoria -ceq 'flujo-principal') {
        $result.Status = 'irreversible'
        return $result
    }
    if ($Proposal.categoria -cin @('tecnica', 'seguridad', 'modelo-de-datos', 'reversible') -and
        $Proposal.modulos.Count -eq 1 -and $Proposal.modulos[0] -ceq $id) {
        $result.Status = 'tecnica'
        $result.Reasons = 'Solución técnica dentro del módulo autorizado. Aplica el acuerdo vigente, conserva los datos y verifica la solución con pruebas.'
        return $result
    }
    return $result
}

function Format-AutoReviewText([string]$Value) {
    $Value.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;').Replace([string][char]96, '&#96;').Replace('[', '&#91;').Replace(']', '&#93;')
}

function Assert-AutoReviewResult($output, [string]$Lens) {
    Assert-AutoShape $output @('veredicto', 'comprobado', 'no_comprobado', 'hallazgos') "revisión $($Lens)"
    Assert-AutoString $output.comprobado "cobertura de $($Lens)"
    Assert-AutoString $output.no_comprobado "limitaciones de $($Lens)"
    if ($output.veredicto -isnot [string] -or $output.veredicto -cnotin @('OK', 'hallazgos', 'insuficiente') -or
        $output.hallazgos -isnot [System.Collections.IList] -or $output.hallazgos.Count -gt 3 -or
        ($output.veredicto -ceq 'OK' -and $output.hallazgos.Count) -or
        ($output.veredicto -ceq 'hallazgos' -and !$output.hallazgos.Count)) {
        throw "Veredicto incompatible con los hallazgos de $($Lens)."
    }
    foreach ($finding in $output.hallazgos) {
        Assert-AutoShape $finding @('archivo', 'impacto', 'reproduccion') "hallazgo de $($Lens)"
        Assert-AutoString $finding.archivo "archivo de $($Lens)" 240
        if ($finding.archivo -match '^[\\/.]|\\|(?:^|/)\.\.(?:/|$)|:(?![0-9]+$)') {
            throw "El hallazgo de $($Lens) debe indicar una ruta relativa."
        }
        Assert-AutoString $finding.impacto "impacto de $($Lens)"
        Assert-AutoString $finding.reproduccion "reproducción de $($Lens)"
    }
}

function Invoke-AutoReview([string]$Base, [switch]$Delta) {
    $candidate = $run.commit
    $target = "$Base..$candidate"
    $round = if ($Delta) { 'incremental' } else { 'completa' }
    if (!$journal.reviewRounds) { $journal.reviewRounds = @{} }
    $key = "$round-$target"
    $record = $journal.reviewRounds[$key]
    if (!$record) {
        $record = @{ base = $Base; candidate = $candidate; mode = $round; lenses = @{} }
        $journal.reviewRounds[$key] = $record
    }
    $lenses = if ($Delta) {
        [ordered]@{ 'correccion' = 'Comprueba si cada hallazgo abierto queda resuelto. Amplía solo a los contratos, criterios y pruebas directamente afectados.' }
    } else {
        [ordered]@{
            'datos-contratos' = 'Integridad y evolución de datos, contratos entre capas, compatibilidad y criterios de aceptación afectados.'
            'seguridad-regresiones' = 'Límites de confianza, privacidad, permisos, manejo de errores y regresiones frente a comportamientos previos.'
        }
    }
    $evidence = (Get-CloseEvidence) -join ', '
    $verdicts = foreach ($lens in $lenses.GetEnumerator()) {
        $lensName = switch ($lens.Key) {
            'datos-contratos' { 'Datos y contratos' }
            'seguridad-regresiones' { 'Seguridad y regresiones' }
            default { 'Corrección técnica' }
        }
        $output = $record.lenses[$lens.Key]
        if (!$output) {
            Write-PanelProgress "Revisión $round en curso · $lensName."
            $instructions = if ($Delta) {
                "Compara únicamente el cambio nuevo entre los dos commits. Revisa estos hallazgos abiertos:$nl$((Get-CloseFindings $Base | ForEach-Object { Format-CloseFinding $_ }) -join $nl)"
            } else {
                'Revisa el intervalo completo desde la base del módulo. Evalúa tu perspectiva de forma independiente y evita consultar revisiones anteriores o la otra lente.'
            }
            $prompt = @"
Revisión $round de $id · $lensName. $($lens.Value)
Intervalo exacto: $target. $instructions
Consulta el criterio en $ficha, el guion frontend/e2e/$id.json si existe y la evidencia aplicable: $evidence. Usa git show en los commits indicados. Contrasta las aserciones con el resultado observable. Trabaja en solo lectura.
Devuelve exclusivamente el objeto del esquema. OK exige evidencia suficiente y ausencia de hallazgos en tu ámbito. Usa hallazgos para fallos reproducibles, e insuficiente si te falta evidencia. Indica qué comprobaste y qué quedó sin comprobar.
"@
            $output = Invoke-WithAutoRetry "review-$key-$($lens.Key)" {
                Assert-ClosePreflight $closeAllowed $Base -Review
                Invoke-AutoReadOnly $prompt 'autonomia-revision.schema.json' "review-$id-$key-$($lens.Key)"
            }
            Assert-AutoReviewResult $output $lens.Key
            $record.lenses[$lens.Key] = $output
            Save-Run 'en curso' "Resultado guardado · $lensName." -Remember
        } else {
            Assert-AutoReviewResult $output $lens.Key
        }
        $milestone = if ($run.fase -eq 4) { if ($lens.Key -ceq 'datos-contratos') { 70 } else { 76 } }
            elseif ($lens.Key -ceq 'datos-contratos') { 92 } else { 94 }
        Write-PanelProgress "Revisión recibida · $lensName · $($output.veredicto)." $milestone
        [pscustomobject]@{ Lens = $lens.Key; Review = $output }
    }
    $body = foreach ($entry in $verdicts) {
        $review = $entry.Review
        "### $($entry.Lens) · $($review.veredicto)"
        ''
        'Comprobado · ' + (Format-AutoReviewText $review.comprobado)
        'Pendiente de comprobar · ' + (Format-AutoReviewText $review.no_comprobado)
        ''
        $number = 0
        foreach ($finding in $review.hallazgos) {
            $number++
            "$number. " + (Format-AutoReviewText $finding.archivo) + ' · ' + (Format-AutoReviewText $finding.impacto)
            '   Reproducción · ' + (Format-AutoReviewText $finding.reproduccion)
        }
        ''
    }

    $statuses = @($verdicts | ForEach-Object { $_.Review.veredicto })
    $status = if ($statuses -ccontains 'insuficiente') { 'desacuerdo' }
        elseif (@($statuses | Where-Object { $_ -cne $statuses[0] }).Count) { 'desacuerdo' }
        else { $statuses[0] }
    $record.status = $status
    return @{
        Status = $status
        Body = "## Revisión $round de $target$nl$nl" + ($body -join $nl).TrimEnd()
        Action = if ($statuses -ccontains 'insuficiente') { "Aporta la evidencia que falta en la revisión de $id." }
            else { "Contrasta los resultados de las dos revisiones independientes de $id." }
    }
}

function Get-CloseLocalState {
    (@(Invoke-Git rev-parse HEAD) + @(Get-Snapshot $decisionFiles)) -join $nl
}

function Stop-ClosePreflight([string]$Reason, [string]$Action) {
    $journal.localCloseBlock = Get-CloseLocalState
    Stop-Auto 'preflight_cierre' $Reason $Action
}

function Test-CloseLocalResume([string]$Module, $Entry) {
    if (!$autonomous -or $Entry.parada_dura -cne 'preflight_cierre') { return $false }
    $path = Join-Path $logs "$Module-estado.json"
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    $saved = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json -AsHashtable
    $runRelative = "docs/runs/$Module.json"
    $saved.Contains('localCloseBlock') -and $saved.localCloseBlock -cne (Get-CloseLocalState)
}

function Get-CloseEvidence {
    if ($journal.ui -cne 'automatica') { return }
    $files = @($journal.evidence | Where-Object { $_ -cmatch "^docs/evidence/$id/[a-f0-9]{12}-f[35](?:-[a-f0-9]{12})?-intento[12]/[^/]+$" })
    $committed = @(Invoke-Git ls-tree --name-only -r $run.commit -- "docs/evidence/$id")
    $files = @($files | Where-Object { $_ -cin $committed })
    $report = $files | Where-Object { $_.EndsWith('/resultado.json') } | Select-Object -Last 1
    if (!$report) { return }
    $directory = $report.Substring(0, $report.LastIndexOf('/') + 1)
    $files | Where-Object { $_.StartsWith($directory, [StringComparison]::Ordinal) }
}

function Assert-CloseTree([string[]]$Allowed) {
    Assert-PanelRunning
    Assert-PlanAuthorization
    $staged = @(Invoke-Git diff --cached --name-only --)
    if ($staged.Count) {
        Stop-ClosePreflight "El índice contiene cambios preparados: $($staged -join ', ')." 'Conserva o integra esos cambios fuera de la tanda y pulsa Continuar.'
    }
    $foreign = @(Get-Changed | Where-Object { $_.Path -cne $runRelative -and $_.Path -cnotin $Allowed })
    if ($foreign.Count) {
        Stop-ClosePreflight "Cambios ajenos al módulo: $($foreign.Path -join ', ')." 'Conserva los archivos indicados fuera del candidato y pulsa Continuar.'
    }
    if (!(Test-Path -LiteralPath $ficha -PathType Leaf)) {
        Stop-ClosePreflight "Falta la ficha $ficha." 'Recupera la ficha aprobada y pulsa Continuar.'
    }

}

function Assert-ClosePreflight([string[]]$Allowed, [string]$Base, [switch]$Review) {
    Assert-CloseTree $Allowed
    if (!$Base -or $Base -cnotmatch '\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z' -or
        $run.commit -cnotmatch '\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z' -or $Base -ceq $run.commit) {
        Stop-ClosePreflight "El intervalo de revisión guardado para $id no es válido." 'Comprueba la base y el candidato del punto de control.'
    }
    & git -C $repo merge-base --is-ancestor $Base $run.commit
    $validBase = $LASTEXITCODE -eq 0
    & git -C $repo merge-base --is-ancestor $run.commit HEAD
    if (!$validBase -or $LASTEXITCODE -ne 0) {
        Stop-ClosePreflight "Los commits de revisión de $id no pertenecen al historial esperado." 'Recupera la rama y el candidato del punto de control.'
    }

    if ($Review) {
        $working = @(Get-Changed | Where-Object { $_.Path -cin (@($ficha) + @($journal.scope)) })
        if ($working.Count) {
            Stop-ClosePreflight "El candidato tiene cambios sin incorporar: $($working.Path -join ', ')." 'Valida e incorpora esos cambios al candidato mediante el ejecutor antes de revisarlo.'
        }
    }
    if ($Review -and $uiMode -ceq 'automática' -and $journal.ui -cnotin @('automatica', 'aceptada') -and
        (Test-NeedsBrowser @(Invoke-Git diff --name-only $journal.base $run.commit -- frontend/))) {
        Stop-ClosePreflight "Falta la aceptación de navegador requerida para $id." 'Registra la aceptación del candidato antes de solicitar revisión.'
    }
    if ($journal.ui -ceq 'automatica') {
        $files = @(Get-CloseEvidence)
        $report = $files | Where-Object { $_.EndsWith('/resultado.json') } | Select-Object -First 1
        $valid = $false
        if ($report) {
            try {
                $result = (Invoke-Git show "$($run.commit):$report") -join $nl | ConvertFrom-Json -AsHashtable
                $valid = $result.modulo -ceq $id -and $result.estado -ceq 'ok' -and !$result.pendientes.Count -and
                    $result.comprobados.Count -gt 0 -and $files.Count -eq ($result.comprobados.Count + 1)
                $criteriaJson = & node (Join-Path $PSScriptRoot 'aceptacion-ui.mjs') --criterios $id
                $expected = @(ConvertFrom-Json -InputObject ($criteriaJson -join $nl) -AsHashtable -ErrorAction Stop)
                if ($LASTEXITCODE -ne 0 -or $expected.Count -ne $result.comprobados.Count) { $valid = $false }
                foreach ($criterion in $expected) {
                    if (@($result.comprobados | Where-Object { $_.id -ceq $criterion.id -and $_.sha256 -ceq $criterion.sha256 }).Count -ne 1) {
                        $valid = $false
                    }
                }
                foreach ($criterion in $result.comprobados) {
                    if ($criterion.id -cnotmatch '^\d+$' -or
                        ($report -replace '/resultado\.json$', "/criterio-$($criterion.id).png") -cnotin $files) {
                        $valid = $false
                    }
                }
                foreach ($file in $files) { $null = Invoke-Git cat-file -t "$($run.commit):$file" }
            } catch {
                $valid = $false
            }
        }
        if (!$valid) {
            Stop-ClosePreflight "Falta evidencia de navegador válida en el candidato de $id." 'Recupera o vuelve a generar el informe satisfactorio y las capturas de este candidato.'
        }
    }
}

function Test-CloseFinalReview {
    $record = if ($journal.reviewRounds) { $journal.reviewRounds["completa-$($journal.base)..$($run.commit)"] }
    $record.status -ceq 'OK' -and $record.lenses['datos-contratos'].veredicto -ceq 'OK' -and
        $record.lenses['seguridad-regresiones'].veredicto -ceq 'OK'
}

function Get-LatestCloseReview {
    if ($journal.lastCloseReview) { return $journal.lastCloseReview }
    # Older checkpoints kept the interval in the last report section.
    if (Test-Path -LiteralPath $reviewRelative -PathType Leaf) {
        $heading = Select-String -LiteralPath $reviewRelative -Pattern '^## Revisión (?:completa de |incremental de |de )?[a-f0-9]{40,64}\.\.([a-f0-9]{40,64})$' | Select-Object -Last 1
        if ($heading) { return $heading.Matches[0].Groups[1].Value }
    }
}

function Format-CloseFinding([string]$Value) {
    $line = ($Value -replace '\s+', ' ').Trim()
    if ($line.Length -le 900) { return $line }
    $line.Substring(0, 899) + '…'
}

function Get-CloseFindings([string]$Candidate) {
    $record = @($journal.reviewRounds.Values | Where-Object {
        $_.candidate -ceq $Candidate -and $_.status -ceq 'hallazgos'
    } | Sort-Object mode | Select-Object -First 1)
    if ($record.Count) {
        foreach ($lens in $record[0].lenses.Values) {
            foreach ($item in $lens.hallazgos) {
                "- $($item.archivo) · $($item.impacto) · Reproducción: $($item.reproduccion)"
            }
        }
        return
    }
    if (!(Test-Path -LiteralPath $reviewRelative -PathType Leaf) -or !$Candidate) { return }
    $matching = $false
    foreach ($line in Get-Content -LiteralPath $reviewRelative) {
        if ($line -match '^## ') { $matching = $line.EndsWith("..$Candidate", [StringComparison]::Ordinal) }
        if ($matching -and $line -match '^(?:\d+\. | +Reproducción · )') { $line }
    }
}

function Get-CloseCorrectionPrompt {
    $findings = @(Get-CloseFindings $run.commit | ForEach-Object { Format-CloseFinding $_ })
    if (!$findings.Count) {
        Stop-Auto 'formato' "Faltan los hallazgos abiertos del candidato $($run.commit)." "Comprueba el último intervalo de $reviewRelative."
    }
    $paths = @($findings | ForEach-Object { if ($_ -match '^(?:- |\d+\. )([^·]+)') { $Matches[1].Trim() } } | Sort-Object -Unique)
    $tests = @($journal.scope | Where-Object { $_ -match '(?:/tests?/|/e2e/|\.test\.)' })
    $criteria = Get-AcceptanceSection
    @"
Corrección técnica de $id sobre $($run.commit).
Hallazgos abiertos:
$($findings -join $nl)
Archivos señalados: $($paths -join ', ').
Pruebas previstas que puedes consultar: $($tests -join ', ').
Criterios aplicables de $ficha (usa los afectados):
$criteria
Fuentes: el intervalo de este candidato en $reviewRelative, los acuerdos aplicables de docs/decisions.md y la evidencia $( (Get-CloseEvidence) -join ', ').
Corrige solo los hallazgos confirmados, dentro del alcance autorizado en scripts/auto/logs/$id-alcance.txt; añade o ajusta las pruebas del comportamiento afectado. Documenta brevemente qué corregiste y qué descartaste con motivo. Conserva los criterios, context.md y los datos existentes. El ejecutor administra Git, las fichas de ejecución y el cierre.
"@
}
