import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkout, here, logDir, origin, port, root, windowsPowerShell } from './runtime.mjs';

const serverLog = join(logDir, 'panel-servidor.log');

async function probePanel() {
  try {
    const response = await fetch(origin + '/health', { signal: AbortSignal.timeout(700), redirect: 'manual' });
    if (!response.ok) return 'other';
    const data = await response.json().catch(() => null);
    return data?.application === 'DuoStudy' && data.checkout === checkout ? 'ready' : 'other';
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'offline' : 'unavailable';
  }
}

function spawnPanel(detached = false) {
  mkdirSync(logDir, { recursive: true });
  const fd = openSync(serverLog, 'a');
  try {
    return spawn(process.execPath, [join(here, 'server.mjs')], {
      cwd: root, detached, stdio: ['ignore', fd, fd], windowsHide: true,
    });
  } finally {
    closeSync(fd);
  }
}

async function servePanel() {
  mkdirSync(logDir, { recursive: true });
  const log = message => appendFileSync(serverLog, new Date().toISOString() + ' ' + message + '\n');
  log('Supervisor del panel iniciado (PID ' + process.pid + ').');
  let child;
  // Task Scheduler can stop its PowerShell process without stopping descendants.
  // Release the HTTP port in that case without touching a detached batch worker.
  const taskPid = process.ppid;
  setInterval(() => {
    try {
      process.kill(taskPid, 0);
    } catch (error) {
      if (error.code !== 'ESRCH') return;
      child?.kill();
      process.exit(0);
    }
  }, 2_000).unref();
  for (;;) {
    if (await probePanel() === 'offline') {
      child = spawnPanel();
      const result = await new Promise(resolve => {
        child.once('error', error => resolve(error.message));
        child.once('exit', (code, signal) => resolve(signal ?? code));
      });
      child = undefined;
      log('Servidor del panel detenido (' + result + '). Se volverá a comprobar el puerto.');
    }
    await delay(5_000);
  }
}

function startWindowsTask() {
  const result = spawnSync(windowsPowerShell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', join(here, 'windows-panel.ps1'), '-NodePath', process.execPath, '-Checkout', checkout,
  ], { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 25_000 });
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message;
    throw new Error('No se pudo preparar el inicio de sesión del panel en Windows.' + (detail ? '\n' + detail : ''));
  }
}

async function ensurePanel() {
  const first = await probePanel();
  if (first === 'other') throw new Error('El puerto ' + port + ' ya lo usa otro panel o proceso.');

  let startError;
  if (windowsPowerShell) {
    startWindowsTask();
  } else if (first === 'offline') {
    const child = spawnPanel(true);
    child.once('error', error => { startError = error; });
    child.unref();
  }
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const status = await probePanel();
    if (status === 'ready') return;
    if (status === 'other') throw new Error('El puerto ' + port + ' lo ocupó otro panel o proceso.');
    if (startError) throw startError;
    await delay(200);
  }
  throw new Error('El servidor no respondió. Consulta scripts/auto/logs/panel-servidor.log.');
}

function openBrowser() {
  const command = "Start-Process -FilePath '" + origin + "/'";
  const result = spawnSync(windowsPowerShell ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    cwd: root, windowsHide: true, stdio: 'ignore',
  });
  if (result.status !== 0) throw new Error('No se pudo abrir el navegador. Usa ' + origin + '/.');
}

try {
  if (process.argv[2] === '--service') {
    await servePanel();
  } else {
    await ensurePanel();
    if (process.argv[2] === '--no-open') console.log(origin + '/');
    else openBrowser();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
