import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { PanelError, atomicWrite, exactFields, readModules, readRuns, readSettings,
  readFlowDecisions, readPending, saveSettings } from './state.mjs';
import { isReviewStop, prepareReview, reviewTargets, saveReview } from './review.mjs';
import { createModelCatalog } from './models.mjs';
import { createDecisionResponses, readInbox } from './inbox.mjs';
import { executorLocked, jobFiles, jobState, readJobJson, startJob } from './jobs.mjs';
import { createQuotaReader, quotaLimits } from './quota.mjs';
import { ensureCodexDesktop } from './codex-desktop.mjs';
import { createPreview, previewPage } from './preview.mjs';
import { bookmarkHost, bookmarkOrigin, bookmarkPort, checkout, here, host, hostname, logDir, origin, port,
  root, windowsPowerShell } from './runtime.mjs';

const getModelCatalog = createModelCatalog(root);
const openPreview = createPreview(root, logDir, checkout);
const dynamicQuota = createQuotaReader(root);
const legacyQuota = createQuotaReader(root, 'codex');
const quotaWaiting = new Set(['espera_5h', 'cuota_no_verificable']);
const authorizationFiles = ['docs/tanda.md', 'roadmap.md', 'docs/dependencias-tanda.json'];
const recoveryAttempts = new Set();
const token = randomBytes(32).toString('hex');
const tokenBytes = Buffer.from(token);
const maxBody = 128 * 1024;
const actions = new Set(['settings', 'start', 'stop', 'accept', 'fail', 'decision', 'prepare-review', 'review-result', 'resolve-stop']);
let actionBusy = false;
let continuePending;
const decisionResponses = createDecisionResponses(root, logDir, batchActive);

