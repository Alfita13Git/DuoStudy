import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readModuleRows, tableRows } from '../roadmap/data.mjs';
import { phaseIds, reasoningEfforts, solModelPattern } from './models.mjs';

const settingsFile = 'docs/tanda.md';
const closingPolicyTitle = 'Política de cierre';
const queueFile = 'docs/cola-decisiones.md';
const ledgerFile = 'docs/decisions.md';
const pendingFile = 'docs/pendientes.md';
const ledgerFields = ['ID', 'Decisión (texto literal)', 'Estado', 'Fecha', 'Módulo', 'Fuente'];
const pendingFields = ['ID', 'Módulo', 'Fase', 'Motivo', 'Acción', 'Estado'];
const settingKeys = [
  ['limit', 'Límite'], ['reviewer', 'Revisor'], ['retries', 'Reintentos'], ['model', 'Modelo'],
  ['reasoningEffort', 'Esfuerzo'],
  ['uiAcceptance', 'Aceptación UI'], ['reviewPaths', 'Rutas con revisión'],
  ['notice', 'Aviso'], ['reviewChat', 'Chat de revisión'], ['autonomous', 'Autónomo'],
];
const phaseFields = phaseIds.flatMap(phase => [
  [phase, 'model', 'Modelo fase ' + phase],
  [phase, 'reasoningEffort', 'Esfuerzo fase ' + phase],
]);
const queueHeader = '| ID | Pregunta | Recomendación | Bloquea | Estado |';
const ledgerHeader = '| ID | Decisión (texto literal) | Estado | Fecha | Módulo | Fuente |';

export class PanelError extends Error {}

export function exactFields(data, required, optional = []) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      required.some((key) => !Object.hasOwn(data, key)) ||
      Object.keys(data).some((key) => !required.includes(key) && !optional.includes(key))) {
    throw new PanelError('Campos de la acción inválidos.');
  }
}

const read = (root, path) => readFileSync(join(root, path), 'utf8');
const fileNewline = (text) => text.includes('\r\n') ? '\r\n' : '\n';

export function atomicWrite(path, text) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function readModules(root) {
  const modules = readModuleRows(read(root, 'roadmap.md'));
  if (!modules.length || new Set(modules.map(({ id }) => id)).size !== modules.length) {
    throw new PanelError('El roadmap contiene módulos ausentes o duplicados.');
  }
  return modules.map(({ id, title }) => ({ id, title }));
}

function parseSettings(root, includeInheritedProfiles) {
  const defaults = {
    uiAcceptance: 'manual', notice: 'no', reviewChat: 'chatgpt', reasoningEffort: 'default', autonomous: 'no',
  };
  const keys = new Map(settingKeys.map(([key, title]) => [title, key]));
  const phaseKeys = new Map(phaseFields.map(([phase, key, title]) => [title, [phase, key]]));
  const profiles = Object.fromEntries(phaseIds.map(phase => [phase, {}]));
  const visited = new Set();
  for (const line of read(root, settingsFile).replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const match = /^([^:]+):\s*(.*?)\s*$/u.exec(line);
    const title = match?.[1].trim();
    const key = keys.get(title);
    const profile = phaseKeys.get(title);
    if ((!key && !profile && title !== closingPolicyTitle) || visited.has(title)) {
      throw new PanelError('Campo desconocido o repetido en docs/tanda.md.');
    }
    visited.add(title);
    if (title === closingPolicyTitle) continue;
    if (profile) {
      const [phase, field] = profile;
      profiles[phase][field] = match[2];
    } else {
      defaults[key] = key === 'retries' && /^[0-3]$/u.test(match[2]) ? Number(match[2]) : match[2];
    }
  }
  defaults.phaseProfiles = includeInheritedProfiles ? Object.fromEntries(phaseIds.map(phase => [phase, {
    model: profiles[phase].model ?? defaults.model,
    reasoningEffort: profiles[phase].reasoningEffort ?? defaults.reasoningEffort,
  }])) : profiles;
  return defaults;
}

export function readSettings(root) {
  return parseSettings(root, true);
}

