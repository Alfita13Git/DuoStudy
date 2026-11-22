import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const moduleId = /^M\d{2}$/u;
const hashId = /^(?:[a-f0-9]{7,64})$/iu;
const states = new Set(['pendiente', 'en curso', 'hecho', 'parado']);
const testStates = new Set(['ok', 'fallo', 'sin ejecutar']);
const reviewStates = new Set(['no aplica', 'pendiente', 'OK', 'hallazgos']);
const dayMs = 86_400_000;

function readText(root, file) {
  try {
    return readFileSync(join(root, file), 'utf8').replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function plain(value) {
  return value
    .replace(/<br\s*\/?>/giu, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/[\x60*]/gu, '')
    .replace(/\\\|/gu, '|')
    .replace(/\s+/gu, ' ')
    .trim();
}

function fields(line) {
  const stripped = line.trim();
  if (!stripped.startsWith('|') || !stripped.endsWith('|')) return null;
  return stripped.slice(1, -1).split(/(?<!\\)\|/u).map(plain);
}

function tableRows(markdown, header) {
  if (markdown === null) return null;
  const lines = markdown.split('\n');
  const index = lines.findIndex((line) => fields(line)?.join('|') === header.join('|'));
  if (index < 0 || !fields(lines[index + 1] ?? '')?.every((cell) => /^:?-{3,}:?$/u.test(cell))) {
    return null;
  }
  const rows = [];
  for (const line of lines.slice(index + 2)) {
    const cells = fields(line);
    if (!cells) break;
    if (cells.length !== header.length) return null;
    rows.push(cells);
  }
  return rows;
}

function sections(markdown) {
  const result = [{ title: '', body: '' }];
  let fence = null;
  for (const line of (markdown ?? '').split('\n')) {
    const delimiter = line.match(/^\s*(\x60{3,}|~{3,})/u)?.[1];
    if (fence !== null) {
      if (delimiter?.[0] === fence[0] && delimiter.length >= fence.length) fence = null;
      continue;
    }
    if (delimiter) {
      fence = delimiter;
      continue;
    }
    const heading = line.match(/^## (.+?)\s*$/u);
    if (heading) result.push({ title: plain(heading[1]), body: '' });
    else if (!/^# /u.test(line)) result.at(-1).body += line + '\n';
  }
  return result;
}

function readModuleRows(roadmap) {
  return sections(roadmap).flatMap(({ title, body }) => {
    const rows = tableRows(body, ['Paso', 'Micro-módulo', 'Hecho cuando']);
    return (rows ?? []).filter(([id]) => moduleId.test(id))
      .map(([id, titleText, criterion]) => ({
        id, title: titleText || null, criterion: criterion || null,
        group: title.replace(/^\d+\.\s*/u, '') || null,
      }));
  });
}

function scopeIds(text, ids) {
  if (/\btodos\b/iu.test(text)) return new Set(ids);
  const scope = new Set();
  for (const match of text.matchAll(/\b(M\d{2})(?:\s*[-–—]\s*(M\d{2}))?\b/gu)) {
    if (match[2]) {
      for (const id of ids) {
        if (id >= match[1] && id <= match[2]) scope.add(id);
      }
    } else if (ids.has(match[1])) {
      scope.add(match[1]);
    }
  }
  return scope;
}

function readRun(root, id) {
  const raw = readText(root, 'docs/runs/' + id + '.json');
  if (raw === null) return null;
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!record || typeof record !== 'object') return null;
  return {
    fase: Number.isInteger(record.fase) && record.fase >= 1 && record.fase <= 5 ? record.fase : null,
    estado: states.has(record.estado) ? record.estado : null,
    motivo: typeof record.motivo === 'string' && record.motivo.trim() ? record.motivo.trim() : null,
    commit: typeof record.commit === 'string' && hashId.test(record.commit) ? record.commit : null,
    pruebas: testStates.has(record.pruebas) ? record.pruebas : null,
    revision: reviewStates.has(record.revision) ? record.revision : null,
    actualizado: typeof record.actualizado === 'string' && validDate(record.actualizado.slice(0, 10))
      && Number.isFinite(Date.parse(record.actualizado)) ? record.actualizado : null,
  };
}

function readHistory(root) {
  const log = execFileSync('git', [
    'log', '--no-color', '--no-show-signature', '--encoding=UTF-8', '--no-ext-diff',
    '--no-textconv', '--diff-merges=first-parent', '--numstat', '--shortstat',
    '--format=%x1e%H%x1f%h%x1f%aI%x1f%s',
  ], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
    maxBuffer: 32 * 1024 * 1024,
  });
  return log.split('\x1e').slice(1).map((entry) => {
    const [metadata, ...details] = entry.trimEnd().split(/\r?\n/u);
    const [hash, short, date, ...subjectParts] = metadata.split('\x1f');
    const shortstat = details.find((line) => /^ \d+ files? changed\b/u.test(line));
    const hasTextDiff = details.some((line) => /^\d+\t\d+\t/u.test(line));
    return {
      hash, short, subject: subjectParts.join('\x1f'), date,
      additions: shortstat && hasTextDiff ? Number(shortstat.match(/(\d+) insertions?\(\+\)/u)?.[1] ?? 0) : null,
      deletions: shortstat && hasTextDiff ? Number(shortstat.match(/(\d+) deletions?\(-\)/u)?.[1] ?? 0) : null,
      shared: false,
    };
  });
}

function resolveCommit(history, reference) {
  if (!reference || !hashId.test(reference)) return null;
  const candidates = history.filter(({ hash }) => hash.startsWith(reference.toLowerCase()));
  return candidates.length === 1 ? candidates[0] : null;
}

function gitModulePrefix(subject) {
  return subject.match(/^(M\d{2}(?:\s*[-–—]\s*M\d{2})?):\s/u)?.[1]
    ?? subject.match(/^[a-z]+\((M\d{2})\)!?:\s/iu)?.[1]
    ?? '';
}

function recordState(value) {
  if (/^(?:cerrad[oa]|aceptad[oa]|hecho)\b/iu.test(value ?? '')) return 'hecho';
  if (/^(?:pendiente|en curso|parad[oa]|bloquead[oa])\b/iu.test(value ?? '')) {
    if (/^pendiente/iu.test(value)) return 'pendiente';
    return /^en curso/iu.test(value) ? 'en curso' : 'parado';
  }
  return null;
}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date ?? '')) return null;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? date : null;
}

