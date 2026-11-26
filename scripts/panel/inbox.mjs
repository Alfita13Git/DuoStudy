import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

function moduleDetails(root, id, criterion) {
  const fiche = optionalText(join(root, 'docs', 'modules', id + '.md'));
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

function affectedModules(scope, modules) {
  if (/\btodos\b/iu.test(scope)) return modules.map(({ id }) => id);
  const targets = [...scope.matchAll(/\b(M\d{2})(?:\s*[-–—]\s*(M\d{2}))?\b/gu)];
  return modules.filter(({ id }) => targets.some(([, start, end = start]) => id >= start && id <= end))
    .map(({ id }) => id);
}

function decisionVersion({ id, question, recommendation, blocks }) {
  return createHash('sha256').update(JSON.stringify([id, question, recommendation, blocks])).digest('hex');
}

function readReferences(root, modules, decisions) {
  const rows = tableRows(optionalText(join(root, 'docs', 'decisions.md')), ledgerFields) ?? [];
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
  const enriched = modules.map(module => ({ ...module, ...moduleDetails(root, module.id, criteria.get(module.id) ?? null) }));
  const byId = new Map(enriched.map(module => [module.id, module]));
  const decisions = readDecisions(root).map(entry => ({
    ...entry, affected: affectedModules(entry.blocks, enriched), version: decisionVersion(entry),
  })).map(entry => ({ ...entry, ...responses.status(entry) }));
  const pending = [...rawPending];
  for (const [id, run] of Object.entries(runs)) {
    if (run.estado !== 'parado' || !run.motivo || pending.some(entry => entry.module === id) ||
        /^(?:Límite de fases|Parada solicitada desde el panel)/iu.test(run.motivo)) continue;
    pending.push({ id: 'run-' + id, module: id, phase: run.fase, reason: run.motivo, action: legacyAction(run.motivo), legacy: true });
  }
  return {
    modules: enriched,
    decisions,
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
    openDecisions: readReferences(root, enriched, decisions),
  };
}

export function createDecisionResponses(root, logDir, batchActive) {
  const path = join(logDir, 'panel-respuestas.json');
  const failures = new Map();
  const load = () => JSON.parse(optionalText(path) ?? '[]');
  const write = (entries) => atomicWrite(path, JSON.stringify(entries, null, 2) + '\n');

  function apply() {
    if (batchActive()) return;
    const queued = load();
    if (!queued.length) return;

    // Windows rejects PowerShell's exclusive open while this file handle is held.
    let lock;
    try {
      lock = openSync(join(logDir, 'tanda.lock'), 'a');
    } catch (error) {
      if (busyCodes.has(error.code)) return;
      throw error;
    }
    try {
      const entries = [];
      for (const response of queued) {
        const rows = readDecisions(root).filter(({ id }) => id === response.id);
        if (rows.length === 1 && rows[0].state === 'resuelta') {
          failures.delete(response.id);
          continue;
        }
        const decision = rows.length === 1 ? rows[0] : null;
        if (decision?.state === 'pendiente' && decisionVersion(decision) === response.version) {
          try {
            resolveDecision(root, { id: response.id, choice: 'respuesta', answer: response.answer });
            failures.delete(response.id);
            continue;
          } catch (error) {
            failures.set(response.id, error.message);
          }
        }
        entries.push(response);
      }
      if (entries.length !== queued.length) write(entries);
    } finally {
      closeSync(lock);
    }
  }

  function submit(body) {
    exactFields(body, ['id', 'choice'], ['answer', 'version']);
    const rows = readDecisions(root).filter(({ id, state }) => id === body.id && state === 'pendiente');
    if (rows.length !== 1) throw new PanelError('La decisión no está pendiente o su identificador es ambiguo.');
    const decision = rows[0];
    const version = decisionVersion(decision);
    if (body.version !== undefined && body.version !== version) {
      throw new PanelError('La petición cambió desde que se abrió. Revisa su pregunta y sugerencia actual.');
    }
    if (!['recomendacion', 'respuesta'].includes(body.choice)) throw new PanelError('Elige una respuesta válida.');
    const answer = body.choice === 'recomendacion' ? decision.recommendation : body.answer;
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 2000 || answer.includes('\0')) {
      throw new PanelError('Introduce una respuesta de entre 1 y 2000 caracteres.');
    }

    mkdirSync(logDir, { recursive: true });
    failures.delete(body.id);
    write([...load().filter(({ id }) => id !== body.id), { id: body.id, version, answer }]);
    apply();
    if (failures.has(body.id)) throw new PanelError('La respuesta quedó guardada para aplicar. ' + failures.get(body.id));
    return load().some(({ id }) => id === body.id)
      ? 'Respuesta guardada. Se registrará cuando la tanda se detenga o finalice.'
      : 'Respuesta registrada y decisión marcada como resuelta.';
  }

  function snapshot() {
    const queued = new Map(load().map(entry => [entry.id, entry]));
    return {
      status(entry) {
        const response = queued.get(entry.id);
        if (entry.state !== 'pendiente' || !response) return { responseStatus: null };
        if (response.version !== entry.version) return { responseStatus: 'conflict' };
        const responseError = failures.get(entry.id);
        return responseError ? { responseStatus: 'error', responseError } : { responseStatus: 'queued' };
      },
    };
  }

  return { apply, submit, snapshot };
}