function validateModelProfile(profile, known, catalog, saved, label, allowAuto) {
  const { model, reasoningEffort } = profile;
  if (typeof model !== 'string' || (!solModelPattern.test(model) && !(allowAuto && model === 'auto'))) {
    throw new PanelError(label + ' requiere un modelo Sol de Codex.');
  }
  const automatic = allowAuto && reasoningEffort === 'auto';
  if (reasoningEffort !== 'default' && !automatic && !reasoningEfforts.includes(reasoningEffort)) {
    throw new PanelError(label + ' tiene un esfuerzo de razonamiento inválido.');
  }
  if (model === saved.model && reasoningEffort === saved.reasoningEffort) return;
  if (model === 'auto' && (automatic || reasoningEffort === 'default')) return;
  if (!known) throw new PanelError(catalog.error ?? label + ' requiere un modelo del catálogo actual.');
  if (reasoningEffort !== 'default' && !automatic && !known.efforts.includes(reasoningEffort)) {
    throw new PanelError(label + ' no admite ese esfuerzo de razonamiento.');
  }
}

function validateSettings(config, modules, catalog, saved) {
  exactFields(config, settingKeys.map(([key]) => key), ['phaseProfiles']);
  if (!modules.some(({ id }) => id === config.limit)) throw new PanelError('Límite debe ser un módulo del roadmap.');
  if (!['codex', 'claude', 'manual'].includes(config.reviewer)) throw new PanelError('Revisor inválido.');
  if (!Number.isInteger(config.retries) || config.retries < 0 || config.retries > 3) {
    throw new PanelError('Reintentos debe ser un entero entre 0 y 3.');
  }
  const modelFor = id => catalog.models.find(model => model.id === id);
  validateModelProfile(config, modelFor(config.model), catalog, saved, 'Modelo base', false);
  const phaseProfiles = config.phaseProfiles === undefined ? saved.phaseProfiles : config.phaseProfiles;
  exactFields(phaseProfiles, phaseIds);
  for (const phase of phaseIds) {
    const profile = phaseProfiles[phase];
    exactFields(profile, ['model', 'reasoningEffort']);
    const id = profile.model === 'auto' ? catalog.recommendations?.[phase]?.model : profile.model;
    validateModelProfile(profile, modelFor(id), catalog, saved.phaseProfiles[phase], 'Fase ' + phase, true);
  }
  if (!['manual', 'delegada', 'automática'].includes(config.uiAcceptance)) throw new PanelError('Aceptación UI inválida.');
  if (!['sí', 'no'].includes(config.autonomous)) throw new PanelError('Autónomo debe ser «sí» o «no».');
  if (!['sí', 'no'].includes(config.notice)) throw new PanelError('Aviso debe ser «sí» o «no».');
  if (!['chatgpt', 'claude'].includes(config.reviewChat)) throw new PanelError('Chat de revisión inválido.');
  if (typeof config.reviewPaths !== 'string' || config.reviewPaths.length > 4096) {
    throw new PanelError('Rutas con revisión debe ser una lista de patrones relativos.');
  }
  const paths = config.reviewPaths.split(',').map((path) => path.trim().replaceAll('\\', '/'));
  for (const path of paths) {
    if (!/^[A-Za-z0-9._*? -][A-Za-z0-9._*? /-]*$/u.test(path) || path.split('/').includes('..')) {
      throw new PanelError('Rutas con revisión debe contener patrones relativos separados por comas (* y ?).');
    }
  }
  return { paths: paths.join(', '), phaseProfiles };
}

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export function saveSettings(root, config, modules, catalog) {
  const { paths, phaseProfiles } = validateSettings(config, modules, catalog, readSettings(root));
  const file = join(root, settingsFile);
  const old = read(root, settingsFile);
  const newline = fileNewline(old);
  const base = settingKeys.map(([key, title]) => title + ': ' + (key === 'reviewPaths' ? paths : config[key]));
  const configured = config.phaseProfiles === undefined ? parseSettings(root, false).phaseProfiles : phaseProfiles;
  const phases = phaseFields.filter(([phase, key]) => Object.hasOwn(configured[phase], key))
    .map(([phase, key, title]) => title + ': ' + configured[phase][key]);
  const policy = old.split(/\r?\n/u).find(line => line.startsWith(closingPolicyTitle + ':'));
  const text = [...base, ...phases, ...(policy ? [policy] : [])].join(newline) + newline;
  if (text === old && !git(root, ['diff', 'HEAD', '--name-only', '--', settingsFile]).trim()) return 'Los ajustes ya están guardados.';
  if (git(root, ['diff', '--cached', '--name-only', '--', settingsFile]).trim()) {
    throw new PanelError('docs/tanda.md tiene cambios preparados en el índice. Resuélvelos antes de guardar.');
  }
  atomicWrite(file, text);
  try {
    if (git(root, ['diff', 'HEAD', '--name-only', '--', settingsFile]).trim()) {
      git(root, ['commit', '--only', '-m', 'Docs: configurar tanda', '--', settingsFile]);
    }
  } catch (error) {
    atomicWrite(file, old);
    throw new PanelError('No se pudo registrar el commit local de ajustes. ' + (error.stderr?.trim() || error.message));
  }
  return 'Ajustes guardados en un commit local.';
}

