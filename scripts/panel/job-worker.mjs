import { spawn } from 'node:child_process';
import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { jobFiles, readJobJson } from './jobs.mjs';
import { atomicWrite } from './state.mjs';

// A detached Node process gives PowerShell a regular launch on Windows and keeps
// the executor independent of both the HTTP server and its console handles.
const [uuid, ...args] = process.argv.slice(2);
const root = process.cwd();
const files = jobFiles(join(root, 'scripts', 'auto', 'logs'), uuid);
atomicWrite(files.worker, JSON.stringify({ pid: process.pid }));

let child;
let failure;
let exitCode = 1;
try {
  const fd = openSync(files.output, 'a');
  try {
    child = spawn('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', 'scripts/auto/tanda.ps1', ...args], {
      cwd: root, env: { ...process.env, DUOSTUDY_PANEL_JOB: uuid },
      stdio: ['ignore', fd, fd], windowsHide: true,
    });
  } finally {
    closeSync(fd);
  }
  exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve(code || 1));
  });
} catch (error) {
  failure = error.message;
} finally {
  if (!readJobJson(files.result)) {
    atomicWrite(files.result, JSON.stringify({
      exitCode, estado: 'interrumpida',
      mensaje: failure ? 'No se pudo iniciar PowerShell: ' + failure
        : 'PowerShell terminó sin registrar el resultado de la tanda.',
      informe: null,
    }));
  }
  rmSync(files.stop, { force: true });
  rmSync(files.note, { force: true });
}
