import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, connect, freePort, launch, stop, until } from '../navegador.mjs';
import { createPreview } from '../../panel/preview.mjs';
import { buildExecutionPlan } from '../../panel/models.mjs';

if (process.argv[2] === '--regresiones') {
  const older = { id: 'gpt-6.1-sol', efforts: ['low', 'high'], defaultEffort: 'high' };
  const latest = { id: 'gpt-6.2-sol', efforts: ['medium'], defaultEffort: 'medium' };
  const phaseProfiles = Object.fromEntries([1, 2, 3, 4, 5].map(phase =>
    [phase, { model: 'auto', reasoningEffort: 'auto' }]));
  phaseProfiles[5] = { model: older.id, reasoningEffort: 'low' };
  const preferences = { model: older.id, phaseProfiles };
  const catalog = { executable: 'codex', models: [latest, older] };
  const plan = buildExecutionPlan(preferences, catalog);
  assert.deepEqual(plan.profiles[5], phaseProfiles[5]);
  assert.deepEqual(plan.profiles[1], { model: latest.id, reasoningEffort: 'medium' });
  phaseProfiles[5].reasoningEffort = 'ultra';
  assert.throws(() => buildExecutionPlan(preferences, catalog), /no admite el esfuerzo ultra/);
  for (const models of [[], [latest]]) {
    const fallback = buildExecutionPlan(preferences, { ...catalog, models });
    assert.deepEqual(fallback.profiles[5], phaseProfiles[5]);
    if (!models.length) assert.ok(fallback.warning);
  }

  const script = String.raw`
$ErrorActionPreference = 'Stop'
. ./scripts/auto/autonomia.ps1
$ast = [Management.Automation.Language.Parser]::ParseFile(
    (Join-Path (Get-Location) 'scripts/auto/tanda.ps1'), [ref]$null, [ref]$null)
$names = @('Assert-Resume', 'Test-AutoReviewResume', 'Invoke-Module', 'Invoke-Codex', 'Invoke-CodexOnce', 'Invoke-CodexAttempt', 'Assert-Process')
$functions = $ast.FindAll({ param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in $names
}, $true)
. ([scriptblock]::Create(($functions.Extent.Text -join [Environment]::NewLine)))

$id = 'M09'
$ficha = 'docs/modules/M09.md'
$logs = 'scripts/auto/logs'
$journalPath = 'prueba-en-memoria'
$reviewer = $uiMode = 'manual'
$autonomous = $acceptForModule = $false
$resolveForModule = $true
$HastaFase = 5
$uiWaitReason = 'Prueba en navegador'
$run = @{ estado = 'parado'; fase = 5; parada_dura = 'hallazgos_persistentes'; pendiente_id = 'anterior'; commit = 'anterior' }
$batch = @{}
$fixture = @{ head = 'anterior'; ui = 'aceptada'; uiPhase = 5; correction = 'con hallazgos'; scope = @('frontend/src/ExerciseDetailPage.tsx') }
$observed = @{ shown = 0; completed = @(); reviewed = $null }
function Test-Path { $true }
function Get-Content { $fixture | ConvertTo-Json }
function Get-OtherManagedRunPaths { }
function Restore-TandaModule { }
function git { $global:LASTEXITCODE = 0 }
function Invoke-Git {
    switch ($args[0]) {
        'rev-parse' { 'nuevo' }
        'rev-list' { if ($args[1] -eq '--reverse') { 'nuevo' } }
        'show' { 'M09: segunda corrección' }
        default { throw "Git inesperado: $args" }
    }
}
function Get-CommitPaths { 'frontend/src/ExerciseDetailPage.tsx' }
function Write-Host { }
function Assert-PanelRunning { }
function Assert-PlanAuthorization { }
function Invoke-DecisionBoundary { }
function Assert-Decisions { }
function Show-UIAcceptance { $observed.shown++ }
function Test-PanelReviewChange { $false }
function Invoke-Review([switch]$Again) {
    if (!$Again -or $journal.ui -ne 'aceptada') { throw 'Revisión sin aceptar el candidato.' }
    $observed.reviewed = $run.commit
    throw 'Revisión manual pendiente.'
}
function Complete-Pending($PendingId) { $observed.completed += $PendingId }
function Add-Pending($Code) { $Code }
function Save-Run($State, $Reason, [switch]$Remember) {
    $run.estado = $State
    foreach ($key in $journal.Keys) { $fixture[$key] = $journal[$key] }
}
function Get-Snapshot([switch]$FrontendOnly) { }
function Get-BrowserProductSnapshot { }

Invoke-Module
if ($run.parada_dura -ne 'aceptacion_humana' -or $observed.shown -ne 1 -or
    $fixture.ui -ne 'pendiente' -or $fixture.head -ne 'nuevo' -or $run.commit -ne 'nuevo' -or $observed.reviewed -or
    ($observed.completed -join ',') -ne 'anterior') { throw 'No se guardó la aceptación pendiente del nuevo candidato.' }
$resolveForModule = $false
$acceptForModule = $true
Invoke-Module
if ($run.parada_dura -ne 'ejecucion' -or $fixture.ui -ne 'aceptada' -or $observed.reviewed -ne 'nuevo' -or
    ($observed.completed -join ',') -ne 'anterior,aceptacion_humana') { throw 'Aceptar no pasó a la revisión del candidato correcto.' }

$autonomous = $true
$journal = @{}
$run = @{ commit = 'candidato' }
$batch = @{ events = [Collections.Generic.List[string]]::new() }
$transport = @{ calls = 0; corrections = 1; checkpoints = @() }
function Assert-ClosePreflight { }
function Get-CloseFindingRecords { }
function Register-CloseCorrectionAttempt {
    if ($transport.corrections -ge 2) { throw 'Se agotó el límite de correcciones.' }
    $transport.corrections++
}
function Assert-AutoContext { }
function Wait-AutoRetry {
    if ($journal.retry.key -cne 'codex-f5-correccion' -or $journal.retry.intento -ne 1 -or
        $run.reintento.intento -ne 1) { throw 'Punto de reintento incorrecto.' }
}
function Save-Run($State, $Reason, [switch]$Remember) {
    if (!$Remember) { throw 'Falta persistir el punto de control.' }
    if ($journal.retry) { $transport.checkpoints += $journal.retry.key }
    if ($Reason -eq 'Transporte recuperado.') { $transport.checkpoints += $Reason }
}
function Invoke-WithQuotaRecovery($Step, [scriptblock]$Operation) { & $Operation }
function Write-PanelProgress { }
$testOutput = New-Item -ItemType Directory -Path (Join-Path $logs ('prueba-transporte-' + [guid]::NewGuid()))
try {
    $logs = $testOutput.FullName
    $runPath = 'scripts/auto/tanda.ps1'
    function Invoke-Git { if ($args[0] -eq 'rev-parse') { 'candidato' } }
    function Test-Path($LiteralPath, $PathType = 'Any') {
        Microsoft.PowerShell.Management\Test-Path -LiteralPath $LiteralPath -PathType $PathType
    }
    function Get-AcceptanceSection { }
    function Get-ControlSnapshot { }
    function Get-CodexArgs {
        if ($args[2] -cne 'Corrección técnica') { throw 'Se alteró el prompt de corrección.' }
        $args[1]
    }
    function Invoke-Logged($Executable, $OutputPath, $Trace) {
        $transport.calls++
        if ($transport.calls -eq 1) { return @{ Code = 1; Text = 'ECONNRESET' } }
        [IO.File]::WriteAllText($OutputPath, 'Corregido')
        @{ Code = 0 }
    }
    function Save-CloseUsage { }
    function Assert-Scope { }
    function Test-CodexUsageLimit { $false }
    $phaseProfiles = @{ '5' = @{ model = 'sol' } }
    $result = Invoke-Codex 5 'Corrección técnica' @('scripts/auto/tanda.ps1') '-correccion'
    if ($result -cne 'Corregido' -or $transport.calls -ne 2 -or $transport.corrections -ne 2 -or
        $journal.retry -or $run.reintento -or
        ($transport.checkpoints -join '|') -cne 'codex-f5-correccion|Transporte recuperado.') {
        throw 'correccion-omite-reintento-de-transporte: no se recuperó la misma corrección.'
    }

    . ./scripts/auto/cuota-tanda.ps1
    $quota = @{}
    $transport.calls = $transport.corrections = 0
    function Wait-ForQuota {
        if ($transport.calls -in @(1, 2)) {
            # Reload the persisted checkpoint at each recovery without a transport retry.
            if (!$quota.requireFull -or $journal.retry -or !$transport.saved) {
                throw 'No se guardó una espera de cuota independiente del transporte.'
            }
            $journal.Clear()
            $restored = $transport.saved | ConvertFrom-Json -AsHashtable
            foreach ($key in $restored.Keys) { $journal[$key] = $restored[$key] }
        }
    }
    function Save-Run($State, $Reason, [switch]$Remember) {
        if ($Remember) { $transport.saved = $journal | ConvertTo-Json -Depth 10 }
    }
    function Invoke-Logged($Executable, $OutputPath, $Trace) {
        $transport.calls++
        if ($transport.calls -le 2) { return @{ Code = 1; Text = 'ERROR: usage_limit_reached' } }
        [IO.File]::WriteAllText($OutputPath, 'Corregido')
        @{ Code = 0 }
    }
    $result = Invoke-Codex 5 'Corrección técnica' @('scripts/auto/tanda.ps1') '-correccion'
    if ($result -cne 'Corregido' -or $transport.calls -ne 3 -or $transport.corrections -ne 1 -or
        $journal.retry -or $journal.correctionQuotaBase) {
        throw 'reintento-cuota-consume-intento-correccion: la espera alteró el contador técnico.'
    }
    $null = Invoke-Codex 5 'Corrección técnica' @('scripts/auto/tanda.ps1') '-correccion'
    if ($transport.corrections -ne 2) { throw 'La corrección siguiente debe consumir su propio intento.' }
} finally {
    Remove-Item -LiteralPath (Join-Path $logs 'M09-f5-correccion.md') -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $testOutput.FullName
}
`;
  execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { stdio: ['ignore', 'inherit', 'inherit'] });
  console.log('Regresiones de M09 superadas.');
  process.exit(0);
}

