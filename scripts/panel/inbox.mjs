import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { readModuleRows, tableRows } from '../roadmap/data.mjs';
import { atomicWrite, exactFields, PanelError, readDecisions, resolveDecision } from './state.mjs';

const ledgerFields = ['ID', 'Decisión (texto literal)', 'Estado', 'Fecha', 'Módulo', 'Fuente'];
const busyCodes = new Set(['EBUSY', 'EACCES', 'EPERM']);

function optionalText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function plain(value) {
  return value.replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1').replace(/[\x60*]/gu, '').replace(/\s+/gu, ' ').trim();
}

function section(text, name) {
  if (!text) return '';
  const headings = [...text.matchAll(/^ {0,3}(#{1,6})\s+(.+)$/gmu)];
  const index = headings.findIndex(heading => name.test(heading[2]));
  if (index < 0) return '';
  const start = headings[index];
  const end = headings.slice(index + 1).find(heading => heading[1].length <= start[1].length);
  return text.slice(start.index + start[0].length, end?.index).trim();
}

function parkedFiche(root, id) {
  if (!/^M\d{2}$/u.test(id)) return null;
  const logs = join(root, 'scripts', 'auto', 'logs');
  const text = optionalText(join(logs, id + '-estacionado.json'));
  let shelf;
  try { shelf = JSON.parse(text ?? 'null'); } catch { return null; }
  if (!shelf || shelf.module !== id || shelf.estado !== 'estacionado' ||
      !new RegExp('^estacionado-' + id + '-[a-f0-9]{32}$', 'u').test(shelf.backup ?? '') ||
      !Array.isArray(shelf.files)) return null;
  const file = shelf.files.find(item => item?.path === 'docs/modules/' + id + '.md');
  if (!file || !/^[a-f0-9]{32}\.bin$/u.test(file.raw ?? '') || !/^[a-f0-9]{64}$/iu.test(file.hash ?? '')) return null;
  const snapshot = optionalText(join(logs, shelf.backup, file.raw));
  return snapshot !== null && createHash('sha256').update(snapshot).digest('hex') === file.hash.toLowerCase()
    ? snapshot : null;
}

function moduleDetails(root, id, criterion) {
  const fiche = parkedFiche(root, id) ?? optionalText(join(root, 'docs', 'modules', id + '.md'));
  const summary = plain(section(fiche, /^(?:resultado|alcance)\b/iu).split(/\r?\n\s*\r?\n/u, 1)[0]);
  const criteria = section(fiche, /^(?:criterios|comprobaciones previstas)\b/iu);
  const items = criteria.split(/\r?\n/u).reduce((list, line) => {
    const item = line.match(/^ {0,3}(?:[-*+]|\d+[.)])\s+(.+)/u);
    if (item) list.push(item[1]);
    else if (list.length && /^\s+\S/u.test(line)) list[list.length - 1] += ' ' + line.trim();
    return list;
  }, []).map(plain);
  return { criterion, overview: summary || criterion || '', criteria: items };
}

function moduleDependencies(root, modules, runs) {
  const raw = optionalText(join(root, 'docs', 'dependencias-tanda.json'));
  const overrides = JSON.parse(raw ?? '{}');
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new PanelError('Dependencias de tanda inválidas.');
  }
  const map = new Map();
  const previous = [];
  for (const { id } of modules) {
    const dependencies = Object.hasOwn(overrides, id) ? overrides[id] : [...previous];
    if (!Array.isArray(dependencies) || new Set(dependencies).size !== dependencies.length ||
        dependencies.some(dependency => !map.has(dependency))) {
      throw new PanelError('Dependencias inválidas de ' + id + '.');
    }
    const all = new Set(dependencies.flatMap(dependency => [dependency, ...map.get(dependency).all]));
    const blockedBy = previous.filter(dependency => all.has(dependency) && runs[dependency]?.estado !== 'hecho');
    map.set(id, { dependencies, blockedBy, all });
    previous.push(id);
  }
  if (Object.keys(overrides).some(id => !map.has(id))) throw new PanelError('Hay dependencias para un módulo que no aparece en el roadmap.');
  return map;
}

function affectedModules(scope, modules) {
  if (/\btodos\b/iu.test(scope)) return modules.map(({ id }) => id);
  const targets = [...scope.matchAll(/\b(M\d{2})(?:\s*[-–—]\s*(M\d{2}))?\b/gu)];
  return modules.filter(({ id }) => targets.some(([, start, end = start]) => id >= start && id <= end))
    .map(({ id }) => id);
}

const decisionId = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/u;
const responseFile = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.json$/u;

function decisionText(value) {
  return typeof value === 'string' ? value.replaceAll('<', '&lt;').replaceAll('>', '&gt;').trim() : '';
}

function decisionOptions(root, entry) {
  const fallback = { choices: [], rationale: null };
  if (!decisionId.test(entry.id)) return fallback;
  const raw = optionalText(join(root, 'scripts', 'auto', 'logs', 'opciones-decision', entry.id + '.json'));
  let detail;
  try { detail = JSON.parse(raw ?? 'null'); } catch { return fallback; }
  if (!detail || detail.id !== entry.id || decisionText(detail.question) !== entry.question ||
      decisionText(detail.recommendation) !== entry.recommendation || detail.blocks !== entry.blocks ||
      !Array.isArray(detail.choices)) return fallback;
  const ids = new Set();
  const choices = detail.choices.slice(0, 3).filter(option => {
    if (!option || !decisionId.test(option.id ?? '') || ids.has(option.id) ||
        typeof option.text !== 'string' || !option.text.trim() || option.text.length > 2000) return false;
    ids.add(option.id);
    return true;
  }).map(({ id, text, reason }) => ({
    id, text, reason: typeof reason === 'string' ? reason : null,
    recommended: decisionText(text) === entry.recommendation,
  }));
  return { choices, rationale: typeof detail.rationale === 'string' ? detail.rationale : null };
}

function decisionVersion({ id, question, recommendation, blocks, choices = [] }) {
  const parts = [id, question, recommendation, blocks];
  if (choices.length) parts.push(choices);
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function enrichDecision(root, entry) {
  const detail = { ...entry, ...decisionOptions(root, entry) };
  return { ...detail, version: decisionVersion(detail) };
}

function readReferences(root, modules, decisions, rows) {
  const latest = new Map(rows.map(([id, text, state, , blocks, source]) => [id, { id, text, state, blocks, source }]));
  for (const line of section(optionalText(join(root, 'context.md')), /^Decisiones abiertas$/u)
    .split(/\r?\n(?=-\s+)/u)) {
    const match = line.match(/^-\s+([A-Z]\d{1,2}[a-z]?)\.\s+([\s\S]+)$/u);
    if (match && !latest.has(match[1])) {
      latest.set(match[1], { id: match[1], text: plain(match[2]), state: 'pendiente', blocks: '', source: 'Contexto de continuidad' });
    }
  }
  const decisionIds = new Set(decisions.map(({ id }) => id));
  return [...latest.values()].filter(({ id, state }) => state.toLowerCase() === 'pendiente' && !decisionIds.has(id))
    .map(({ id, text, blocks, source }) => ({ id, text, blocks, source, affected: affectedModules(blocks, modules) }));
}

function actionKind(run, decisions, module) {
  if (run?.parada_dura === 'aceptacion_humana' || run?.motivo === 'pendiente de aceptación en navegador') return 'acceptance';
  if (['revision_desacuerdo', 'hallazgos_persistentes'].includes(run?.parada_dura)) return 'review';
  if (decisions.some(({ state, affected }) => state === 'pendiente' && affected.includes(module))) return 'decision';
  return run ? 'resume' : 'none';
}

function legacyAction(reason) {
  if (/cambios ajenos|punto de control|estado de git/iu.test(reason)) {
    return 'Compara los cambios locales indicados con el punto de control de la tanda. Conserva ese trabajo antes de reanudar.';
  }
  if (reason === 'pendiente de aceptación en navegador') return 'Comprueba los criterios de la ficha en el navegador.';
  return 'Revisa el motivo y el registro de la fase. Reanuda cuando esté resuelto.';
}

export function readInbox(root, modules, runs, rawPending, responses) {
  const roadmap = readModuleRows(optionalText(join(root, 'roadmap.md')) ?? '');
  const criteria = new Map(roadmap.map(({ id, criterion }) => [id, criterion]));
  const graph = moduleDependencies(root, modules, runs);
  const enriched = modules.map(module => {
    const { dependencies, blockedBy } = graph.get(module.id);
    return { ...module, ...moduleDetails(root, module.id, criteria.get(module.id) ?? null), dependencies, blockedBy };
  });
  const byId = new Map(enriched.map(module => [module.id, module]));
  const modulesByDecision = new Map();
  for (const [module, run] of Object.entries(runs)) {
    for (const key of run.decision_ids ?? []) {
      if (!modulesByDecision.has(key)) modulesByDecision.set(key, []);
      modulesByDecision.get(key).push(module);
    }
  }
  const decisions = readDecisions(root).map(entry => ({
    ...enrichDecision(root, entry),
    affected: [...new Set([...affectedModules(entry.blocks, enriched), ...(modulesByDecision.get(entry.id) ?? [])])],
  })).map(entry => ({ ...entry, ...responses.status(entry) }));
  const ledger = tableRows(optionalText(join(root, 'docs', 'decisions.md')), ledgerFields) ?? [];
  const answered = new Set(ledger.filter(([, , state]) => ['acordado', 'técnica (auto)'].includes(state)).map(([id]) => id));
  const resolved = new Set(decisions.filter(({ state, id }) => state === 'resuelta' && answered.has(id)).map(({ id }) => id));
  const resumableDecisions = Object.entries(runs).filter(([id, run]) =>
    run.parada_dura && run.decision_ids?.length && run.decision_ids.every(key => resolved.has(key)) &&
    !decisions.some(({ state, affected }) => state === 'pendiente' && affected.includes(id))).map(([id]) => id);
  const pending = rawPending.filter(entry =>
    !resumableDecisions.includes(entry.module) || runs[entry.module]?.pendiente_id !== entry.id);
  for (const [id, run] of Object.entries(runs)) {
    if (run.estado !== 'parado' || !run.motivo || resumableDecisions.includes(id) ||
        pending.some(entry => entry.module === id) ||
        /^(?:Límite de fases|Parada solicitada desde el panel)/iu.test(run.motivo)) continue;
    pending.push({ id: 'run-' + id, module: id, phase: run.fase, reason: run.motivo, action: legacyAction(run.motivo), legacy: true });
  }
  return {
    modules: enriched,
    decisions,
    resumableDecisions,
    pending: pending.map(entry => {
      const module = byId.get(entry.module);
      return {
        ...entry,
        title: module?.title ?? null,
        description: module?.criterion ?? '',
        criteria: module?.criteria ?? [],
        actionKind: actionKind(runs[entry.module], decisions, entry.module),
      };
    }),
    openDecisions: readReferences(root, enriched, decisions, ledger),
  };
}

export function createDecisionResponses(root, logDir, batchActive) {
  // Workspace-write can edit the repository. Keep the operator's submissions outside it.
  const stateHome = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_STATE_HOME;
  const base = stateHome && isAbsolute(stateHome) ? stateHome : join(homedir(), '.local', 'state');
  const canonical = realpathSync.native(root);
  const key = createHash('sha256').update(process.platform === 'win32' ? canonical.toLowerCase() : canonical).digest('hex');
  const directory = join(base, 'DuoStudy', 'respuestas-panel', key);
  const failures = new Map();

  function load() {
    let files;
    try {
      files = readdirSync(directory).filter(file => responseFile.test(file));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
    const current = files.flatMap(file => {
      const path = join(directory, file);
      const raw = optionalText(path);
      return raw ? [{ ...JSON.parse(raw), path }] : [];
    });
    return current.sort((left, right) => right.created - left.created || right.path.localeCompare(left.path));
  }

  function drain() {
    const applied = [];
    const errors = [];
    for (const response of load()) {
      if (!response || typeof response.id !== 'string') continue;
      const rows = readDecisions(root).filter(({ id }) => id === response.id);
      let consumed = rows.length === 1 && rows[0].state === 'resuelta';
      if (!consumed && rows.length === 1 && rows[0].state === 'pendiente' &&
          enrichDecision(root, rows[0]).version === response.version) {
        try {
          resolveDecision(root, { id: response.id, choice: 'respuesta', answer: response.answer });
          consumed = true;
          applied.push(response.id);
        } catch (error) {
          failures.set(response.id, error.message);
          errors.push({ id: response.id, message: error.message });
        }
      }
      if (!consumed) continue;
      failures.delete(response.id);
      renameSync(response.path, response.path.replace(/\.json$/u, '.aplicada.json'));
    }
    return { applied, errors };
  }

  function apply() {
    if (batchActive() || !load().length) return;
    // Windows rechaza la apertura exclusiva del ejecutor mientras el panel conserva este descriptor.
    let lock;
    try {
      lock = openSync(join(logDir, 'tanda.lock'), 'a');
    } catch (error) {
      if (busyCodes.has(error.code)) return;
      throw error;
    }
    try {
      return drain();
    } finally {
      closeSync(lock);
    }
  }

  function submit(body) {
    exactFields(body, ['id', 'choice'], ['answer', 'version', 'option']);
    const rows = readDecisions(root).filter(({ id, state }) => id === body.id && state === 'pendiente');
    if (rows.length !== 1) throw new PanelError('La decisión no está pendiente o su identificador es ambiguo.');
    const decision = enrichDecision(root, rows[0]);
    const { version } = decision;
    if (body.version !== undefined && body.version !== version) {
      throw new PanelError('La petición cambió desde que se abrió. Revisa su pregunta y sugerencia actual.');
    }
    if (!['recomendacion', 'propuesta', 'respuesta'].includes(body.choice)) throw new PanelError('Elige una respuesta válida.');
    const option = body.choice === 'propuesta' ? decision.choices.find(candidate => candidate.id === body.option) : null;
    const answer = body.choice === 'recomendacion' ? decision.recommendation : option?.text ?? body.answer;
    if ((body.choice === 'propuesta' && !option) || typeof answer !== 'string' ||
        !answer.trim() || answer.length > 2000 || answer.includes('\0')) {
      throw new PanelError('Selecciona una propuesta vigente o introduce una respuesta de entre 1 y 2000 caracteres.');
    }
    const saved = load().find(item => item.id === body.id && item.version === version);
    if (saved && saved.answer !== answer) throw new PanelError('Ya hay una respuesta guardada para el siguiente punto seguro.');
    if (!saved) {
      mkdirSync(directory, { recursive: true });
      failures.delete(body.id);
      const response = { id: body.id, version, answer, created: Date.now() };
      atomicWrite(join(directory, randomUUID() + '.json'), JSON.stringify(response, null, 2) + '\n');
    }
    apply();
    if (failures.has(body.id)) throw new PanelError('La respuesta quedó guardada para aplicar. ' + failures.get(body.id));
    return readDecisions(root).some(({ id, state }) => id === body.id && state === 'pendiente')
      ? 'Respuesta guardada. Se registrará en el siguiente punto seguro de la tanda.'
      : 'Respuesta registrada y decisión marcada como resuelta.';
  }

  function snapshot() {
    const queued = load();
    return {
      status(entry) {
        const candidates = queued.filter(({ id }) => id === entry.id);
        if (entry.state !== 'pendiente' || !candidates.length) return { responseStatus: null };
        if (!candidates.some(({ version }) => version === entry.version)) return { responseStatus: 'conflict' };
        const responseError = failures.get(entry.id);
        return responseError ? { responseStatus: 'error', responseError } : { responseStatus: 'queued' };
      },
    };
  }

  return { apply, atCheckpoint: drain, submit, snapshot };
}