export function readRuns(root, modules) {
  const runs = {};
  for (const { id } of modules) {
    const file = join(root, 'docs/runs', id + '.json');
    if (!existsSync(file)) continue;
    try {
      const value = JSON.parse(readFileSync(file, 'utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      runs[id] = value;
    } catch {
      throw new PanelError('Registro de ejecución inválido para ' + id + '.');
    }
  }
  return runs;
}

function getQueue(root) {
  const text = read(root, queueFile);
  const lines = text.split(/\r?\n/u);
  const header = lines.indexOf(queueHeader);
  if (header < 0) throw new PanelError('No se encontró la tabla de decisiones.');
  const rows = [];
  for (let index = header + 2; index < lines.length && lines[index].trim().startsWith('|'); index++) {
    const line = lines[index].trim();
    const parts = line.slice(1, -1).split(/(?<!\\)\|/u);
    if (!line.endsWith('|') || parts.length !== 5) throw new PanelError('Fila inválida en la cola de decisiones.');
    const [id, question, recommendation, blocks, state] = parts.map((cell) => cell.trim().replaceAll('\\|', '|'));
    rows.push({ index, parts, entry: { id, question, recommendation, blocks, state: state.toLowerCase() } });
  }
  return { text, lines, rows };
}

export function readDecisions(root) {
  return getQueue(root).rows.map(({ entry }) => entry);
}

export function readFlowDecisions(root) {
  const rows = tableRows(read(root, ledgerFile), ledgerFields);
  if (!rows) throw new PanelError('Tabla inválida en ' + ledgerFile + '.');
  return rows.filter(([, , state]) => ['provisional (auto)', 'técnica (auto)'].includes(state.toLowerCase()))
    .map(([id, text, , date, module, source]) => ({ id, text, date, module, source }));
}

export function readPending(root) {
  if (!existsSync(join(root, pendingFile))) return [];
  const rows = tableRows(read(root, pendingFile), pendingFields);
  if (!rows) throw new PanelError('Tabla inválida en ' + pendingFile + '.');
  return rows.filter(([, , , , , state]) => state.toLowerCase() === 'pendiente')
    .map(([id, module, phase, reason, action]) => ({ id, module, phase, reason, action }));
}

function ledgerCell(text) {
  return text.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\r?\n/gu, '<br>');
}

export function resolveDecision(root, body) {
  exactFields(body, ['id', 'choice'], ['answer']);
  const queue = getQueue(root);
  const rows = queue.rows.filter(({ entry }) => entry.id === body.id && entry.state === 'pendiente');
  if (rows.length !== 1) throw new PanelError('La decisión no está pendiente o su identificador es ambiguo.');
  const { index, parts, entry } = rows[0];
  if (!['recomendacion', 'respuesta'].includes(body.choice)) throw new PanelError('Elige una respuesta válida.');
  const answer = body.choice === 'recomendacion' ? entry.recommendation : body.answer;
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 2000 || /\u0000/u.test(answer)) {
    throw new PanelError('Introduce una respuesta de entre 1 y 2000 caracteres.');
  }
  const ledger = read(root, ledgerFile);
  const ledgerLines = ledger.split(/\r?\n/u);
  const header = ledgerLines.indexOf(ledgerHeader);
  if (header < 0) throw new PanelError('No se encontró la tabla del registro de decisiones.');
  let end = header + 2;
  while (ledgerLines[end]?.trim().startsWith('|')) end++;
  const date = new Intl.DateTimeFormat('sv-SE').format(new Date());
  const row = '| ' + [entry.id, ledgerCell(answer), 'acordado', date, ledgerCell(entry.blocks), 'literal · panel local'].join(' | ') + ' |';
  if (!ledgerLines.includes(row)) ledgerLines.splice(end, 0, row);
  parts[4] = ' resuelta ';
  queue.lines[index] = '|' + parts.join('|') + '|';
  atomicWrite(join(root, ledgerFile), ledgerLines.join(fileNewline(ledger)));
  try {
    atomicWrite(join(root, queueFile), queue.lines.join(fileNewline(queue.text)));
  } catch (error) {
    atomicWrite(join(root, ledgerFile), ledger);
    throw error;
  }
  return 'Respuesta registrada y decisión marcada como resuelta.';
}