const root = process.cwd();
const evidence = resolve(process.argv[2]);
const windows = process.platform === 'win32';
const edgeAddressBar = process.argv.includes('--barra-edge');
if (edgeAddressBar) assert.ok(windows, 'La prueba de la barra de Edge se ejecuta en Windows.');
const chrome = chromium();
const scratch = mkdtempSync(join(tmpdir(), 'DuoStudy-M09-arranque-'));
const profile = join(scratch, 'chrome');
const edgeInput = join(scratch, 'direccion-edge-de-prueba.txt');
const python = join(root, windows ? 'backend/.venv/Scripts/python.exe' : 'backend/.venv/bin/python');
const vite = join(root, 'frontend/node_modules/vite/bin/vite.js');
const backend = join(root, 'backend');
const media = 'Adjunto sintético de arranque M09';
const originalHome = process.env.LOCALAPPDATA;
delete process.env.DUOSTUDY_MATERIAL_SESSION;
const results = { plataforma: process.platform, pruebas: [] };
let tab;
let browser;
let api;
let frontend;

async function pageHas(selector, text) {
  const expression = JSON.stringify([selector, text]);
  await until(async () => {
    const { result } = await tab.send('Runtime.evaluate', {
      expression: '(([selector,text]) => { const item = document.querySelector(selector); return Boolean(item && (!text || item.textContent.trim() === text)); })(' + expression + ')',
      returnByValue: true,
    });
    return result.value === true;
  }, 'El navegador no mostró ' + selector, 15000);
}

