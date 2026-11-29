#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$auto = Split-Path $PSScriptRoot
. (Join-Path $auto 'autonomia.ps1')
. (Join-Path $auto 'autonomia-criterios.ps1')

$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $auto 'tanda.ps1'), [ref]$null, [ref]$null)
$names = 'Get-Changed', 'Get-Snapshot', 'Get-AcceptanceSection', 'Test-NeedsBrowser', 'Save-Run',
    'Assert-Resume', 'Assert-Scope', 'Invoke-Review', 'Test-AutoReviewResume', 'Invoke-Module'
$functions = $ast.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in $names }, $true)
. ([scriptblock]::Create(($functions.Extent.Text -join [Environment]::NewLine)))

function Assert-That($Condition, $Message) { if (!$Condition) { throw $Message } }
function Invoke-Git {
    & git -C $repo @args
    if ($LASTEXITCODE) { throw "Git falló: $($args[0])" }
}
function Write-Text($Path, $Text) { [IO.File]::WriteAllText($Path, $Text) }
function Test-ManagedChange { $false }
function Get-OtherManagedRunPaths { }
function Test-TandaParkedRun { $false }
function Restore-TandaModule { }
function Assert-PanelRunning { }
function Assert-PlanAuthorization { }
function Invoke-DecisionBoundary { }
function Assert-Decisions { }
function Assert-Tests { }
function Update-Roadmap { }
function Write-PanelProgress { }
function Invoke-WithAutoRetry($Key, $Operation) { & $Operation }
function Get-PhasePrompt($Phase, $Extra) { $Extra }

function New-ModuleCommit($Subject, $Allowed, [string[]]$ExceptPaths = @(), [switch]$IncludeRun) {
    Assert-Scope $Allowed -AllowRun
    $files = @(Get-Changed | Where-Object { $_.Path -cnotin $ExceptPaths -and ($_.Path -cne $runRelative -or $IncludeRun) })
    if ($files.Count) { Invoke-Git add -- @($files.Path) | Out-Null }
    Invoke-Git commit --quiet -m $Subject | Out-Null
    Invoke-Git rev-parse HEAD
}

function Invoke-Codex($Phase, $Prompt, $Allowed, $Suffix) {
    if ($Suffix -ceq '-correccion') {
        $calls.Add(@{ kind = 'correction'; prompt = $Prompt; candidate = $run.commit })
        Assert-That ($Prompt -match 'Criterio sintético' -and $Prompt -match 'backend/tests/check.txt' -and
            $Prompt -notmatch 'HISTORIAL PRIVADO|TRAZA LARGA|context\.md.+HISTORIAL') 'Contexto de corrección inesperado.'
        Add-Content -LiteralPath 'backend/product.txt' -Value 'Arreglo sintético'
    } else {
        Assert-That (Test-CloseFinalReview) 'Se intentó cerrar sin los dos OK finales.'
        $calls.Add(@{ kind = 'close'; candidate = $run.commit })
        Set-Content -LiteralPath 'context.md' -Value @(
            '## Módulo en curso','## Estado de módulos','## Autorizaciones vigentes','## Decisiones abiertas','## Próxima acción'
        )
        return "uno$nl" + "dos$nl" + "tres$nl" + "cuatro$nl" + 'cinco'
    }
}

function Invoke-AutoReadOnly($Prompt, $SchemaName, $Key) {
    if ($sim.pause -and $Key.EndsWith('-seguridad-regresiones')) {
        $sim.pause = $false
        throw [OperationCanceledException]::new('Interrupción de prueba tras la primera lente final.')
    }
    $calls.Add(@{ kind = 'review'; prompt = $Prompt; key = $Key; candidate = $run.commit })
    if ($Key.EndsWith('-correccion') -and !$sim.firstDelta) {
        $sim.firstDelta = $run.commit
        return @{
            veredicto = 'hallazgos'; comprobado = 'Diff nuevo comprobado'; no_comprobado = 'Nada relevante'
            hallazgos = @(@{ archivo = 'backend/product.txt'; impacto = 'Queda un hallazgo tras el primer arreglo'; reproduccion = 'Repetir prueba sintética' })
        }
    }
    return @{ veredicto = 'OK'; comprobado = 'Intervalo comprobado'; no_comprobado = 'Nada relevante'; hallazgos = @() }
}

