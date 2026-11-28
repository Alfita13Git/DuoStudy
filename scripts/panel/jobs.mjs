import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite, PanelError } from './state.mjs';

const worker = fileURLToPath(new URL('./job-worker.mjs', import.meta.url));
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const startingGrace = 15_000;

export function jobFiles(logDir, uuid) {
  if (!uuidPattern.test(uuid ?? '')) throw new PanelError('Identificador de tanda inválido.');
  const stem = join(logDir, 'panel-' + uuid);
  return {
    activity: stem + '.actividad',
    quotaCheck: stem + '.revisar-cuota',
    stop: stem + '.stop',
    note: stem + '.fallo.txt',
    output: stem + '.salida.log',
    result: stem + '.resultado.json',
    worker: stem + '.trabajo.json',
  };
}

export function readJobJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export function executorLocked(logDir) {
  try {
    closeSync(openSync(join(logDir, 'tanda.lock'), 'r'));
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    if (['EBUSY', 'EACCES', 'EPERM'].includes(error.code)) return true;
    throw error;
  }
}

function workerAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function fileActivity(file) {
  return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
}

function tail(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const size = fstatSync(fd).size;
    const bytes = Buffer.alloc(Math.min(size, 4000));
    const count = readSync(fd, bytes, 0, bytes.length, size - bytes.length);
    return bytes.subarray(0, count).toString('utf8').trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const currentFile = logDir => join(logDir, 'panel-actual.json');

export function jobState(logDir, locked = executorLocked(logDir)) {
  const current = readJobJson(currentFile(logDir));
  if (!current) return null;
  const { uuid, id, created } = current;
  const files = jobFiles(logDir, uuid);
  const result = readJobJson(files.result);
  const processInfo = readJobJson(files.worker);
  const starting = !processInfo && Date.now() - created < startingGrace;
  const active = !result && (locked || starting || workerAlive(processInfo?.pid));
  const outputAt = fileActivity(files.output);
  const latest = Math.max(created ?? 0, outputAt, fileActivity(files.activity), fileActivity(files.result));
  const message = result?.mensaje || tail(files.output) || (active
    ? 'Tanda iniciada.' : 'La ejecución terminó sin registrar un resultado.');
  return {
    uuid, id, active, stopping: active && existsSync(files.stop),
    exitCode: active ? null : result?.exitCode ?? 1,
    status: result?.estado ?? (active ? (outputAt ? null : 'arrancando') : 'interrumpida'),
    report: result?.informe ?? null,
    lastActivityAt: latest ? new Date(latest).toISOString() : null,
    nextStep: result?.siguientePaso ??
      (active || result ? null : 'Pulsa Continuar para recuperar el último punto guardado.'),
    message,
  };
}

export function startJob(root, logDir, args, id = null, note = null) {
  const uuid = randomUUID();
  const files = jobFiles(logDir, uuid);
  mkdirSync(logDir, { recursive: true });
  if (note !== null) atomicWrite(files.note, note);
  atomicWrite(currentFile(logDir), JSON.stringify({ uuid, id, created: Date.now() }));
  const startFailure = error => atomicWrite(files.result, JSON.stringify({
    exitCode: 1, estado: 'error_arranque', mensaje: 'No se pudo iniciar el proceso local de la tanda: ' + error.message,
    siguientePaso: 'Revisa el acceso a Node.js y vuelve a pulsar Continuar.', informe: null,
  }));
  try {
    const child = spawn(process.execPath, [worker, uuid, ...args], {
      cwd: root, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.once('error', startFailure);
    child.unref();
  } catch (error) {
    startFailure(error);
    throw error;
  }
  return note === null ? 'Tanda iniciada.' : 'Registrando el fallo de navegador.';
}
