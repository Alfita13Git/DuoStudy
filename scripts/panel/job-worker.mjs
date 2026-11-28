import { spawn } from 'node:child_process';
import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { jobFiles, readJobJson } from './jobs.mjs';
import { resolvePowerShell7 } from './powershell.mjs';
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
    child = spawn(resolvePowerShell7(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', 'scripts/auto/tanda.ps1', ...args], {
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
  failure = error;
} finally {
  if (!readJobJson(files.result)) {
    const result = failure ? {
      exitCode, estado: 'error_arranque', informe: null,
      mensaje: 'No se pudo iniciar el ejecutor: ' + failure.message,
      siguientePaso: failure.code === 'ENOENT'
        ? 'Comprueba que PowerShell 7 (pwsh) está disponible y vuelve a pulsar Continuar.'
        : 'Consulta los registros en scripts/auto/logs, corrige el fallo y vuelve a pulsar Continuar.',
    } : {
      exitCode, estado: 'interrumpida', informe: null,
      mensaje: 'PowerShell terminó sin registrar el resultado de la tanda.',
    };
    atomicWrite(files.result, JSON.stringify(result));
  }
  rmSync(files.stop, { force: true });
  rmSync(files.quotaCheck, { force: true });
  rmSync(files.note, { force: true });
}
