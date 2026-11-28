import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkout, here, logDir, origin, root } from './runtime.mjs';

async function probePanel() {
  try {
    const response = await fetch(origin + '/health', { signal: AbortSignal.timeout(700), redirect: 'manual' });
    if (!response.ok) return 'other';
    const data = await response.json().catch(() => null);
    return data?.application === 'DuoStudy' && data.checkout === checkout ? 'ready' : 'other';
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return 'offline';
    throw new Error('El puerto del panel no respondió a la comprobación de inicio.');
  }
}

async function ensurePanel() {
  const first = await probePanel();
  if (first === 'ready') return;
  if (first === 'other') throw new Error('El puerto 4317 ya lo usa otro panel o proceso.');

  mkdirSync(logDir, { recursive: true });
  const fd = openSync(join(logDir, 'panel-servidor.log'), 'a');
  let child;
  try {
    child = spawn(process.execPath, [join(here, 'server.mjs')], {
      cwd: root, detached: true, stdio: ['ignore', fd, fd], windowsHide: true,
    });
  } finally {
    closeSync(fd);
  }
  let startError;
  child.once('error', error => { startError = error; });
  child.unref();
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await probePanel();
    if (status === 'ready') return;
    if (status === 'other') throw new Error('El puerto 4317 lo ocupó otro panel o proceso.');
    if (startError) throw startError;
    await delay(200);
  }
  throw new Error('El servidor no arrancó. Consulta scripts/auto/logs/panel-servidor.log.');
}

function openBrowser() {
  const command = "Start-Process -FilePath '" + origin + "/'";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    cwd: root, windowsHide: true, stdio: 'ignore',
  });
  if (result.status !== 0) throw new Error('No se pudo abrir el navegador. Usa ' + origin + '/.');
}

try {
  await ensurePanel();
  if (process.argv[2] === '--no-open') console.log(origin + '/');
  else openBrowser();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
