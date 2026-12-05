import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:https';
import { connect as connectTcp } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium, connect, freePort, launch, stop, until } from '../navegador.mjs';

const root = resolve(import.meta.dirname, '../../..');
const backend = join(root, 'backend');
const python = join(backend, '.venv', 'Scripts', 'python.exe');
const target = '127.0.0.1';
const fixture = process.env.DUOSTUDY_TLS_TEST_DIR;
assert.ok(fixture, 'Configura DUOSTUDY_TLS_TEST_DIR con el material TLS sintético.');
const certificate = join(fixture, 'server.pem');
const key = join(fixture, 'server-key.pem');
const ca = readFileSync(join(fixture, 'ca.pem'));
const mismatch = {
  cert: readFileSync(join(fixture, 'other.pem')),
  key: readFileSync(join(fixture, 'other-key.pem')),
};
const tempRoot = resolve(tmpdir());
const scratchPrefix = join(tempRoot, 'DuoStudy-HTTPS-prueba-');
const scratch = mkdtempSync(scratchPrefix);
const session = randomBytes(32).toString('hex');
const original = Buffer.from('Adjunto sintetico para DuoStudy.');
const env = {
  ...process.env,
  DUOSTUDY_DB_PATH: join(scratch, 'catalogo.sqlite3'),
  DUOSTUDY_MATERIALS_PATH: join(scratch, 'materiales'),
  DUOSTUDY_TLS_CERT: certificate,
  DUOSTUDY_TLS_KEY: key,
  DUOSTUDY_MATERIAL_SESSION: session,
};
const artifact = process.argv[2];
assert.ok(artifact, 'Indica la ruta de resultado.');
const browserEnabled = process.argv.includes('--navegador');
const result = { transporte: 'https', navegador: null };