$repo = Join-Path ([IO.Path]::GetTempPath()) ('DuoStudy-cierre-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($repo)
Push-Location $repo
try {
    $nl = [Environment]::NewLine
    $id = 'M09'
    $autonomous = $true
    $uiMode = 'delegada'
    $reviewer = 'codex'
    $HastaFase = 5
    $ficha = 'docs/modules/M09.md'
    $runRelative = 'docs/runs/M09.json'
    $reviewRelative = 'docs/reviews/M09.md'
    $runPath = Join-Path $repo $runRelative
    $logs = Join-Path $repo 'logs'
    $journalPath = Join-Path $logs 'M09-estado.json'
    $decisionFiles = @('docs/decisions.md', 'docs/cola-decisiones.md')
    $calls = [Collections.Generic.List[hashtable]]::new()
    $sim = @{ pause = $true }
    $batch = @{ evidence = [Collections.Generic.List[string]]::new(); pending = [Collections.Generic.List[string]]::new() }
    New-Item -ItemType Directory -Path $logs,'backend/tests','frontend','docs/modules','docs/reviews','docs/runs','docs/evidence/M09/prueba-ajena' | Out-Null
    Invoke-Git init --quiet
    Invoke-Git config user.name 'DuoStudy test'
    Invoke-Git config user.email 'test@example.invalid'
    Invoke-Git config commit.gpgsign false
    Set-Content -LiteralPath '.gitignore' -Value @('/logs/', '/docs/pendientes.md')
    Set-Content -LiteralPath $ficha -Value @('# M09','## Criterios','1. Criterio sintético de materiales.')
    Set-Content -LiteralPath 'context.md' -Value 'HISTORIAL PRIVADO'
    Set-Content -LiteralPath 'backend/product.txt' -Value 'Base'
    Set-Content -LiteralPath 'backend/tests/check.txt' -Value 'Prueba'
    Set-Content -LiteralPath $runPath -Value '{}'
    Invoke-Git add -- .
    Invoke-Git commit --quiet -m 'Base'
    $base = Invoke-Git rev-parse HEAD
    Add-Content -LiteralPath 'backend/product.txt' -Value 'Candidato inicial'
    Invoke-Git add -- 'backend/product.txt'
    Invoke-Git commit --quiet -m 'Candidato inicial'
    $first = Invoke-Git rev-parse HEAD
    Set-Content -LiteralPath $reviewRelative -Value @(
        "## Revisión de $first..$base", '1. backend/anterior.txt · HISTORIAL PRIVADO', '   Reproducción · TRAZA LARGA',
        "## Revisión de $base..$first", '1. backend/product.txt · Hallazgo abierto', '   Reproducción · Prueba sintética'
    )
    $run = @{ fase = 5; estado = 'en curso'; commit = $first; revision = 'hallazgos'; pruebas = 'ok' }
    $journal = @{ head = $first; base = $base; scope = @('backend/product.txt','backend/tests/check.txt'); snapshot = @(Get-Snapshot) }
    Save-Run 'en curso' 'Candidato inicial' -Remember

    $foreign = 'docs/evidence/M09/prueba-ajena/resultado.json'
    Set-Content -LiteralPath $foreign -Value '{"estado":"fallo"}'
    Invoke-Module
    Assert-That ($calls.Count -eq 0 -and $run.parada_dura -ceq 'preflight_cierre' -and $run.motivo.Contains($foreign)) 'El archivo ajeno debe parar antes de invocar el modelo.'
    $blocked = $run.pendiente_id
    Assert-That (!(Test-CloseLocalResume $id $run)) 'El bloqueo sin cambios no debe reanudarse.'
    Invoke-Module
    Assert-That ($calls.Count -eq 0 -and $run.pendiente_id -ceq $blocked) 'Continuar duplicó el bloqueo o invocó el modelo.'
    Move-Item -LiteralPath $foreign -Destination (Join-Path $logs 'evidencia-conservada.json')

    $journal.ui = 'automatica'
    $missing = $null
    try { Assert-ClosePreflight @($ficha, $reviewRelative) $base -Review }
    catch { $missing = $_.Exception }
    Assert-That ($missing.Data['StopCode'] -ceq 'preflight_cierre' -and $missing.Message -match 'evidencia' -and !$calls.Count) 'No se rechazó la evidencia requerida antes de llamar.'
    $journal.ui = $null

    $resolveForModule = Test-CloseLocalResume $id $run
    Assert-That $resolveForModule 'Corregida la causa, debe poder reanudar.'
    Invoke-Module
    $saved = Get-Content -Raw -LiteralPath $journalPath | ConvertFrom-Json -AsHashtable
    $final = $run.commit
    Assert-That ($run.estado -ceq 'parado' -and !$run.parada_dura -and $final -cne $first) "Faltó la interrupción en segunda lente: $($run.motivo)"
    Assert-That ($saved.reviewRounds["completa-$base..$final"].lenses['datos-contratos'].veredicto -ceq 'OK') 'Falta guardar el OK parcial sobre el candidato exacto.'
    Assert-That ($saved.reviewRounds["incremental-$first..$($sim.firstDelta)"].lenses.correccion.hallazgos[0].archivo -ceq 'backend/product.txt') 'Se perdió el hallazgo estructurado al guardar.'

    $run = Get-Content -Raw -LiteralPath $runPath | ConvertFrom-Json -AsHashtable
    $resolveForModule = $false
    Invoke-Module
    Assert-That ($run.estado -ceq 'hecho' -and $run.revision -ceq 'OK') "El módulo no cerró: $($run.motivo)"
    $reviewCalls = @($calls | Where-Object kind -eq 'review')
    $fixCalls = @($calls | Where-Object kind -eq 'correction')
    Assert-That ($reviewCalls.Count -eq 4 -and $fixCalls.Count -eq 2 -and $calls.Count -eq 7) 'Se repitieron llamadas o faltan verificaciones.'
    Assert-That ($reviewCalls[0].prompt.Contains("$first..$($sim.firstDelta)") -and $reviewCalls[1].prompt.Contains("$($sim.firstDelta)..$final")) 'La revisión incremental no usa los intervalos corregidos.'
    Assert-That ($fixCalls[0].prompt.Contains('Hallazgo abierto') -and $fixCalls[1].prompt.Contains('Queda un hallazgo')) 'La corrección no recibió el hallazgo abierto de su candidato.'
    Assert-That ($reviewCalls[2].prompt.Contains("$base..$final") -and $reviewCalls[3].prompt.Contains("$base..$final") -and
        $reviewCalls[2].key.EndsWith('datos-contratos') -and $reviewCalls[3].key.EndsWith('seguridad-regresiones')) 'Faltan dos revisiones completas independientes del mismo candidato.'
    Assert-That ($reviewCalls[2].prompt -notmatch 'Queda un hallazgo|Hallazgo abierto' -and $reviewCalls[3].prompt -notmatch 'Queda un hallazgo|Hallazgo abierto') 'Los revisores finales recibieron dictámenes de otra lente.'

    Write-Host 'Cierre validado: bloqueo y repetición sin llamadas, dos correcciones acotadas, dos diffs incrementales y dos revisiones completas. La reanudación conservó la primera lente final.'
} finally {
    Pop-Location
    $checked = (Resolve-Path -LiteralPath $repo).Path
    if ($checked -ceq $repo -and (Split-Path $checked -Leaf) -cmatch '^DuoStudy-cierre-[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $checked -Recurse -Force
    }
}