function send(response, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  response.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', ...headers,
  });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function buildPanel() {
  execFileSync(process.execPath, ['scripts/roadmap/build.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
}

function getRoadmapHTML() {
  const output = join(root, 'docs/roadmap.html');
  if (!existsSync(output)) buildPanel();
  return readFileSync(output, 'utf8');
}

function getHTML(panelOrigin) {
  const roadmap = getRoadmapHTML();
  const main = roadmap.indexOf('<h1>Roadmap</h1>');
  const noscript = roadmap.indexOf('<noscript>', main);
  const scripts = roadmap.indexOf('<script type="application/json" id="roadmap-data">', noscript);
  const bodyEnd = roadmap.lastIndexOf('</body>');
  if (!roadmap.includes("form-action 'none'") || main < 0 || noscript < 0 || scripts < 0 || bodyEnd < scripts) {
    throw new Error('Formato inesperado del HTML del roadmap.');
  }

  const css = readFileSync(join(here, 'actions.css'), 'utf8');
  const controls = readFileSync(join(here, 'actions.html'), 'utf8');
  const script = readFileSync(join(here, 'actions.js'), 'utf8');
  const html = roadmap.slice(0, main) + controls + '\n    ' +
    roadmap.slice(noscript, scripts) + roadmap.slice(bodyEnd);
  return html
    .replace("form-action 'none'", "form-action 'none'; connect-src 'self'")
    .replace('<title>Roadmap · DuoStudy</title>', '<title>Panel de tanda · DuoStudy</title>')
    .replace('Activa JavaScript para consultar las vistas del roadmap.', 'Activa JavaScript para usar el panel de DuoStudy.')
    .replace('</head>', () => '<style>' + css + '</style>\n</head>')
    .replace('</body>', () => '<script type="application/json" id="duostudy-panel-session">' +
      JSON.stringify({ token, origin: panelOrigin }) + '</script>\n<script>' + script + '</script>\n</body>');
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
  return run?.estado === 'parado' && (run.parada_dura === 'aceptacion_humana' ||
    (run.fase === 3 && run.motivo === 'pendiente de aceptación en navegador' && !run.commit));
}

function batchActive() {
  const locked = executorLocked(logDir);
  return Boolean(locked || jobState(logDir, locked)?.active || actionBusy || continuePending);
}

function assertIdle() {
  if (batchActive()) throw new PanelError('Hay una tanda o una acción en curso.');
}

function readControl(file) {
  try {
    const data = readJobJson(join(logDir, file));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (error) {
    if (error instanceof SyntaxError || ['EBUSY', 'EACCES', 'EPERM'].includes(error.code)) return null;
    throw error;
  }
}

function authorizationDigest() {
  return authorizationFiles.map(file => {
    try {
      return createHash('sha256').update(readFileSync(join(root, file))).digest('hex').toUpperCase();
    } catch (error) {
      if (error.code === 'ENOENT') return '-';
      throw error;
    }
  }).join('-');
}

function recoverableQuota(saved, manual = false) {
  const resume = saved?.resume;
  const waiting = quotaWaiting.has(saved?.status);
  const canResume = saved?.active === true && waiting ||
    manual && saved?.active === false && (waiting || saved.status === 'limite_semanal');
  if (!canResume || !saved.checkpoint?.nextStep || !resume ||
      !Number.isInteger(resume.hastaFase) || resume.hastaFase < 1 || resume.hastaFase > 5 ||
      typeof resume.resolverParada !== 'boolean' || typeof resume.continuarTanda !== 'boolean' ||
      ![resume.modulo, resume.aceptar].every(id => id == null || id === '' || /^M\d{2}$/u.test(id))) return false;
  return resume.configDigest === authorizationDigest();
}

function panelQuota(quota) {
  const { status, active, fiveHour, weekly, reason, checkedAt, nextCheck, moduleId, phase } = quota;
  const checkpoint = quota.checkpoint && {
    nextStep: quota.checkpoint.nextStep, tests: quota.checkpoint.tests, review: quota.checkpoint.review,
  };
  return { status, active, fiveHour, weekly, reason, checkedAt, nextCheck, moduleId, phase, checkpoint,
    limits: quotaLimits };
}

async function quotaState(saved, running) {
  if (running) return saved ? panelQuota(saved) :
    { status: 'inactiva', reason: 'El ejecutor todavía no ha publicado una lectura.' };
  const profilesInUse = /^\s*(?:Modelo|Esfuerzo) fase [1-5]\s*:/mu.test(
    readFileSync(join(root, 'docs/tanda.md'), 'utf8'),
  );
  const observed = await (profilesInUse ? dynamicQuota : legacyQuota)();
  const { fiveHour, weekly, checkedAt, verified } = observed;
  const waitsForFull = fiveHour?.remaining != null &&
    ((saved?.requireFull === true && fiveHour.remaining < 100) || fiveHour.remaining <= quotaLimits.fiveHour);
  const status = weekly?.remaining != null && weekly.remaining <= quotaLimits.weekly ? 'limite_semanal' :
    !verified ? 'cuota_no_verificable' : waitsForFull ? 'espera_5h' : 'lista';
  const reason = status === 'limite_semanal' ? 'Queda un ' + quotaLimits.weekly + ' % semanal o menos.' :
    status === 'espera_5h' ? 'La reanudación automática espera al 100 % de la ventana de 5 h.' : observed.reason;
  const interrupted = saved?.active === true && quotaWaiting.has(saved.status);
  return panelQuota({
    ...saved, status, active: false, fiveHour, weekly, checkedAt,
    reason: interrupted ? [reason, 'La espera se interrumpió. Pulsa Continuar para comprobar el punto guardado.'].filter(Boolean).join(' ') : reason,
    nextCheck: new Date(Date.parse(checkedAt) + (verified ? 30_000 : 10_000)).toISOString(),
  });
}

function recoverSavedCycle() {
  if (batchActive()) return;
  const saved = readControl('cuota.json');
  if (!recoverableQuota(saved)) return;
  const attempt = JSON.stringify([saved.resume.cycleId ?? saved.resume.configDigest, saved.checkedAt ?? null]);
  if (recoveryAttempts.has(attempt)) return;
  recoveryAttempts.add(attempt);
  startJob(root, logDir, ['-RecuperarCiclo'], saved.moduleId ?? null);
  console.log('Recuperando el ciclo de cuota autorizado.');
}

function probeRecovery() {
  try {
    recoverSavedCycle();
  } catch (error) {
    console.error('No se pudo recuperar la espera de cuota. ' + error.message);
  }
}

function saveDesktop(status, message) {
  mkdirSync(logDir, { recursive: true });
  const desktop = { status, message, at: new Date().toISOString() };
  atomicWrite(join(logDir, 'panel-codex.json'), JSON.stringify(desktop));
}

function executionState(job, locked, plan, quota, runs) {
  const waiting = quota.active && quotaWaiting.has(quota.status);
  const starting = job?.status === 'arrancando' && !locked;
  const moduleId = (waiting && !starting ? quota.moduleId : null) ??
    (starting ? null : plan?.activeModule || null) ?? job?.id ?? null;
  const run = runs[moduleId];
  const phase = (waiting && !starting ? quota.phase : null) ?? run?.fase ?? null;
  const journal = /^M\d{2}$/u.test(moduleId ?? '') ? readControl(moduleId + '-estado.json') : null;
  const trace = job?.uuid ? readControl('panel-' + job.uuid + '.progreso.json') : null;
  const events = trace?.moduleId === moduleId && trace?.phase === phase && Array.isArray(trace.events)
    ? trace.events : [];
  const phaseStart = Number.isInteger(phase) ? (phase - 1) * 20 : null;
  let percent = run?.estado === 'hecho' ? 100 : phaseStart;
  if (percent !== null && percent !== 100) {
    if (phase === 2 && journal?.phase2 > 0) percent = 32;
    if (phase === 3 && journal?.subject) percent = 54;
    if (phase === 4 && journal?.initialReview) percent = 76;
    if (phase === 5) {
      if (journal?.correction === 'preparada') percent = 84;
      if (journal?.correction === 'probada') percent = 88;
      if (journal?.correction === 'con hallazgos') percent = 92;
      if (journal?.verified) percent = 94;
      if (journal?.closing) percent = 98;
    }
    for (const event of events) {
      if (Number.isInteger(event.percent) && event.percent >= phaseStart && event.percent < phaseStart + 20) {
        percent = Math.max(percent, event.percent);
      }
    }
  }
  const activity = Math.max(Date.parse(job?.lastActivityAt) || 0, Date.parse(run?.actualizado) || 0,
    waiting ? Date.parse(quota.checkedAt) || 0 : 0);
  const activityEvents = events.length ? events : run?.motivo ? [{ at: run.actualizado, message: run.motivo }] : [];
  return {
    moduleId,
    phase, percent, events: activityEvents,
    lastActivityAt: activity ? new Date(activity).toISOString() : null,
    message: (locked || job?.active) && !waiting ? run?.motivo ?? null : null,
  };
}

async function stateData() {
  const running = batchActive();
  const [modelCatalog, quota] = await Promise.all([
    getModelCatalog(), quotaState(readControl('cuota.json'), running),
  ]);
  const locked = executorLocked(logDir);
  const current = jobState(logDir, locked);
  const desktop = readControl('panel-codex.json');
  let job = current && { ...current, desktop };
  if (continuePending && !locked && !current?.active) {
    job = { status: 'arrancando', message: 'Abriendo Codex y preparando el ejecutor.', desktop };
  } else if (desktop?.status === 'error' && !locked && !current?.active &&
      Date.parse(desktop.at) >= (Date.parse(current?.lastActivityAt) || 0)) {
    job = { status: 'error_arranque', message: desktop.message, lastActivityAt: desktop.at, desktop };
  }
  const modules = readModules(root);
  const settings = readSettings(root);
  const runs = readRuns(root, modules);
  const plan = readControl('plan-tanda.json');
  return {
    settings, runs, locked, job, modelCatalog, quota, plan,
    execution: executionState(job, locked, plan, quota, runs),
    ...readInbox(root, modules, runs, readPending(root), decisionResponses.snapshot()), flowDecisions: readFlowDecisions(root),
    reviews: reviewTargets(root, runs, settings),
  };
}

function refresh(message) {
  try {
    buildPanel();
    return message;
  } catch {
    return message + ' El panel de consulta conserva la última generación disponible.';
  }
}

function requestQuotaResume(job, saved) {
  if (!job?.active || job.stopping || saved?.active !== true || !quotaWaiting.has(saved.status)) return null;
  atomicWrite(jobFiles(logDir, job.uuid).quotaCheck, 'Reanudación manual solicitada desde el panel.');
  return 'La tanda comprobará la cuota y continuará desde el punto guardado si es suficiente.';
}

function continueBatch(data) {
  exactFields(data, [], ['id', 'hastaFase']);
  if (continuePending) return continuePending;
  if (actionBusy) throw new PanelError('Espera a que termine la preparación de la revisión y vuelve a pulsar Continuar.');
  const args = [];
  if (Object.hasOwn(data, 'id')) {
    moduleInBatch(data.id, readModules(root), readSettings(root));
    args.push('-Modulo', data.id);
  }
  if (Object.hasOwn(data, 'hastaFase')) {
    if (!data.id || !Number.isInteger(data.hastaFase) || data.hastaFase < 1 || data.hastaFase > 5) {
      throw new PanelError('Selecciona un módulo y una fase entera entre 1 y 5 para «Parar tras».');
    }
    args.push('-HastaFase', String(data.hastaFase));
  }
  continuePending = (async () => {
    const executing = executorLocked(logDir);
    const current = jobState(logDir, executing);
    const waiting = requestQuotaResume(current, readControl('cuota.json'));
    if (waiting) return waiting;
    if (executing || current?.active) return 'La tanda ya está activa. Consulta la actividad en Ejecución.';
    let opened = false;
    try {
      await ensureCodexDesktop(root);
      opened = true;
      saveDesktop('solicitado', 'Windows recibió la solicitud de abrir DuoStudy en Codex.');
    } catch (error) {
      saveDesktop('error', error.message);
      if (!executorLocked(logDir) && !jobState(logDir)?.active) throw new PanelError(error.message);
    }
    const locked = executorLocked(logDir);
    const job = jobState(logDir, locked);
    const saved = readControl('cuota.json');
    if (locked || job?.active) {
      return requestQuotaResume(job, saved) ?? (opened ? 'La tanda ya está activa. Se conserva la ejecución en curso.' :
        'La tanda sigue activa. Consulta el aviso de apertura de Codex.');
    }
    if (!args.length) {
      if (recoverableQuota(saved, true)) return startJob(root, logDir, ['-ReanudarCuota'], saved.moduleId ?? null);
    }
    return startJob(root, logDir, args, data.id);
  })().finally(() => { continuePending = undefined; });
  return continuePending;
}

async function doAction(action, data) {
  if (action === 'stop') {
    exactFields(data, []);
    const job = jobState(logDir);
    if (!job?.active) throw new PanelError('No hay una tanda iniciada desde este panel.');
    if (job.stopping) return 'La solicitud de parada sigue en curso.';
    atomicWrite(jobFiles(logDir, job.uuid).stop, 'Parada solicitada desde el panel.');
    return 'Parada solicitada. El ejecutor terminará la operación en curso y guardará el punto de control.';
  }

  if (action === 'decision') return decisionResponses.submit(data);
  if (action === 'start') return continueBatch(data);
  assertIdle();
  decisionResponses.apply();
  const modules = readModules(root);
  if (action === 'settings') {
    const catalog = await getModelCatalog();
    assertIdle();
    return refresh(saveSettings(root, data, modules, catalog));
  }
  const settings = readSettings(root);
  exactFields(data, action === 'fail' ? ['id', 'note'] : action === 'review-result' ? ['id', 'result'] : ['id']);
  moduleInBatch(data.id, modules, settings);
  if (action === 'resolve-stop') {
    const run = readRuns(root, modules)[data.id];
    if (!run?.parada_dura || run.parada_dura === 'aceptacion_humana' ||
      !readPending(root).some(({ id, module }) => id === run.pendiente_id && module === data.id)) {
      throw new PanelError('El módulo no tiene una parada que se pueda confirmar desde aquí.');
    }
    if (isReviewStop(run) && !reviewTargets(root, { [data.id]: run }, settings)[0]?.resultReady) {
      throw new PanelError('Guarda el dictamen manual del rango revisado antes de confirmar la resolución.');
    }
    return startJob(root, logDir, ['-Modulo', data.id, '-ResolverParada', '-ContinuarTanda'], data.id);
  }
  if (action === 'accept' || action === 'fail') {
    const run = readRuns(root, modules)[data.id];
    if (!awaitingUI(run)) throw new PanelError('El módulo no espera aceptación en navegador.');
    if (action === 'accept') return startJob(root, logDir, ['-Aceptar', data.id, '-ContinuarTanda'], data.id);
    if (run.fase !== 3 || run.commit) throw new PanelError('Registra el resultado con la acción indicada en «Pendientes de ti».');
    if (typeof data.note !== 'string' || !data.note.trim() || data.note.length > 2000 || /\u0000/u.test(data.note)) {
      throw new PanelError('Escribe una nota de entre 1 y 2000 caracteres.');
    }
    return startJob(root, logDir, ['-Fallo', data.id], data.id, data.note);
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

async function handleRequest(request, response) {
  const headers = request.headersDistinct;
  const requestOrigin = headers.origin;
  const bookmark = request.socket.localPort === bookmarkPort;
  const expectedHost = bookmark ? bookmarkHost : host;
  const panelOrigin = bookmark ? bookmarkOrigin : origin;
  if (headers.host?.length !== 1 || headers.host[0] !== expectedHost) {
    request.resume();
    return send(response, 421, { message: 'Host no autorizado.' });
  }
  if ((request.method === 'POST' || requestOrigin) &&
      (requestOrigin?.length !== 1 || requestOrigin[0] !== panelOrigin)) {
    request.resume();
    return send(response, 403, { message: 'Origin no autorizado.' });
  }
  const path = request.url;
  const action = path?.startsWith('/api/') ? path.slice(5) : '';
  try {
    if (request.method === 'GET' && path === '/health') {
      return send(response, 200, { application: 'DuoStudy', checkout });
    }
    if (request.method === 'GET' && path === '/app') {
      const site = headers['sec-fetch-site']?.[0];
      const activated = headers['sec-fetch-user']?.[0] === '?1';
      if (headers['sec-fetch-mode']?.[0] !== 'navigate' || (site !== 'same-origin' && !(site === 'none' && activated))) {
        return send(response, 403, { message: 'Abre la vista previa desde el panel de DuoStudy.' });
      }
      const nonce = randomBytes(16).toString('base64');
      const policy = "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce +
        "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";
      return send(response, 200, previewPage(token, nonce), 'text/html; charset=utf-8', { 'Content-Security-Policy': policy });
    }
    if (request.method === 'POST' && action === 'preview') {
      if (!authenticate(request)) return send(response, 403, { message: 'Token inválido.' });
      exactFields(await readJSON(request), []);
      await openPreview();
      return send(response, 200, { opened: true });
    }
    if (request.method === 'GET' && (path === '/' || path === '/roadmap.html' || path === '/docs/roadmap.html')) {
      return send(response, 200, path === '/' ? getHTML(panelOrigin) : getRoadmapHTML(), 'text/html; charset=utf-8');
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
}

const server = createServer(handleRequest);
server.on('error', (error) => {
  console.error('No se pudo abrir ' + origin + ': ' + error.message);
  process.exitCode = 1;
});
server.listen(port, hostname, () => {
  console.log('Panel local disponible en ' + origin);
  if (windowsPowerShell) {
    const bookmarkServer = createServer(handleRequest);
    bookmarkServer.on('error', error => {
      console.warn('No se pudo abrir ' + bookmarkOrigin + '. El panel sigue disponible en ' + origin + '. ' + error.code);
    });
    bookmarkServer.listen(bookmarkPort, hostname, () => console.log('Acceso de Chrome disponible en ' + bookmarkOrigin));
  }
  probeRecovery();
});
setInterval(() => {
  probeRecovery();
  try {
    decisionResponses.apply();
  } catch (error) {
    console.error('No se pudieron aplicar las respuestas pendientes. ' + error.message);
  }
}, 3000).unref();
