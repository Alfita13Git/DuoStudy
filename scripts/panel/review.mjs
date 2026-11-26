import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const moduleId = /^M\d{2}$/u;
const commitId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const providers = new Set(['chatgpt', 'claude']);
const operatorPaths = new Set(['docs/tanda.md', 'docs/cola-decisiones.md', 'docs/decisions.md']);
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export function isReviewStop(run) {
  return ['revision_desacuerdo', 'hallazgos_persistentes'].includes(run?.parada_dura);
}

function readOptional(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function readJson(path) {
  const contents = readOptional(path);
  if (!contents) return null;
  try {
    return JSON.parse(contents.toString('utf8').replace(/^\uFEFF/u, ''));
  } catch {
    return null;
  }
}

function manualCorrectionFinal(root, id, run, journal) {
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  if (!commitId.test(journal.head ?? '') || head === journal.head) return run.commit;
  const range = journal.head + '..' + head;
  git(root, ['merge-base', '--is-ancestor', journal.head, head]);
  if (git(root, ['rev-list', '--merges', range]).trim()) throw new Error('El historial de la corrección contiene una fusión.');
  const scope = new Set(['docs/modules/' + id + '.md', ...(journal.scope ?? [])]);
  let final = run.commit;
  for (const commit of git(root, ['rev-list', '--reverse', range]).trim().split(/\r?\n/u)) {
    const paths = git(root, ['diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-z', '-r', commit])
      .split('\0').filter(Boolean);
    if (paths.every(path => operatorPaths.has(path))) continue;
    const title = git(root, ['show', '-s', '--format=%s', commit]);
    if (!title.startsWith(id + ': ') || paths.some(path => !scope.has(path))) {
      throw new Error('El commit ' + commit.slice(0, 12) + ' queda fuera de la corrección autorizada.');
    }
    final = commit;
  }
  return final;
}

function reviewTarget(root, id, run, settings) {
  if (typeof id !== 'string' || !moduleId.test(id) || settings.reviewer !== 'manual' || settings.autonomous === 'sí' ||
      !['pendiente', 'parado'].includes(run?.estado)) return null;

  const logs = join(root, 'scripts', 'auto', 'logs');
  const journal = readJson(join(logs, id + '-estado.json'));
  if (!commitId.test(journal?.base ?? '') || !commitId.test(run.commit ?? '')) return null;

  const first = run.fase === 4 && run.revision === 'pendiente';
  const again = run.fase === 5 && ['pendiente', 'hallazgos'].includes(run.revision) &&
    ['probada', 'con hallazgos'].includes(journal.correction) && !journal.verified;
  if (!first && !again) return null;

  let final = run.commit;
  let error = null;
  if (again && (journal.correction === 'con hallazgos' || run.parada_dura === 'revision_desacuerdo')) {
    try {
      final = manualCorrectionFinal(root, id, run, journal);
    } catch (cause) {
      error = cause.status ? 'La corrección manual no continúa desde el punto de control.' : cause.message;
    }
  }
  const folder = join(logs, id);
  const suffix = again ? '-verificacion' : '';
  const range = journal.base + '..' + final;
  const packet = join(folder, 'revision.md');
  const binding = join(folder, 'objetivo' + suffix + '.txt');
  const packetStat = statSync(packet, { throwIfNoEntry: false });
  const savedHash = journal.snapshot?.find(line => /^.{2} docs\/reviews\/M\d{2}\.md (?:[0-9a-f]{64}|-)$/iu.test(line))
    ?.split(' ').at(-1);
  return {
    id,
    stage: again ? 'verificacion' : 'initial',
    ready: !error && readOptional(binding)?.toString('utf8') === range && Boolean(packetStat?.isFile() && packetStat.size),
    error,
    base: journal.base,
    final,
    range,
    packet,
    binding,
    input: join(folder, 'resultado' + suffix + '.md'),
    archive: join(root, 'docs', 'reviews', id + '.md'),
    preserveArchive: again || run.parada_dura === 'revision_desacuerdo',
    previousHash: (journal.reviewHash || savedHash)?.toLowerCase(),
  };
}

function reportSection(range, body) {
  return Buffer.from('## Revisión de ' + range + '\n\n' + body + '\n');
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function archivedSection(archive, section, append, previousHash) {
  if (!archive) return false;
  if (!append || previousHash === '-') return archive.equals(section);
  if (!previousHash && archive.equals(section)) return true;
  const tail = Buffer.concat([Buffer.from('\n'), section]);
  const prefix = archive.subarray(0, archive.length - tail.length);
  return archive.subarray(-tail.length).equals(tail) && (!previousHash || hash(prefix) === previousHash);
}

function resultReady(target) {
  if (!target.ready) return false;
  const input = readOptional(target.input);
  if (!input) return false;
  try {
    const body = reviewBody(input.toString('utf8'));
    if (target.stage === 'verificacion' && !/^OK(?:\n|$)/u.test(body)) return false;
    return archivedSection(readOptional(target.archive), reportSection(target.range, body),
      target.preserveArchive, target.previousHash);
  } catch {
    return false;
  }
}

export function reviewTargets(root, runs, settings) {
  const targets = [];
  for (const [id, run] of Object.entries(runs)) {
    const target = reviewTarget(root, id, run, settings);
    if (target) targets.push({ id, stage: target.stage, ready: target.ready, resultReady: resultReady(target), error: target.error });
  }
  return targets;
}

function requireTarget(root, id, settings) {
  if (typeof id !== 'string' || !moduleId.test(id)) throw new Error('Indica un módulo válido.');
  const run = readJson(join(root, 'docs', 'runs', id + '.json'));
  const target = reviewTarget(root, id, run, settings);
  if (!target) throw new Error(id + ' carece de una revisión manual con rango disponible.');
  if (target.error) throw new Error(target.error);
  return target;
}

function assertCommits(root, target) {
  for (const commit of [target.base, target.final]) {
    let resolved;
    try {
      resolved = git(root, ['rev-parse', '--verify', '--end-of-options', commit + '^{commit}']).trim();
    } catch {
      throw new Error('El rango de revisión de ' + target.id + ' ya no está disponible.');
    }
    if (resolved !== commit) throw new Error('El rango de revisión de ' + target.id + ' no identifica commits.');
  }
}

function writeAtomic(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, bytes);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function discardStaleResult(target, previousRange) {
  const input = readOptional(target.input);
  if (!input) return;
  const archive = target.preserveArchive && readOptional(target.archive);
  if (previousRange && archive && target.previousHash) {
    const tail = Buffer.concat([Buffer.from('\n'), reportSection(previousRange, input.toString('utf8').trim())]);
    const prefix = archive.subarray(0, archive.length - tail.length);
    if (archive.subarray(-tail.length).equals(tail) && hash(prefix) === target.previousHash) {
      writeAtomic(target.archive, prefix);
    }
  }
  rmSync(target.input, { force: true });
}

export async function prepareReview(root, id, settings) {
  if (!providers.has(settings.reviewChat)) throw new Error('El chat de revisión debe ser chatgpt o claude.');
  const target = requireTarget(root, id, settings);
  assertCommits(root, target);
  mkdirSync(dirname(target.packet), { recursive: true });
  const pending = target.packet + '.' + randomUUID() + '.tmp';
  try {
    const args = ['-NoProfile', '-NonInteractive', '-File', join(root, 'scripts', 'panel', 'review.ps1'),
      '-Modulo', target.id, '-Base', target.base, '-Final', target.final,
      '-Chat', settings.reviewChat, '-OutputPath', pending];
    try {
      await runFile('pwsh', args, { cwd: root, timeout: 30_000, windowsHide: true });
    } catch (error) {
      const detail = typeof error.stderr === 'string' ? error.stderr.trim() : '';
      throw new Error('No se pudo preparar la revisión de ' + id + '. ' + (detail || error.message));
    }
    const previousRange = readOptional(target.binding)?.toString('utf8');
    if (previousRange !== target.range) discardStaleResult(target, previousRange);
    else if (target.preserveArchive && target.previousHash && !resultReady(target)) {
      const archive = readOptional(target.archive);
      if (archive && hash(archive) === target.previousHash) rmSync(target.input, { force: true });
    }
    renameSync(pending, target.packet);
    writeAtomic(target.binding, target.range);
  } finally {
    rmSync(pending, { force: true });
  }
  return 'Revisión de ' + id + ' copiada al portapapeles. Pégala en el chat que se abrió.';
}

function reviewBody(input) {
  if (typeof input !== 'string' || input.length > 65_536 || input.includes('\0')) {
    throw new Error('El resultado debe ser texto de hasta 65 536 caracteres.');
  }
  const body = input.replace(/\r\n?/gu, '\n').trim();
  const [heading, ...lines] = body.split('\n');
  const findings = lines.flatMap((line) => {
    const match = line.match(/^\s*(\d+)[.)]\s+\S/u);
    return match ? [match[1]] : [];
  });
  const validFindings = findings.length >= 1 && findings.length <= 3 &&
    findings.every((number, index) => number === String(index + 1));
  if (!(heading === 'OK' && !findings.length) && !(heading === 'Hallazgos' && validFindings)) {
    throw new Error('Escribe OK o Hallazgos en la primera línea. Enumera entre uno y tres hallazgos.');
  }
  return body;
}

export function saveReview(root, id, result, settings) {
  const body = reviewBody(result);
  const target = requireTarget(root, id, settings);
  if (!target.ready) throw new Error('Prepara primero la revisión del rango actual.');
  assertCommits(root, target);

  const previousInput = readOptional(target.input);
  if (previousInput && previousInput.toString('utf8').replace(/\r\n?/gu, '\n').trim() !== body) {
    throw new Error('Este rango ya tiene un resultado guardado. Reanuda la tanda para procesarlo.');
  }
  const previousReport = readOptional(target.archive);
  const section = reportSection(target.range, body);
  const alreadyArchived = archivedSection(previousReport, section, target.preserveArchive, target.previousHash);
  if (!alreadyArchived && target.preserveArchive && previousReport && target.previousHash &&
      hash(previousReport) !== target.previousHash) {
    throw new Error('La revisión anterior cambió desde el punto de control. Comprueba el archivo de revisión.');
  }
  const archive = alreadyArchived ? previousReport :
    target.preserveArchive && previousReport
      ? Buffer.concat([previousReport, Buffer.from('\n'), section])
      : section;
  if (!alreadyArchived) writeAtomic(target.archive, archive);
  if (!previousInput) {
    try {
      writeAtomic(target.input, body + '\n');
    } catch (error) {
      if (!alreadyArchived) {
        if (previousReport) writeAtomic(target.archive, previousReport);
        else rmSync(target.archive, { force: true });
      }
      throw error;
    }
  }
  return 'Resultado de ' + id + ' guardado.' + (target.stage === 'verificacion' && !resultReady(target)
    ? ' Corrige los hallazgos y prepara una revisión del nuevo commit.' : ' La tanda está lista para reanudar.');
}
