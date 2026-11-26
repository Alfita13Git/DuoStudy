import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PanelError, atomicWrite, exactFields, readDecisions, readModules, readRuns, readSettings,
  resolveDecision, saveSettings } from './state.mjs';
import { prepareReview, reviewTargets, saveReview } from './review.mjs';
import { createModelCatalog } from './models.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const getModelCatalog = createModelCatalog(root);
const logDir = join(root, 'scripts/auto/logs');
const port = 4317;
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const token = randomBytes(32).toString('hex');
const tokenBytes = Buffer.from(token);
const maxBody = 128 * 1024;
const actions = new Set(['settings', 'start', 'stop', 'accept', 'fail', 'decision', 'prepare-review', 'review-result']);
let job = null;
let actionBusy = false;

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function buildPanel() {
  execFileSync(process.execPath, ['scripts/roadmap/build.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
}

function getHTML() {
  const output = join(root, 'docs/roadmap.html');
  if (!existsSync(output)) buildPanel();
  let html = readFileSync(output, 'utf8');
  if (!html.includes("form-action 'none'") || !html.includes('<h1>Roadmap</h1>') || !html.includes('</body>')) {
    throw new Error('Formato inesperado del HTML del roadmap.');
  }
  const css = readFileSync(join(here, 'actions.css'), 'utf8');
  const controls = readFileSync(join(here, 'actions.html'), 'utf8');
  const script = readFileSync(join(here, 'actions.js'), 'utf8');
  html = html.replace("form-action 'none'", "form-action 'none'; connect-src 'self'");
  html = html.replace('</head>', () => '<style>' + css + '</style>\n</head>');
  html = html.replace('<h1>Roadmap</h1>', () => '<h1>Roadmap</h1>\n' + controls);
  return html.replace('</body>', () => '<script type="application/json" id="duostudy-panel-session">' +
    JSON.stringify({ token }) + '</script>\n<script>' + script + '</script>\n</body>');
}

function authenticate(request) {
  const supplied = request.headersDistinct['x-panel-token'];
  if (supplied?.length !== 1 || !/^[a-f0-9]{64}$/u.test(supplied[0])) return false;
  return timingSafeEqual(tokenBytes, Buffer.from(supplied[0]));
}

async function readJSON(request) {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) {
    throw new PanelError('La acción requiere JSON.');
  }
  if (Number(request.headers['content-length']) > maxBody) throw new PanelError('Petición demasiado grande.');
  const chunks = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > maxBody) throw new PanelError('Petición demasiado grande.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new PanelError('JSON inválido.');
  }
}

function moduleInBatch(id, modules, settings) {
  const position = modules.findIndex((module) => module.id === id);
  const limit = modules.findIndex((module) => module.id === settings.limit);
  if (position < 0 || position > limit) throw new PanelError('El módulo queda fuera de la tanda autorizada.');
}

function awaitingUI(run) {
  return run?.fase === 3 && run.estado === 'parado' && run.motivo === 'pendiente de aceptación en navegador' && !run.commit;
}

