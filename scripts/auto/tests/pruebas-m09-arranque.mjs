import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, connect, freePort, launch, stop, until } from '../navegador.mjs';
import { createPreview } from '../../panel/preview.mjs';

const root = process.cwd();
const evidence = resolve(process.argv[2]);
assert.equal(process.platform, 'win32');
const chrome = chromium();
const scratch = mkdtempSync(join(tmpdir(), 'DuoStudy-M09-arranque-'));
const profile = join(scratch, 'chrome');
const python = join(root, 'backend/.venv/Scripts/python.exe');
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
  if (status.errorText) throw new Error('Falló la navegación de prueba.');
}

async function createExercise(origin, authorization) {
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
  await req(filePath, { nombre: 'arranque.txt', referencia: 'Referencia sintética', contenido_base64: Buffer.from(media).toString('base64') });
  return { detail, filePath };
}

async function assertMaterial(origin, { detail, filePath }) {
  await navigate(origin + '/#' + detail.slice(1));
  await pageHas('#material-name', 'arranque.txt');
  await pageHas('#download-material');
  assert.equal((await fetch(origin + filePath + '/archivo')).status, 401);
  const { result } = await tab.send('Runtime.evaluate', {
    expression: '(async path => { const headers = {Authorization: "Bearer " + sessionStorage.getItem("duostudy-material-session")}; const response = await fetch(path, {headers}); return [response.status, await response.text()]; })(' + JSON.stringify(filePath + '/archivo') + ')',
    awaitPromise: true, returnByValue: true,
  });
  assert.deepEqual(result.value, [200, media]);
}

async function capture(name) {
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(evidence, name), Buffer.from(data, 'base64'), { flag: 'wx' });
}

try {
  browser = launch(chrome, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--disable-background-networking', '--disable-extensions', '--user-data-dir=' + profile, 'about:blank']);
  const port = await until(() => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/u)[0], 'Chrome no arrancó');
  const debuggerRoot = 'http://127.0.0.1:' + port;
  const [target] = await (await fetch(debuggerRoot + '/json/list')).json();
  tab = await connect(target.webSocketDebuggerUrl);
  await tab.send('Page.enable');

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
  await assertMaterial(destination.origin, await createExercise(destination.origin, previewSession));
  await capture('vista-previa.png');
  results.pruebas.push({ nombre: 'Vista previa', formulario: 'adjunto visible', descarga: 200, sin_sesion: 401, bytes: Buffer.byteLength(media) });

  // Only the terminal flag is simulated. Both child processes use the normal app and the real Windows vault.
  process.env.LOCALAPPDATA = originalHome;
  const backPort = await freePort();
  const frontPort = await freePort();
  const origin = 'http://127.0.0.1:' + frontPort;
  const env = { ...process.env, DUOSTUDY_DB_PATH: join(scratch, 'interactiva.sqlite3'),
    DUOSTUDY_MATERIALS_PATH: join(scratch, 'materiales-interactivos'), PYTHONIOENCODING: 'utf-8' };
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
  await navigate(origin + '/#material-session=' + firstSession);
  await pageHas('main h1');
  const exercise = await createExercise(origin, 'Bearer ' + firstSession);
  await assertMaterial(origin, exercise);
  const firstPid = api.child.pid;
  await stop(api);
  const nextSession = await startInteractive();
  assert.ok(nextSession === firstSession, 'La sesión cambió durante el reinicio.');
  const secondPid = api.child.pid;
  assert.notEqual(firstPid, secondPid);
  await tab.send('Page.reload', { ignoreCache: true });
  await until(async () => (await fetch(origin + '/api/asignaturas')).ok, 'La API no volvió a responder', 15000);
  await assertMaterial(origin, exercise);
  await capture('misma-pestana-tras-reinicio.png');
  results.pruebas.push({ nombre: 'API interactiva y misma pestaña', procesos: [firstPid, secondPid],
    credencial_reintroducida: false, descarga: 200, sin_sesion: 401, bytes: Buffer.byteLength(media) });

  writeFileSync(join(evidence, 'resultado.json'), JSON.stringify(results, null, 2) + '\n', { flag: 'wx' });
  console.log('Vista previa y reinicio interactivo comprobados en Chrome, sin registrar credenciales.');
} finally {
  tab?.close();
  await Promise.all([api, frontend, browser].filter(Boolean).map(stop));
  // The preview service children close their stdin when this test process exits.
  process.exitCode ??= results.pruebas.length === 2 ? 0 : 1;
  setImmediate(() => process.exit(process.exitCode));
}
