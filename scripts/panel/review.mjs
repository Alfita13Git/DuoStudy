import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const moduleId = /^M\d{2}$/u;
const commitId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const providers = new Set(['chatgpt', 'claude']);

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

function reviewTarget(root, id, run, settings) {
  if (typeof id !== 'string' || !moduleId.test(id) || settings.reviewer !== 'manual' ||
      !['pendiente', 'parado'].includes(run?.estado)) return null;

  const logs = join(root, 'scripts', 'auto', 'logs');
  const journal = readJson(join(logs, id + '-estado.json'));
  if (!commitId.test(journal?.base ?? '') || !commitId.test(run.commit ?? '')) return null;

  const first = run.fase === 4 && run.revision === 'pendiente';
  const again = run.fase === 5 && ['pendiente', 'hallazgos'].includes(run.revision) &&
    ['probada', 'con hallazgos'].includes(journal.correction) && !journal.verified;
  if (!first && !again) return null;

  const folder = join(logs, id);
  const suffix = again ? '-verificacion' : '';
  const range = journal.base + '..' + run.commit;
  const packet = join(folder, 'revision.md');
  const binding = join(folder, 'objetivo' + suffix + '.txt');
  const packetStat = statSync(packet, { throwIfNoEntry: false });
  return {
    id,
    stage: again ? 'verificacion' : 'initial',
    ready: readOptional(binding)?.toString('utf8') === range && Boolean(packetStat?.isFile() && packetStat.size),
    base: journal.base,
    final: run.commit,
    range,
    packet,
    binding,
    input: join(folder, 'resultado' + suffix + '.md'),
    archive: join(root, 'docs', 'reviews', id + '.md'),
  };
}

export function reviewTargets(root, runs, settings) {
  const targets = [];
  for (const [id, run] of Object.entries(runs)) {
    const target = reviewTarget(root, id, run, settings);
    if (target) targets.push({ id, stage: target.stage, ready: target.ready });
  }
  return targets;
}

function requireTarget(root, id, settings) {
  if (typeof id !== 'string' || !moduleId.test(id)) throw new Error('Indica un módulo válido.');
  const run = readJson(join(root, 'docs', 'runs', id + '.json'));
  const target = reviewTarget(root, id, run, settings);
  if (!target) throw new Error(id + ' carece de una revisión manual con rango disponible.');
  return target;
}

function assertCommits(root, target) {
  for (const commit of [target.base, target.final]) {
    let resolved;
    try {
      resolved = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', commit + '^{commit}'],
        { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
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
    const sameRange = readOptional(target.binding)?.toString('utf8') === target.range;
    if (!sameRange) rmSync(target.input, { force: true });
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
  const section = Buffer.from('## Revisión de ' + target.range + '\n\n' + body + '\n');
  const alreadyArchived = target.stage === 'verificacion'
    ? previousReport?.subarray(-section.length).equals(section)
    : previousReport?.equals(section);
  const archive = alreadyArchived ? previousReport :
    target.stage === 'verificacion' && previousReport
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
  return 'Resultado de ' + id + ' guardado. La tanda está lista para reanudar.';
}
