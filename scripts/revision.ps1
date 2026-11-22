[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateNotNullOrEmpty()]
    [string]$Base,

    [Parameter(Position = 1)]
    [ValidateNotNullOrEmpty()]
    [string]$Final = 'HEAD',

    [ValidateNotNullOrEmpty()]
    [string]$OutputPath = 'revision.md'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot

function Resolve-Commit([string]$Reference) {
    $commit = git -C $repo rev-parse --verify --end-of-options "${Reference}^{commit}"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo resolver el commit '$Reference'."
    }
    return $commit
}

$baseCommit = Resolve-Commit $Base
$finalCommit = Resolve-Commit $Final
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

$baseCommit .. $finalCommit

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