async function navigate(url) {
  const status = await tab.send('Page.navigate', { url });
  if (status.errorText) throw new Error('Falló la navegación de prueba: ' + status.errorText);
}

async function createExercise(origin, authorization, withMaterial = true) {
  const req = async (path, body) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const subject = await req('/api/asignaturas', { nombre: 'Álgebra de arranque' });
  const subjectPath = '/asignaturas/' + subject.id + '/temas';
  const topic = await req('/api' + subjectPath, { nombre: 'Matrices' });
  const topicPath = subjectPath + '/' + topic.id + '/ejercicios';
  const exercise = await req('/api' + topicPath, { titulo: 'Ejercicio de arranque', enunciado: 'Enunciado sintético.' });
  const detail = topicPath + '/' + exercise.id;
  const filePath = '/api' + detail + '/material';
  if (withMaterial) {
    await req(filePath, { nombre: 'arranque.txt', referencia: 'Referencia sintética', contenido_base64: Buffer.from(media).toString('base64') });
  }
  return { detail, filePath, topic: subjectPath + "/" + topic.id };
}

async function assertMaterial(origin, filePath) {
  await pageHas('#material-name', 'arranque.txt');
  await pageHas('#download-material');
  assert.equal((await fetch(origin + filePath + '/archivo')).status, 401);
  const { result } = await tab.send('Runtime.evaluate', {
    expression: '(async path => { const headers = {Authorization: "Bearer " + sessionStorage.getItem("duostudy-material-session")}; const response = await fetch(path, {headers}); return [response.status, Array.from(new Uint8Array(await response.arrayBuffer()))]; })(' + JSON.stringify(filePath + '/archivo') + ')',
    awaitPromise: true, returnByValue: true,
  });
  assert.deepEqual(result.value, [200, [...Buffer.from(media)]]);
}

