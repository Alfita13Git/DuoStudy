[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^M[0-9]{2}$')][string]$Modulo,
    [Parameter(Mandatory)][ValidatePattern('^(?:[0-9a-f]{40}|[0-9a-f]{64})$')][string]$Base,
    [Parameter(Mandatory)][ValidatePattern('^(?:[0-9a-f]{40}|[0-9a-f]{64})$')][string]$Final,
    [Parameter(Mandatory)][ValidateSet('chatgpt', 'claude')][string]$Chat,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$promptPattern = '^\s*-\s*Prompt de revisión:\s*«(.+)»\s*$'
$agents = [IO.File]::ReadAllText((Join-Path $repo 'AGENTS.md'))
$promptLines = [regex]::Matches($agents, $promptPattern, [Text.RegularExpressions.RegexOptions]::Multiline)
if ($promptLines.Count -ne 1) { throw 'AGENTS.md debe tener un prompt de revisión.' }
$ficha = [IO.File]::ReadAllText((Join-Path $repo "docs/modules/$Modulo.md"))
$revisionScript = Join-Path $repo 'scripts/revision.ps1'
$null = & $revisionScript -Base $Base -Final $Final -OutputPath $OutputPath
$report = [IO.File]::ReadAllText($OutputPath)
$nl = [Environment]::NewLine
$clipboard = @(
    $promptLines[0].Groups[1].Value
    '## AGENTS.md'
    $agents.TrimEnd()
    ('## Ficha ' + $Modulo)
    $ficha.TrimEnd()
    '## Material de revisión'
    $report.TrimEnd()
) -join ($nl + $nl)
[IO.File]::WriteAllText($OutputPath, $clipboard + $nl, [Text.UTF8Encoding]::new($false))
Set-Clipboard -Value $clipboard
$url = if ($Chat -eq 'chatgpt') { 'https://chatgpt.com/' } else { 'https://claude.ai/' }
Start-Process -FilePath $url
