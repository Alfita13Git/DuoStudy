[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Position = 0)]
    [ValidateNotNullOrEmpty()]
    [string]$FirstReference,

    [Parameter(Position = 1)]
    [ValidateNotNullOrEmpty()]
    [string]$SecondReference,

    [ValidateNotNullOrEmpty()]
    [string]$Base,

    [ValidateNotNullOrEmpty()]
    [string]$Final,

    [ValidateNotNullOrEmpty()]
    [string]$OutputPath = 'revision.md'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$modulePattern = '^(?:refs/tags/)?M[0-9]{2}(?:-M[0-9]{2})?$'

if ($FirstReference) {
    if ($SecondReference) {
        if ($Base -or $Final) { throw 'Indica base y final una sola vez.' }
        $Base = $FirstReference
        $Final = $SecondReference
    } elseif ($Base -and $Final) {
        throw 'Indica base y final una sola vez.'
    } elseif ($Base -or (!$Final -and $FirstReference -cmatch $modulePattern)) {
        $Final = $FirstReference
    } else {
        $Base = $FirstReference
    }
}
if (!$Final) { $Final = 'HEAD' }

function Resolve-Commit([string]$Reference) {
    $revision = if ($Reference -cmatch $modulePattern -and $Reference -cnotmatch '^refs/tags/') {
        "refs/tags/$Reference"
    } else {
        $Reference
    }
    $commit = git -C $repo rev-parse --verify --end-of-options "${revision}^{commit}"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo resolver el commit '$Reference'."
    }
    return $commit
}

function Get-ModuleTag([string]$Commit) {
    $tags = git -C $repo tag --list --sort=refname --points-at $Commit
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron consultar las etiquetas del módulo.' }
    $moduleTags = $tags | Where-Object { $_ -cmatch $modulePattern }
    $group = $moduleTags | Where-Object { $_ -match '-' } | Select-Object -First 1
    if ($group) { return $group }
    return $moduleTags | Select-Object -Last 1
}

function Get-CommitLabel([string]$Reference, [string]$Commit) {
    if ($Reference -notmatch '^[0-9a-f]{7,64}$') {
        return $Reference -creplace '^refs/tags/', ''
    }
    $tag = Get-ModuleTag $Commit
    if ($tag) { return $tag }
    $subject = git -C $repo show --no-show-signature -s --format=%s $Commit
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo consultar el asunto del commit.' }
    return "$subject ($Commit)"
}

$finalCommit = Resolve-Commit $Final
if (!$Base) {
    $module = if ($Final -cmatch $modulePattern) {
        $Final -creplace '^refs/tags/', ''
    } else {
        Get-ModuleTag $finalCommit
    }
    if (!$module) {
        $nearest = git -C $repo describe --tags --abbrev=0 --first-parent --match 'M[0-9][0-9]*' $finalCommit 2>$null
        if ($LASTEXITCODE -eq 0) { $module = Get-ModuleTag (Resolve-Commit $nearest) }
    }
    if (!$module) { throw "Indica -Base o una etiqueta de módulo como final para '$Final'." }
    $number = [int]$module.Substring(1, 2)
    $Base = if ($number -eq 1) { 'refs/tags/M01^' } else { 'M{0:D2}' -f ($number - 1) }
}
$baseCommit = Resolve-Commit $Base
$baseLabel = Get-CommitLabel $Base $baseCommit
$finalLabel = Get-CommitLabel $Final $finalCommit
$context = [IO.File]::ReadAllText((Join-Path $repo 'context.md'))
$utf8 = [Text.UTF8Encoding]::new($false)
$previousEncoding = [Console]::OutputEncoding

try {
    [Console]::OutputEncoding = $utf8
    $diff = git -C $repo diff --no-color --no-ext-diff --no-textconv $baseCommit $finalCommit --
    if ($LASTEXITCODE -ne 0) {
        throw 'No se pudo obtener el diff entre los commits.'
    }
} finally {
    [Console]::OutputEncoding = $previousEncoding
}

$diffText = $diff -join "`n"
$fence = '```'
while ($diffText.Contains($fence)) {
    $fence += '`'
}

$report = @"
$context

## Diff entre commits

$baseLabel .. $finalLabel

${fence}diff
$diffText
$fence
"@
$reportPath = $OutputPath
if (-not [IO.Path]::IsPathRooted($reportPath)) {
    $reportPath = Join-Path $repo $reportPath
}
[IO.File]::WriteAllText($reportPath, $report + "`n", $utf8)
Write-Output $reportPath