function dateFrom(text) {
  return validDate(text?.match(/\b\d{4}-\d{2}-\d{2}\b/u)?.[0]);
}

function paragraphs(markdown, limit) {
  return markdown
    .replace(/^### .*\n?/gmu, '\n')
    .replace(/^(?=\s*(?:[-+]\s+|\d+\.\s+|\|))/gmu, '\n')
    .split(/\n\s*\n/u)
    .map((block) => {
      const row = fields(block);
      if (row) {
        if (row.every((cell) => /^:?-{3,}:?$/u.test(cell))
          || /^(?:paso|comprobación|criterio)$/iu.test(row[0])) return '';
        return row.filter(Boolean).join(' — ');
      }
      return plain(block).replace(/^(?:[-+]\s+|\d+\.\s+)/u, '');
    })
    .filter(Boolean)
    .slice(0, limit);
}

function sectionSelection(items, patterns) {
  return patterns.map((pattern) => items.find(({ title }) => pattern.test(title))).find(Boolean);
}

function extractFiche(markdown, id) {
  const items = sections(markdown);
  const intro = plain(items[0].body);
  const explicitStart = intro.match(/(?:preparad[ao](?: antes de implementar)?\s*:|ficha del|autorización expresa del)\s*(\d{4}-\d{2}-\d{2})/iu);
  const recordedStart = explicitStart?.[1]
    ?? items.find(({ title }) => /^(?:preparación|autorización)\b|\bentrega inicial\b/iu.test(title) && dateFrom(title))?.title;
  const directAcceptance = intro.match(/\baceptad[oa].{0,90}?\bel\s+(\d{4}-\d{2}-\d{2})/iu)?.[1];
  const datedAcceptance = items.filter(({ title }) => /^(?:aceptaci[oó]n (?!.*\bprevia\b)|cierre de M\d{2})/iu.test(title))
    .map(({ title }) => dateFrom(title)).filter(Boolean);
  const rangeStart = dateFrom(recordedStart);
  const rangeEnd = validDate(directAcceptance) ?? datedAcceptance.at(-1) ?? null;
  const includes = sectionSelection(items, [/^resultado\b/iu, /^alcance\b/iu]);
  const verification = sectionSelection(items, [
    /^aceptaci[oó]n delegada\b/iu,
    /^verificaci[oó]n\b/iu,
    /^comprobaciones ejecutadas\b/iu,
    /^resultado y comprobaciones ejecutadas\b/iu,
    /^pruebas (?:ejecutadas|realizadas)\b/iu,
  ]);
  const evidence = verification
    ? paragraphs(verification.body.split(/^### Reproducción\b/mu)[0], Infinity)
      .filter((entry) => !/^para repetir\b/iu.test(entry))
    : [];
  const suites = evidence.filter((entry) =>
    /^(?:backend con|suite de backend|(?:pasaron|pasó) (?:el build|la suite|\d+ pruebas))\b/iu.test(entry));
  const dependencies = sectionSelection(items, [/^dependencias\b/iu]);
  const dependencyText = dependencies ? paragraphs(dependencies.body, 8)
    : paragraphs(markdown ? items.reduce((all, { body }) => all + '\n' + body, '') : '', Infinity)
      .flatMap((part) => part.split(/(?<=[.!?])\s+(?=[\p{Lu}«])/u))
      .filter((part) => /\b(?:punto de partida|reutiliz\w*|política de|identidad visual de|migraci[oó]n .*desde|aceptad[oa] y cerrad[oa]|tras aceptar|función de)\b/iu.test(part))
      .filter((part) => [...part.matchAll(/\bM\d{2}\b/gu)].some(([ref]) => ref < id))
      .slice(0, 4);
  return {
    includes: includes ? paragraphs(includes.body, 4) : [],
    verification: [...new Set([...suites, ...evidence])].slice(0, 8),
    dependencies: [...new Set(dependencyText)],
    start: rangeStart && rangeEnd && rangeStart > rangeEnd ? null : rangeStart,
    end: rangeEnd,
  };
}

function readReview(root, id, run, historicalReview, commits) {
  const markdown = readText(root, 'docs/reviews/' + id + '.md');
  const items = sections(markdown).reverse();
  const result = items.find(({ body }) => /^(?:OK|Hallazgos)$/.test(body.trimStart().split('\n', 1)[0].trim()));
  const range = result?.title.match(/([a-f0-9]{7,64})\.\.([a-f0-9]{7,64})/iu);
  const activeCommit = run?.commit;
  const current = !range || !activeCommit || activeCommit.startsWith(range[2]) || range[2].startsWith(activeCommit);
  if (result && current) {
    return {
      status: result.body.trimStart().startsWith('OK') ? 'OK' : 'hallazgos',
      text: result.body.trim(),
    };
  }
  const match = historicalReview?.match(/\bde [a-f0-9]{7,64}\.\.([a-f0-9]{7,64}):/iu)?.[1];
  const text = match && run?.revision === 'OK' && commits.some(({ hash }) => hash.startsWith(match))
    ? historicalReview : null;
  return run?.revision ? { status: run.revision, text } : null;
}

function readBatch(settings, modules) {
  const value = (label) => settings?.match(new RegExp('^' + label + ':\\s*([^\\n]+)', 'mu'))?.[1].trim() ?? null;
  const configuredLimit = value('Límite');
  const limitIndex = modules.findIndex(({ id }) => id === configuredLimit);
  const scope = limitIndex < 0 ? [] : modules.slice(0, limitIndex + 1);
  const reviewer = value('Revisor');
  const retryCount = value('Reintentos');
  const stopped = scope.find(({ run }) => run?.estado === 'parado');
  let state = null;
  if (stopped) state = 'parada';
  else if (scope.some(({ run }) => run?.estado === 'en curso')) state = 'en curso';
  else if (scope.length && scope.every(({ state: moduleState }) => moduleState === 'hecho')) state = 'completada';
  else if (scope.length && scope.every(({ state: moduleState }) => moduleState !== null)) state = 'pendiente';
  return {
    limit: limitIndex < 0 ? null : configuredLimit,
    reviewer: ['codex', 'claude', 'manual'].includes(reviewer) ? reviewer : null,
    retries: /^\d+$/u.test(retryCount ?? '') ? Number(retryCount) : null,
    state,
    reason: stopped ? stopped.run.motivo ?? null : null,
    blockedModule: stopped?.id ?? null,
  };
}

function readDecisionSources(root, ids, contextSections) {
  const decisionRows = tableRows(readText(root, 'docs/decisions.md'),
    ['ID', 'Decisión (texto literal)', 'Estado', 'Fecha', 'Módulo', 'Fuente']);
  const decisions = decisionRows?.map(([id, text, state, , target]) => ({
    id, text, state: state.toLowerCase(), scope: scopeIds(target, ids),
  })) ?? [];
  const contextDecisions = contextSections.find(({ title }) => title === 'Decisiones abiertas')?.body;
  const extra = paragraphs(contextDecisions ?? '', Infinity).flatMap((entry) => {
    const match = entry.match(/^([A-Z]\d{1,2}[a-z]?)\.\s+(.+)/u);
    return match ? [{ id: match[1], text: match[2], state: 'pendiente' }] : [];
  });
  const pending = decisions.filter(({ state }) => state === 'pendiente')
    .map(({ id, text, state }) => ({ id, text, state }));
  const stillOpen = extra.filter(({ id }) => !decisions.some((decision) => decision.id === id && decision.state !== 'pendiente'));
  const openDecisions = decisionRows !== null || contextDecisions !== undefined
    ? [...new Map([...pending, ...stillOpen].map((decision) => [decision.id, decision])).values()]
    : null;
  const queueRows = tableRows(readText(root, 'docs/cola-decisiones.md'),
    ['ID', 'Pregunta', 'Recomendación', 'Bloquea', 'Estado']);
  const queue = queueRows?.map(([id, question, recommendation, blocks, state]) => ({
    id, question, recommendation, blocks, state: state.toLowerCase(),
  })) ?? null;
  return { decisions, openDecisions, queue };
}

function readContextModules(section, ids) {
  const context = new Map();
  const rows = tableRows(section, ['Módulo', 'Estado', 'Commit']) ?? [];
  for (const [scope, state, commit] of rows) {
    const acceptedState = recordState(state) ?? (/^pendientes\b/iu.test(state) ? 'pendiente' : null);
    for (const id of scopeIds(scope, ids)) {
      context.set(id, { state: acceptedState, commit: hashId.test(commit) ? commit : null });
    }
  }
  return context;
}

export function readRoadmap(root) {
  const rows = readModuleRows(readText(root, 'roadmap.md'));
  const ids = new Set(rows.map(({ id }) => id));
  if (!rows.length || rows.length !== ids.size) throw new Error('roadmap.md no contiene una tabla de módulos única.');

  const contextSections = sections(readText(root, 'context.md'));
  const contextBody = contextSections.find(({ title }) => title === 'Estado de módulos')?.body ?? null;
  const historicalReview = paragraphs(contextBody ?? '', Infinity)
    .find((paragraph) => /^Segunda revisión de [0-9a-f]/iu.test(paragraph));
  const context = readContextModules(contextBody, ids);
  const history = readHistory(root);
  const { decisions, openDecisions, queue } = readDecisionSources(root, ids, contextSections);
  const declaredCommits = new Map();
  for (const commit of history) declaredCommits.set(commit.hash, scopeIds(gitModulePrefix(commit.subject), ids));

  const modules = rows.map((row) => {
    const { id } = row;
    const run = readRun(root, id);
    const historical = context.get(id);
    const markdown = readText(root, 'docs/modules/' + id + '.md');
    const fiche = extractFiche(markdown, id);
    const state = run?.estado ?? historical?.state ?? null;
    const committedRun = resolveCommit(history, run?.commit);
    const acceptedPhase = (run?.fase ?? 0) > 3;
    let accepted = null;
    if (state === 'hecho' || (acceptedPhase && committedRun)) accepted = true;
    else if (state !== null && !acceptedPhase) accepted = false;

    const anchored = committedRun ?? resolveCommit(history, historical?.commit);
    if (anchored) declaredCommits.get(anchored.hash).add(id);

    const moduleDecisions = decisions.filter(({ scope }) => scope.has(id))
      .map(({ id: decisionId, text, state: decisionState }) => ({ id: decisionId, text, state: decisionState }));
    for (const decision of queue ?? []) {
      if (scopeIds(decision.blocks, ids).has(id)) {
        moduleDecisions.push({ id: decision.id, text: decision.question, state: decision.state });
      }
    }

    return {
      ...row, state, accepted, run,
      ...fiche,
      end: accepted === true ? fiche.end : null,
      decisions: moduleDecisions,
    };
  });

  for (const commit of history) commit.shared = declaredCommits.get(commit.hash).size > 1;
  for (const module of modules) {
    module.commits = history.filter(({ hash }) => declaredCommits.get(hash).has(module.id))
      .map((commit) => commit.shared ? { ...commit, additions: null, deletions: null } : commit);
    module.review = readReview(root, module.id, module.run, historicalReview, module.commits);
  }

  const recordedActive = modules.filter(({ run }) => run?.estado === 'en curso');
  const contextActive = plain(contextSections.find(({ title }) => title === 'Módulo en curso')?.body ?? '');
  const contextCurrent = contextActive.match(/^M\d{2}\b/u)?.[0];
  const contextRun = modules.find(({ id }) => id === contextCurrent)?.run;
  let inProgress = null;
  if (recordedActive.length === 1) inProgress = recordedActive[0].id;
  if (recordedActive.length === 0) {
    if (/^ninguno\b/iu.test(contextActive)) inProgress = 'Ninguno';
    else if (ids.has(contextCurrent) && !['hecho', 'parado'].includes(contextRun?.estado)) inProgress = contextCurrent;
  }
  const accepted = modules.filter(({ accepted: value }) => value === true);
  const acceptedCount = modules.some(({ accepted: value }) => value === null) ? null : accepted.length;
  const dates = accepted.map(({ end }) => end).filter(Boolean).sort();
  const first = dates[0];
  const last = dates.at(-1);
  const hasRate = acceptedCount > 0 && dates.length === acceptedCount;
  const days = hasRate ? (Date.parse(last) - Date.parse(first)) / dayMs + 1 : null;

  return {
    modules, inProgress, acceptedCount, total: modules.length,
    rate: hasRate ? acceptedCount / days : null,
    ratePeriod: hasRate ? first + ' – ' + last + ' · ' + days + ' días naturales' : null,
    rateStart: hasRate ? first : null,
    rateEnd: hasRate ? last : null,
    historyHead: history[0]?.short ?? null,
    commits: history.slice(0, 8),
    batch: readBatch(readText(root, 'docs/tanda.md'), modules),
    openDecisions, queue,
  };
}
