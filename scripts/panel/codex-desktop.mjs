import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function ensureCodexDesktop(root) {
  if (process.platform !== 'win32') throw new Error('La apertura de Codex desde el panel requiere Windows.');

  const workspace = realpathSync.native(root);
  // The registered deep link targets a workspace even when the app is already open.
  const url = `codex://new?path=${encodeURIComponent(workspace)}`;
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    await run(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath $env:DUOSTUDY_CODEX_DESKTOP_URL -ErrorAction Stop',
    ], {
      cwd: workspace,
      env: { ...process.env, DUOSTUDY_CODEX_DESKTOP_URL: url },
      windowsHide: true,
      timeout: 10000,
    });
  } catch (cause) {
    throw new Error('Windows no pudo abrir Codex. Comprueba que la aplicación de escritorio está instalada y vuelve a pulsar Continuar.', { cause });
  }
}
