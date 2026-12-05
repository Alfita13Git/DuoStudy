import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPreview } from '../../panel/preview.mjs';
import { fetchTrusted } from '../navegador.mjs';

const root = resolve(import.meta.dirname, '../../..');
const fixture = process.env.DUOSTUDY_TLS_TEST_DIR;
const report = process.argv[2];
assert.equal(process.platform, 'win32');
assert.ok(fixture && report, 'Indica DUOSTUDY_TLS_TEST_DIR y la ruta de resultado.');
const scratch = mkdtempSync(join(tmpdir(), 'DuoStudy-M09-panel-'));
const logs = join(scratch, 'logs');
const log = join(logs, 'vista-previa.log');
const cert = join(scratch, 'server.pem');
const ca = readFileSync(join(fixture, 'ca.pem'));
copyFileSync(join(fixture, 'server.pem'), cert);
Object.assign(process.env, {
  LOCALAPPDATA: scratch,
  DUOSTUDY_TLS_CA: join(fixture, 'ca.pem'),
  DUOSTUDY_TLS_CERT: cert,
  DUOSTUDY_TLS_KEY: join(fixture, 'server-key.pem'),
});
const privateBytes = Buffer.from('Adjunto sintetico para reemplazo del panel.');
let url;
const open = createPreview(root, logs, 'reinicio-prueba', address => { url = new URL(address); });
const result = { escenario: 'reemplazo de la vista previa con TCP pendiente de TLS' };

function send(path, { method = 'GET', body, authorized = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (authorized) headers.Authorization = 'Bearer ' + url.hash.slice('#material-session='.length);
  return fetchTrusted(url.origin + path, ca, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function create(path, body) {
  const response = await send(path, { method: 'POST', body });
  assert.equal(response.status, 201);
  return (await response.json()).id;
}

let pending;
try {
  await open();
  assert.equal(url.protocol, 'https:');
  const firstPID = readFileSync(log, 'utf8').match(/Started server process \[(\d+)\]/u)[1];
  const subject = await create('/api/asignaturas', { nombre: 'Materia sintética' });
  const topics = '/api/asignaturas/' + subject + '/temas';
  const topic = await create(topics, { nombre: 'Tema sintético' });
  const exercises = topics + '/' + topic + '/ejercicios';
  const exercise = await create(exercises, { titulo: 'Reinicio', enunciado: 'Enunciado sintético.' });
  const path = exercises + '/' + exercise + '/material';
  const saved = await send(path, {
    method: 'POST', authorized: true,
    body: { nombre: 'prueba.txt', referencia: 'Vista previa', contenido_base64: privateBytes.toString('base64') },
  });
  assert.equal(saved.status, 201);
  const metadata = await saved.json();

  pending = connect({ host: url.hostname, port: Number(url.port) });
  await once(pending, 'connect');
  pending.on('error', () => {});
  // Change only the certificate file fingerprint so the real panel replaces its worker.
  appendFileSync(cert, String.fromCharCode(10));
  await open();
  const after = readFileSync(log, 'utf8');
  result.cierre_limpio = after.includes('Finished server process [' + firstPID + ']');
  assert.ok(result.cierre_limpio, 'La primera API se detuvo sin completar su cierre.');
  const started = [...after.matchAll(/Started server process \[(\d+)\]/gu)];
  assert.equal(started.length, 2);
  assert.notEqual(started[1][1], firstPID);
  const current = await send(path, { authorized: true });
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json(), metadata);
  assert.equal((await send(path + '/archivo')).status, 401);
  const download = await send(path + '/archivo', { authorized: true });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), privateBytes);
  Object.assign(result, { metadatos_identicos: true, descarga: 200, bytes: privateBytes.length, sin_sesion: 401 });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  pending?.destroy();
  writeFileSync(report, JSON.stringify(result, null, 2) + String.fromCharCode(10));
  // Closing this test process also closes its preview workers' managed stdin.
  setImmediate(() => process.exit(process.exitCode ?? 0));
}
