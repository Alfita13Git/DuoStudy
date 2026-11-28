import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { get } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { bookmarkHost, bookmarkOrigin, checkout, here, hostname, logDir, origin, port, root,
  windowsPowerShell } from './runtime.mjs';

const serverLog = join(logDir, 'panel-servidor.log');

function probePanel(url = origin, headers) {
  return new Promise(resolve => {
    const request = get(url + '/health', { headers, signal: AbortSignal.timeout(700) }, async response => {
      if (response.statusCode !== 200) {
        response.resume();
        return resolve('other');
      }
      try {
        let body = '';
        for await (const chunk of response) {
          body += chunk;
          if (body.length > 4096) return resolve('other');
        }
        const data = JSON.parse(body);
        resolve(data?.application === 'DuoStudy' && data.checkout === checkout ? 'ready' : 'other');
      } catch (error) {
        resolve(error instanceof SyntaxError ? 'other' : 'unavailable');
      }
    });
    request.once('error', error => resolve(error.code === 'ECONNREFUSED' ? 'offline' : 'unavailable'));
  });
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

function runWindowsPanel(...args) {
  return spawnSync(windowsPowerShell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', join(here, 'windows-panel.ps1'), ...args,
  ], { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 25_000 });
}

function startWindowsTask() {
  const result = runWindowsPanel('-NodePath', process.execPath, '-Checkout', checkout);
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

function openBrowser(url) {
  const command = "Start-Process -FilePath '" + url + "' -ErrorAction Stop";
  const result = spawnSync(windowsPowerShell ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    cwd: root, windowsHide: true, stdio: 'ignore',
  });
  if (result.status !== 0) throw new Error('No se pudo abrir el navegador. Usa ' + url + '.');
}

function installShortcut() {
  if (!windowsPowerShell) throw new Error('El acceso directo requiere Windows.');
  const result = runWindowsPanel('-InstallShortcut', '-NodePath', process.execPath);
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message;
    throw new Error('No se pudo crear el acceso a DuoStudy.' + (detail ? '\n' + detail : ''));
  }
  console.log(result.stdout.trim());
}

try {
  const mode = process.argv[2];
  if (mode === '--service') {
    await servePanel();
  } else if (mode === '--install-shortcut') {
    installShortcut();
  } else {
    await ensurePanel();
    // Chrome resolves .localhost internally. Check the exact Host over IPv4 first.
    const bookmark = windowsPowerShell && await probePanel('http://' + hostname, { host: bookmarkHost }) === 'ready';
    const url = (bookmark ? bookmarkOrigin : origin) + '/';
    if (mode === '--no-open') console.log(url);
    else if (mode !== '--app' || !windowsPowerShell || runWindowsPanel('-OpenApp', '-PanelUrl', url).status !== 0) {
      openBrowser(url);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
