import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolveCodexExecutable } from './models.mjs';

const requestTimeoutMs = 8_000;
export const quotaLimits = JSON.parse(readFileSync(new URL('../auto/limites-cuota.json', import.meta.url), 'utf8'));

function unknown(reason, now = new Date()) {
  return {
    verified: false,
    fiveHour: { remaining: null, resetsAt: null },
    weekly: { remaining: null, resetsAt: null },
    reason,
    checkedAt: now.toISOString(),
  };
}

function readWindow(window) {
  const used = window?.usedPercent;
  if (!Number.isFinite(used) || used < 0 || used > 100) {
    return { remaining: null, resetsAt: null };
  }
  const reset = Number.isSafeInteger(window.resetsAt) && window.resetsAt > 0
    ? new Date(window.resetsAt * 1000) : null;
  return {
    remaining: 100 - used,
    resetsAt: reset && Number.isFinite(reset.getTime()) ? reset.toISOString() : null,
  };
}

export function normalizeQuota(result, now = new Date()) {
  const single = result?.rateLimits;
  const bucket = result?.rateLimitsByLimitId?.codex ??
    (single?.limitId == null || single.limitId === 'codex' ? single : null);
  if (!bucket) return unknown('Codex no devolvió los límites de esta cuenta.', now);

  const windows = [bucket.primary, bucket.secondary];
  const fiveHour = readWindow(windows.find(window => window?.windowDurationMins === 300));
  const weekly = readWindow(windows.find(window => window?.windowDurationMins === 10_080));
  const verified = fiveHour.remaining !== null && weekly.remaining !== null;
  return {
    verified,
    fiveHour,
    weekly,
    reason: verified ? null : 'Codex no devolvió porcentajes válidos para las dos ventanas.',
    checkedAt: now.toISOString(),
  };
}

// Read the ChatGPT account allowance via the public App Server JSON-RPC method.
// The process inherits the same local CLI authentication as a regular Codex run.
function readAccountLimits(root, executable) {
  return new Promise(resolveRequest => {
    const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
      cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const timer = setTimeout(
      () => finish(unknown('Codex tardó demasiado en responder a la consulta de cuota.')),
      requestTimeoutMs,
    );
    let finished = false;
    let initialized = false;

    function finish(value) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      lines.close();
      child.stdin.destroy();
      child.kill();
      resolveRequest(value);
    }

    const send = message => child.stdin.write(JSON.stringify(message) + '\n');
    const fail = () => finish(unknown('No se pudo verificar la cuota con el servidor local de Codex.'));
    child.once('error', fail);
    child.once('close', fail);
    child.stdin.on('error', fail);
    lines.on('error', fail);
    lines.on('line', line => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;
      if (message.method === 'account/chatgptAuthTokens/refresh' && message.id != null) {
        finish(unknown('La sesión local de Codex necesita autenticarse de nuevo para consultar la cuota.'));
        return;
      }
      if (message.method) return;
      if (message.id === 1 && !initialized) {
        if (!message.result || message.error) {
          fail();
          return;
        }
        initialized = true;
        send({ method: 'initialized', params: {} });
        send({ method: 'account/rateLimits/read', id: 2 });
      } else if (message.id === 2 && initialized) {
        if (message.error || !message.result) {
          finish(unknown('Codex rechazó la consulta de cuota de esta cuenta.'));
          return;
        }
        finish(normalizeQuota(message.result));
      }
    });

    send({ method: 'initialize', id: 1, params: {
      clientInfo: { name: 'duostudy-panel', title: 'DuoStudy', version: '1.0.0' },
    } });
  });
}

export async function readQuota(root, executable) {
  try {
    const selected = executable ?? await resolveCodexExecutable(root);
    if (selected !== 'codex' && !isAbsolute(selected)) {
      return unknown('La ruta del ejecutable de Codex no es válida.');
    }
    return await readAccountLimits(root, selected);
  } catch {
    return unknown('No se pudo consultar la cuota de Codex.');
  }
}

export function createQuotaReader(root, executable) {
  let pending;
  let refreshAfter = 0;
  return () => {
    if (!pending || Date.now() >= refreshAfter) {
      refreshAfter = Infinity;
      pending = readQuota(root, executable).then(quota => {
        refreshAfter = Date.now() + (quota.verified ? 30_000 : 10_000);
        return quota;
      });
    }
    return pending;
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--read') {
  const args = process.argv.slice(3);
  const quota = !args.length || (args.length === 2 && args[0] === '--codex' && args[1])
    ? await readQuota(process.cwd(), args[1])
    : unknown('Argumentos inválidos para consultar la cuota de Codex.');
  process.stdout.write(JSON.stringify(quota) + '\n');
}