async function capture(name) {
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(evidence, name), Buffer.from(data, 'base64'), { flag: 'wx' });
}

try {
  browser = launch(chrome, [...(edgeAddressBar ? [] : ['--headless=new']), '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--disable-background-networking', '--disable-extensions', '--window-size=1280,900', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: !edgeAddressBar });
  const port = await until(() => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/u)[0], 'Chrome no arrancó');
  const debuggerRoot = 'http://127.0.0.1:' + port;
  const target = edgeAddressBar
    ? await (await fetch(debuggerRoot + '/json/new?about:blank', { method: 'PUT' })).json()
    : (await (await fetch(debuggerRoot + '/json/list')).json())[0];
  tab = await connect(target.webSocketDebuggerUrl);
  await tab.send('Page.enable');
  results.navegador = (await tab.send('Browser.getVersion')).product;

  if (windows && !edgeAddressBar) {
    // Same preview backend, Vite and browser hand-off. The adapter keeps Chrome in the isolated test profile.
    process.env.LOCALAPPDATA = join(scratch, 'preview');
    let destination;
    const preview = createPreview(root, join(scratch, 'logs'), 'arranque-test', async (url) => {
      destination = new URL(url);
      await navigate(url);
    });
    assert.equal(await preview(), undefined);
    await pageHas('main h1');
    const previewSession = 'Bearer ' + destination.hash.split('=')[1];
    const exercise = await createExercise(destination.origin, previewSession);
    await navigate(destination.origin + '/#' + exercise.detail.slice(1));
    await assertMaterial(destination.origin, exercise.filePath);
    await capture('vista-previa.png');
    results.pruebas.push({ nombre: 'Vista previa', formulario: 'adjunto visible', descarga: 200, sin_sesion: 401, bytes: Buffer.byteLength(media) });
    process.env.LOCALAPPDATA = originalHome;
  }

  // Each API process uses its native credential store. Only the interactive terminal flag is simulated.
  const backPort = await freePort();
  const frontPort = await freePort();
  const origin = 'http://127.0.0.1:' + frontPort;
  const env = { ...process.env, DUOSTUDY_DB_PATH: join(scratch, 'interactiva.sqlite3'),
    DUOSTUDY_MATERIALS_PATH: join(scratch, 'materiales-interactivos'), PYTHONIOENCODING: 'utf-8' };
  if (!windows) {
    env.HOME = join(scratch, 'home');
    mkdirSync(env.HOME, { mode: 0o700 });
  }
  const migration = launch(python, ['-m', 'app.migrate'], { cwd: backend, env });
  const done = await new Promise(done => migration.child.once('close', done));
  assert.equal(done, 0);
  const entrypoint = 'import sys, uvicorn; sys.stdout.isatty=lambda: True; uvicorn.run("app.main:app", host="127.0.0.1", port=int(sys.argv[1]), access_log=False)';
  async function startInteractive() {
    api = launch(python, ['-c', entrypoint, String(backPort)], { cwd: backend, env });
    return until(() => api.log().match(/#material-session=([a-f0-9]{64})/u)?.[1], 'No se obtuvo una sesión interactiva privada.', 15000);
  }

  const firstSession = await startInteractive();
  frontend = launch(process.execPath, [vite, '--host', '127.0.0.1', '--port', String(frontPort), '--strictPort'], {
    cwd: join(root, 'frontend'), env: { ...env, DUOSTUDY_API_TARGET: 'http://127.0.0.1:' + backPort },
  });
  await until(async () => (await fetch(origin + '/api/asignaturas')).ok, 'El frontend interactivo no arrancó', 15000);
  const exercise = await createExercise(origin, 'Bearer ' + firstSession);
  const exerciseHash = '#' + exercise.detail.slice(1);
  const topicHash = '#' + exercise.topic.slice(1);
  if (edgeAddressBar) await tab.send('Page.bringToFront');
  await navigate(origin + '/' + topicHash);
  await pageHas('main h1', 'Matrices');
  await pageHas('a[aria-label="Abrir ejercicio Ejercicio de arranque"]');
  await tab.send('Runtime.evaluate', {
    expression: 'document.querySelector(\'a[aria-label="Abrir ejercicio Ejercicio de arranque"]\').click()',
  });
  await pageHas('main h1', 'Ejercicio de arranque');
  await pageHas('#exercise-material p[role="alert"]',
    'Abre DuoStudy con una sesión local autorizada para acceder al material.');
  const beforeRenewal = await tab.send('Page.getNavigationHistory');
  await tab.send('Runtime.evaluate', {
    expression: 'location.hash = ' + JSON.stringify('#material-session=' + firstSession) + '; void 0',
  });
  await assertMaterial(origin, exercise.filePath);
  await pageHas('main h1', 'Ejercicio de arranque');
  const { result: stayedInExercise } = await tab.send('Runtime.evaluate', {
    expression: 'location.hash === ' + JSON.stringify(exerciseHash), returnByValue: true,
  });
  assert.equal(stayedInExercise.value, true, 'Aplicar el fragmento debe conservar la ruta del ejercicio.');
  const downloads = join(scratch, 'descargas');
  mkdirSync(downloads);
  await tab.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await tab.send('Runtime.evaluate', { expression: 'document.querySelector("#download-material").click()' });
  await until(() => readFileSync(join(downloads, 'arranque.txt')).equals(Buffer.from(media)),
    'La descarga desde el ejercicio no devolvió los bytes esperados.');
  await capture('sesion-renovada-en-ejercicio.png');

  const afterRenewal = await tab.send('Page.getNavigationHistory');
  await tab.send('Runtime.evaluate', { expression: 'history.back()' });
  await until(async () => (await tab.send('Page.getNavigationHistory')).currentIndex === afterRenewal.currentIndex - 1,
    'Chrome no completó la navegación Atrás.');
  const { result: backToTopic } = await tab.send('Runtime.evaluate', {
    expression: 'location.hash === ' + JSON.stringify(topicHash), returnByValue: true,
  });
  assert.equal(backToTopic.value, true, 'Una sola navegación Atrás debe volver al tema.');
  assert.equal(afterRenewal.currentIndex, beforeRenewal.currentIndex, 'Renovar la sesión no debe desplazar la entrada actual.');
  assert.equal(afterRenewal.entries.length, beforeRenewal.entries.length, 'Renovar la sesión no debe añadir entradas.');
  await pageHas('main h1', 'Matrices');
  await capture('tema-tras-un-atras.png');
  await navigate(origin + '/' + exerciseHash);
  const firstPid = api.child.pid;
  await stop(api);
  const nextSession = await startInteractive();
  assert.ok(nextSession === firstSession, 'La sesión cambió durante el reinicio.');
  const secondPid = api.child.pid;
  assert.notEqual(firstPid, secondPid);
  await tab.send('Page.reload', { ignoreCache: true });
  await until(async () => (await fetch(origin + '/api/asignaturas')).ok, 'La API no volvió a responder', 15000);
  await assertMaterial(origin, exercise.filePath);
  await capture('misma-pestana-tras-reinicio.png');
  results.pruebas.push({ nombre: 'API interactiva y misma pestaña', procesos: [firstPid, secondPid],
    fragmento_retirado: true, sesion_renovada_en_ejercicio: true, una_pulsacion_atras_vuelve_al_tema: true,
    entrada_de_historial_anadida: false, descarga_desde_el_boton: true, credencial_reintroducida: false, descarga: 200, sin_sesion: 401, bytes: Buffer.byteLength(media) });

  // Restart the API with a different token without reloading the open exercise.
  const rotatedSession = randomBytes(32).toString('hex');
  await stop(api);
  api = launch(python, ['-c', entrypoint, String(backPort)], {
    cwd: backend, env: { ...env, DUOSTUDY_MATERIAL_SESSION: rotatedSession },
  });
  await until(async () => (await fetch(origin + '/api/asignaturas')).ok, 'La API con sesión nueva no arrancó', 15000);
  const oldDownload = await fetch(origin + exercise.filePath + '/archivo', {
    headers: { Authorization: 'Bearer ' + firstSession },
  });
  assert.equal(oldDownload.status, 401);
  await tab.send('Runtime.evaluate', { expression: 'document.querySelector("#download-material").click()' });
  await pageHas('#material-error', 'Abre DuoStudy con una sesión local autorizada para acceder al material.');
  await capture('aviso-sesion-caducada.png');

  const historyBeforeRotation = await tab.send('Page.getNavigationHistory');
  if (edgeAddressBar) {
    writeFileSync(edgeInput, origin + '/#material-session=' + rotatedSession, { flag: 'wx' });
    console.log('EDGE_BARRA: ' + edgeInput);
    await until(async () => {
      const { result } = await tab.send('Runtime.evaluate', {
        expression: 'sessionStorage.getItem("duostudy-material-session") === ' + JSON.stringify(rotatedSession),
        returnByValue: true,
      });
      return result.value === true;
    }, 'No se introdujo la sesión nueva en la barra de Edge.', 300000);
  } else {
    await tab.send('Runtime.evaluate', {
      expression: 'location.hash = ' + JSON.stringify('#material-session=' + rotatedSession) + '; void 0',
    });
  }
  await assertMaterial(origin, exercise.filePath);
  await pageHas('main h1', 'Ejercicio de arranque');
  const { result: cleanAlert } = await tab.send('Runtime.evaluate', {
    expression: 'document.querySelector("#material-error").textContent.trim() === ""', returnByValue: true,
  });
  assert.equal(cleanAlert.value, true, 'El aviso 401 debe desaparecer al recuperar el adjunto con la sesión nueva.');
  await capture('sesion-recuperada-sin-aviso.png');

  const rotatedDownloads = join(scratch, 'descargas-renovadas');
  mkdirSync(rotatedDownloads);
  await tab.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: rotatedDownloads });
  if (edgeAddressBar) {
    console.log('EDGE_DESCARGAR');
  } else {
    await tab.send('Runtime.evaluate', { expression: 'document.querySelector("#download-material").click()' });
  }
  await until(() => readFileSync(join(rotatedDownloads, 'arranque.txt')).equals(Buffer.from(media)),
    'La descarga con la sesión renovada no devolvió los bytes esperados.', edgeAddressBar ? 300000 : 15000);
  const historyAfterRotation = await tab.send('Page.getNavigationHistory');
  assert.equal(historyAfterRotation.currentIndex, historyBeforeRotation.currentIndex);
  assert.equal(historyAfterRotation.entries.length, historyBeforeRotation.entries.length);
  if (edgeAddressBar) {
    console.log('EDGE_ATRAS');
  } else {
    await tab.send('Runtime.evaluate', { expression: 'history.back()' });
  }
  await until(async () => (await tab.send('Page.getNavigationHistory')).currentIndex === historyAfterRotation.currentIndex - 1,
    'La navegación Atrás no retrocedió una sola entrada tras renovar.', edgeAddressBar ? 300000 : 15000);
  await pageHas('main h1', 'Matrices');
  await capture('tema-tras-renovar-y-volver.png');
  results.pruebas.push({ nombre: 'Renovación tras un 401 real de descarga',
    entrada_del_fragmento: edgeAddressBar ? 'barra de direcciones de Edge' : 'fragmento en la pestaña',
    sin_sesion_vigente: 401, aviso_antes: true, aviso_despues: false, mismo_ejercicio: true,
    una_pulsacion_atras_vuelve_al_tema: true, descarga_desde_el_boton: true, descarga: 200, bytes: Buffer.byteLength(media) });

  const emptyExercise = await createExercise(origin, 'Bearer ' + rotatedSession, false);
  await navigate(origin + '/#' + emptyExercise.detail.slice(1));
  await pageHas('#material-file');
  const draftFile = join(scratch, 'adjunto-pendiente.txt');
  const draftReference = 'Referencia sin enviar antes de renovar';
  writeFileSync(draftFile, media);
  const { root: documentRoot } = await tab.send('DOM.getDocument');
  const { nodeId: fileInput } = await tab.send('DOM.querySelector', {
    nodeId: documentRoot.nodeId, selector: '#material-file',
  });
  assert.ok(fileInput);
  await tab.send('DOM.setFileInputFiles', { nodeId: fileInput, files: [draftFile] });
  await tab.send('Runtime.evaluate', {
    expression: 'document.querySelector("#material-reference").value = ' + JSON.stringify(draftReference),
  });

  // Hold the real, successful GET until the loading state has rendered.
  const finalSession = randomBytes(32).toString('hex');
  await stop(api);
  api = launch(python, ['-c', entrypoint, String(backPort)], {
    cwd: backend, env: { ...env, DUOSTUDY_MATERIAL_SESSION: finalSession },
  });
  await until(async () => (await fetch(origin + '/api/asignaturas')).ok, 'La API con la segunda sesión nueva no arrancó', 15000);
  await tab.send('Runtime.evaluate', {
    expression: '((path, fragment) => {' +
      ' const originalFetch = window.fetch;' +
      ' window.fetch = async (input, init) => {' +
      '   const response = await originalFetch(input, init);' +
      '   if (input === path && init?.method === "GET") {' +
      '     window.fetch = originalFetch;' +
      '     window.m09RefreshStatus = response.status;' +
      '     await new Promise(resolve => { window.releaseM09Refresh = resolve; });' +
      '   }' +
      '   return response;' +
      ' };' +
      ' location.hash = fragment;' +
      '})(' + JSON.stringify(emptyExercise.filePath) + ', ' + JSON.stringify('#material-session=' + finalSession) + ')',
  });
  await until(async () => {
    const { result } = await tab.send('Runtime.evaluate', {
      expression: 'window.m09RefreshStatus === 200 && typeof window.releaseM09Refresh === "function"',
      returnByValue: true,
    });
    return result.value === true;
  }, 'La consulta de metadatos renovada no quedó en espera.');
  await pageHas('#exercise-material [role="status"]', 'Cargando el material…');
  await tab.send('Runtime.evaluate', { expression: 'window.releaseM09Refresh()' });
  await pageHas('#attach-material:enabled', 'Adjuntar archivo');
  const { result: draft } = await tab.send('Runtime.evaluate', {
    expression: '[document.querySelector("#material-file").files[0]?.name ?? null, document.querySelector("#material-reference").value]',
    returnByValue: true,
  });
  assert.deepEqual(draft.value, ['adjunto-pendiente.txt', draftReference], 'La renovación debe conservar los dos campos del formulario.');
  await capture('formulario-conservado-tras-renovar.png');
  await tab.send('Runtime.evaluate', { expression: 'document.querySelector("#attach-material").click()' });
  await pageHas('#material-name', 'adjunto-pendiente.txt');
  await pageHas('#material-saved-reference', draftReference);
  const sentCopy = await fetch(origin + emptyExercise.filePath + '/archivo', {
    headers: { Authorization: 'Bearer ' + finalSession },
  });
  assert.equal(sentCopy.status, 200);
  assert.deepEqual(Buffer.from(await sentCopy.arrayBuffer()), Buffer.from(media));
  await capture('adjunto-enviado-tras-renovar.png');
  results.pruebas.push({ nombre: 'Renovación con formulario de adjunto sin enviar',
    consulta_get_real_retenida: 200, archivo_conservado: true, referencia_conservada: true,
    envio_sin_rellenar_de_nuevo: true, descarga: 200, bytes: Buffer.byteLength(media) });

  writeFileSync(join(evidence, 'resultado.json'), JSON.stringify(results, null, 2) + '\n', { flag: 'wx' });
  console.log('Reinicio interactivo comprobado en Chrome, sin registrar credenciales.');
} finally {
  rmSync(edgeInput, { force: true });
  tab?.close();
  await Promise.all([api, frontend, browser].filter(Boolean).map(stop));
  // The preview service children close their stdin when this test process exits.
  process.exitCode ??= results.pruebas.length === (windows && !edgeAddressBar ? 4 : 3) ? 0 : 1;
  setImmediate(() => process.exit(process.exitCode));
}