function assertIdle() {
  if (job?.active || actionBusy) throw new PanelError('Hay una tanda o una acción en curso.');
  const lock = join(logDir, 'tanda.lock');
  try {
    closeSync(openSync(lock, 'r'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new PanelError('El ejecutor tiene bloqueada la tanda.');
  }
}

function jobState() {
  if (!job) return null;
  const { active, stopping, id, exitCode, message } = job;
  return { active, stopping, id, exitCode, message };
}

function startJob(args, id = null, note = null) {
  const uuid = randomUUID();
  const marker = join(logDir, 'panel-' + uuid);
  const state = { active: true, stopping: false, id, exitCode: null, message: 'Tanda iniciada.', marker };
  mkdirSync(logDir, { recursive: true });
  if (note !== null) atomicWrite(marker + '.fallo.txt', note);
  try {
    const child = spawn('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', 'scripts/auto/tanda.ps1', ...args], {
      cwd: root, env: { ...process.env, DUOSTUDY_PANEL_JOB: uuid }, shell: false,
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    job = state;
    const receive = (chunk) => { state.message = (state.message + '\n' + chunk).slice(-4000).trim(); };
    child.stdout.setEncoding('utf8').on('data', receive);
    child.stderr.setEncoding('utf8').on('data', receive);
    child.once('error', (error) => receive('Error al iniciar PowerShell: ' + error.message));
    child.once('close', (code) => {
      state.active = false;
      state.stopping = false;
      state.exitCode = code ?? 1;
      for (const extension of ['.stop', '.fallo.txt']) {
        try { rmSync(marker + extension, { force: true }); }
        catch (error) { receive('Error al retirar el control de la tanda: ' + error.message); }
      }
    });
  } catch (error) {
    if (note !== null) rmSync(marker + '.fallo.txt', { force: true });
    throw error;
  }
  return note === null ? 'Tanda iniciada.' : 'Registrando el fallo de navegador.';
}

async function stateData() {
  const modelCatalog = await getModelCatalog();
  const modules = readModules(root);
  const settings = readSettings(root);
  const runs = readRuns(root, modules);
  return { settings, modules, runs, decisions: readDecisions(root), reviews: reviewTargets(root, runs, settings), job: jobState(),
    modelCatalog };
}

function refresh(message) {
  try {
    buildPanel();
    return message;
  } catch {
    return message + ' El panel de consulta conserva la última generación disponible.';
  }
}

async function doAction(action, data) {
  if (action === 'stop') {
    exactFields(data, []);
    if (!job?.active) throw new PanelError('No hay una tanda iniciada desde este panel.');
    if (job.stopping) return 'La solicitud de parada sigue en curso.';
    atomicWrite(job.marker + '.stop', 'Parada solicitada desde el panel.');
    job.stopping = true;
    return 'Parada solicitada. El ejecutor terminará la operación en curso y guardará el punto de control.';
  }

  assertIdle();
  if (action === 'decision') return refresh(resolveDecision(root, data));
  const modules = readModules(root);
  if (action === 'settings') {
    const catalog = await getModelCatalog();
    assertIdle();
    return refresh(saveSettings(root, data, modules, catalog));
  }
  const settings = readSettings(root);
  if (action === 'start') {
    exactFields(data, [], ['id', 'hastaFase']);
    const args = [];
    if (Object.hasOwn(data, 'id')) {
      moduleInBatch(data.id, modules, settings);
      args.push('-Modulo', data.id);
    }
    if (Object.hasOwn(data, 'hastaFase')) {
      if (!data.id || !Number.isInteger(data.hastaFase) || data.hastaFase < 1 || data.hastaFase > 5) {
        throw new PanelError('Selecciona un módulo y una fase entera entre 1 y 5 para «Parar tras».');
      }
      args.push('-HastaFase', String(data.hastaFase));
    }
    return startJob(args, data.id);
  }
  exactFields(data, action === 'fail' ? ['id', 'note'] : action === 'review-result' ? ['id', 'result'] : ['id']);
  moduleInBatch(data.id, modules, settings);
  if (action === 'accept' || action === 'fail') {
    if (!awaitingUI(readRuns(root, modules)[data.id])) throw new PanelError('El módulo no espera aceptación en navegador.');
    if (action === 'accept') return startJob(['-Aceptar', data.id], data.id);
    if (typeof data.note !== 'string' || !data.note.trim() || data.note.length > 2000 || /\u0000/u.test(data.note)) {
      throw new PanelError('Escribe una nota de entre 1 y 2000 caracteres.');
    }
    return startJob(['-Fallo', data.id], data.id, data.note);
  }
  if (action === 'review-result') {
    return refresh(saveReview(root, data.id, data.result, settings));
  }
  if (action === 'prepare-review') {
    actionBusy = true;
    try {
      return await prepareReview(root, data.id, settings);
    } finally {
      actionBusy = false;
    }
  }
  throw new PanelError('Acción desconocida.');
}

const server = createServer(async (request, response) => {
  const headers = request.headersDistinct;
  const requestOrigin = headers.origin;
  if (headers.host?.length !== 1 || headers.host[0] !== host) {
    request.resume();
    return send(response, 421, { message: 'Host no autorizado.' });
  }
  if ((request.method === 'POST' || requestOrigin) &&
      (requestOrigin?.length !== 1 || requestOrigin[0] !== origin)) {
    request.resume();
    return send(response, 403, { message: 'Origin no autorizado.' });
  }
  const path = request.url;
  const action = path?.startsWith('/api/') ? path.slice(5) : '';
  try {
    if (request.method === 'GET' && (path === '/' || path === '/roadmap.html' || path === '/docs/roadmap.html')) {
      return send(response, 200, getHTML(), 'text/html; charset=utf-8');
    }
    if ((request.method === 'GET' && action === 'state') || (request.method === 'POST' && actions.has(action))) {
      if (!authenticate(request)) return send(response, 403, { message: 'Token inválido.' });
      if (request.method === 'GET') return send(response, 200, await stateData());
      const data = await readJSON(request);
      const message = await doAction(action, data);
      return send(response, 200, { message });
    }
    return send(response, 404, { message: 'Ruta no disponible.' });
  } catch (error) {
    if (request.method === 'POST' || error instanceof PanelError) {
      return send(response, 400, { message: error.message });
    }
    console.error(error.message);
    return send(response, 500, { message: 'No se pudo cargar el panel local.' });
  } finally {
    request.resume();
  }
});

server.on('error', (error) => {
  console.error('No se pudo abrir ' + origin + ': ' + error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log('Panel local disponible en ' + origin));