function send(url, { method = 'GET', body, authorized = false } = {}) {
  return new Promise((resolveRequest, reject) => {
    const headers = {};
    if (authorized) headers.Authorization = 'Bearer ' + session;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const outgoing = request(url, { ca, method, headers, signal: AbortSignal.timeout(2500) }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolveRequest({ status: response.statusCode, data: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    outgoing.on('error', reject);
    outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

let api;
let browser;
let tab;
let invalid;
try {
  assert.equal(process.platform, 'win32');
  execFileSync(python, ['-m', 'app.migrate'], { cwd: backend, env, windowsHide: true });
  const port = await freePort();
  const origin = 'https://' + target + ':' + port;
  const args = ['-m', 'app.serve_local', '--port', String(port), '--stop-on-eof'];
  api = launch(python, args, { cwd: backend, env });
  await until(async () => (await send(origin + '/api/asignaturas')).status === 200, 'La API HTTPS no arrancó');
  assert.match((await send(origin + '/')).data.toString(), /DuoStudy/u);

  async function create(path, body) {
    const response = await send(origin + path, { method: 'POST', body });
    assert.equal(response.status, 201);
    return JSON.parse(response.data).id;
  }
  const subject = await create('/api/asignaturas', { nombre: 'Álgebra sintética' });
  const topicPath = '/asignaturas/' + subject + '/temas';
  const topic = await create('/api' + topicPath, { nombre: 'Matrices' });
  const exercises = topicPath + '/' + topic + '/ejercicios';
  const exercise = await create('/api' + exercises, { titulo: 'Ejercicio de transporte', enunciado: 'Enunciado sintético.' });
  const detail = exercises + '/' + exercise;
  const path = '/api' + detail + '/material';
  const saved = await send(origin + path, {
    method: 'POST', authorized: true,
    body: { nombre: 'adjunto-sintetico.txt', referencia: 'Referencia de transporte', contenido_base64: original.toString('base64') },
  });
  assert.equal(saved.status, 201);
  assert.equal((await send(origin + path + '/archivo')).status, 401);
  const downloaded = await send(origin + path + '/archivo', { authorized: true });
  assert.equal(downloaded.status, 200);
  assert.deepEqual(downloaded.data, original);
  result.descarga_legitima = { estado: 200, bytes: downloaded.data.length, sin_sesion: 401 };

  if (process.argv.includes('--reinicio')) {
    // Keep a connection open before TLS, as during a browser preconnection.
    const pending = connectTcp({ host: target, port });
    let timer;
    try {
      await once(pending, 'connect');
      pending.on('error', () => {});
      const started = Date.now();
      api.child.stdin.end(String.fromCharCode(10));
      const exit = await Promise.race([
        api.done,
        new Promise(resolveExit => { timer = setTimeout(() => resolveExit('timeout'), 4000); }),
      ]);
      result.reinicio = { salida_parada: exit, ms_parada: Date.now() - started };
      assert.equal(exit, 0, 'La API debe cerrar antes de 4 s con una conexión TCP pendiente de TLS.');
    } finally {
      clearTimeout(timer);
      pending.destroy();
    }
    api = launch(python, args, { cwd: backend, env });
    await until(async () => (await send(origin + '/api/asignaturas')).status === 200, 'La API HTTPS no volvió a arrancar');
    const metadata = await send(origin + path, { authorized: true });
    assert.equal(metadata.status, 200);
    assert.deepEqual(JSON.parse(metadata.data), JSON.parse(saved.data));
    const copy = await send(origin + path + '/archivo', { authorized: true });
    assert.equal(copy.status, 200);
    assert.deepEqual(copy.data, original);
    Object.assign(result.reinicio, { metadatos_identicos: true, descarga: copy.status, bytes: copy.data.length });
  }

  let requests = 0;
  let handshakes = 0;
  invalid = createServer(mismatch, (_req, response) => {
    requests++;
    response.writeHead(500).end();
  });
  invalid.on('tlsClientError', () => { handshakes++; });
  await new Promise((ready, reject) => invalid.once('error', reject).listen(0, target, ready));
  const other = 'https://' + target + ':' + invalid.address().port;
  await assert.rejects(send(other + path, { authorized: true }), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
  result.certificado_no_confiable = { solicitudes_http: requests };
  assert.equal(requests, 0);

  if (browserEnabled) {
    const debugPort = await freePort();
    const browserRoot = 'http://' + target + ':' + debugPort;
    browser = launch(chromium(), [
      '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-proxy-server',
      '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + debugPort,
      '--user-data-dir=' + join(scratch, 'perfil'), 'about:blank',
    ]);
    const info = await until(async () => {
      const response = await fetch(browserRoot + '/json/version');
      return response.ok && response.json();
    }, 'El navegador no arrancó');
    const pages = await (await fetch(browserRoot + '/json/list')).json();
    tab = await connect(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
    await tab.send('Page.enable');

    const denied = await tab.send('Page.navigate', { url: other + '/#material-session=' + session });
    assert.match(denied.errorText, /ERR_CERT_/u);
    assert.equal(requests, 0);
    assert.ok(handshakes > 0);
    result.certificado_no_confiable.navegacion_rechazada = true;

    const visited = await tab.send('Page.navigate', { url: origin + '/#material-session=' + session });
    if (visited.errorText) {
      result.navegador = { version: info.Browser, arranque: 'rechazado por confianza del certificado', error: visited.errorText };
      throw new Error('El navegador todavía no confía en la CA de prueba: ' + visited.errorText);
    }
    await until(async () => {
      const { result: state } = await tab.send('Runtime.evaluate', {
        expression: 'document.querySelector("#catalog-title")?.textContent?.includes("Tu colección") && location.hash === ""',
        returnByValue: true,
      });
      return state.value === true;
    }, 'La vista inicial no abrió con la sesión HTTPS');
    await tab.send('Runtime.evaluate', { expression: 'location.hash = ' + JSON.stringify(detail.slice(1)) });
    await until(async () => {
      const { result: state } = await tab.send('Runtime.evaluate', {
        expression: 'document.querySelector("#material-name")?.textContent',
        returnByValue: true,
      });
      return state.value === 'adjunto-sintetico.txt';
    }, 'La vista HTTPS no mostró el adjunto');
    await tab.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: scratch });
    await tab.send('Runtime.evaluate', { expression: 'document.querySelector("#download-material").click()' });
    const copied = await until(() => readFileSync(join(scratch, 'adjunto-sintetico.txt')), 'El navegador no descargó el adjunto');
    assert.deepEqual(copied, original);
    result.navegador = { version: info.Browser, arranque: 'correcto', descarga: 'bytes idénticos' };
  }
} finally {
  writeFileSync(artifact, JSON.stringify(result, null, 2) + '\n');
  tab?.close();
  await Promise.all([stop(api), stop(browser), invalid && new Promise(done => invalid.close(done))]);
  if (dirname(scratch) === tempRoot && scratch.startsWith(scratchPrefix)) {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
  }
}
