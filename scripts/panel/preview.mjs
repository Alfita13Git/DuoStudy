import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { get } from 'node:https';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const loopback = '127.0.0.1';
const previewLogName = 'vista-previa.log';
// Allow the EOF-managed API's TLS shutdown and lifespan cleanup to finish.
const shutdownDeadlineMs = 4000;

function pythonSources(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.py'))
    .map(entry => join(entry.parentPath, entry.name)).sort();
}

function fingerprint(files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

async function availablePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, loopback, resolve));
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

function startService(command, args, cwd, env, log) {
  const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['pipe', log, log] });
  const service = { child, done: new Promise(resolve => child.once('close', resolve)), error: null };
  child.once('error', error => { service.error = error; });
  child.stdin.on('error', () => {});
  return service;
}

function alive({ child, error }) {
  return !error && child.exitCode === null && child.signalCode === null;
}

async function stop(service) {
  if (alive(service)) {
    service.child.stdin.end();
    const timer = new AbortController();
    try {
      await Promise.race([service.done, delay(shutdownDeadlineMs, undefined, { signal: timer.signal })]);
    } finally {
      timer.abort();
    }
    if (alive(service)) service.child.kill();
  }
  await service.done;
}

function responds(url, ca) {
  return new Promise(resolve => {
    const request = get(url + '/api/asignaturas', { ca, signal: AbortSignal.timeout(800) }, response => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.once('error', () => resolve(false));
  });
}

async function openPreviewBrowser(url) {
  if (process.platform === 'win32') {
    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await run(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath $env:DUOSTUDY_PREVIEW_URL -ErrorAction Stop'], {
      env: { ...process.env, DUOSTUDY_PREVIEW_URL: url }, windowsHide: true, timeout: 10000,
    });
  } else {
    throw new Error('La vista previa con sesión de materiales requiere Windows.');
  }
}

export function createPreview(root, logDir, checkout, launchBrowser = openPreviewBrowser) {
  const backend = join(root, 'backend');
  const frontend = join(root, 'frontend');
  const python = join(backend, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const index = join(frontend, 'dist', 'index.html');
  const logFile = join(logDir, previewLogName);
  const userData = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_DATA_HOME;
  const dataRoot = join(userData && isAbsolute(userData) ? userData : join(homedir(), '.local', 'share'),
    'DuoStudy', 'vista-previa', checkout);
  let current;
  let opening;

  async function open() {
    if (!existsSync(python) || !existsSync(index)) {
      throw new Error('Falta compilar el frontend o preparar el entorno Python. Sigue las instrucciones de arranque de DuoStudy en README.md.');
    }
    const caPath = process.env.DUOSTUDY_TLS_CA;
    if (!caPath || !process.env.DUOSTUDY_TLS_CERT || !process.env.DUOSTUDY_TLS_KEY) {
      throw new Error('Configura la identidad HTTPS local de DuoStudy antes de abrir la vista previa.');
    }
    const ca = readFileSync(caPath);
    const migrations = join(backend, 'migrations');
    const schema = fingerprint(pythonSources(join(migrations, 'versions'))).slice(0, 16);
    const source = fingerprint([...pythonSources(join(backend, 'app')), ...pythonSources(migrations), index, caPath, process.env.DUOSTUDY_TLS_CERT]);
    if (current?.source === source && current.services.every(alive) && await responds(current.url, ca)) return current;
    if (current) {
      await Promise.all(current.services.map(stop));
      current = undefined;
    }

    const data = join(dataRoot, schema);
    mkdirSync(data, { recursive: true });
    mkdirSync(logDir, { recursive: true });
    const env = { ...process.env, DUOSTUDY_DB_PATH: join(data, 'duostudy.sqlite3'),
      DUOSTUDY_MATERIALS_PATH: join(data, 'materials'), PYTHONDONTWRITEBYTECODE: '1' };
    const materialSession = randomBytes(32).toString('hex');
    const log = openSync(logFile, 'a');
    const services = [];
    try {
      const port = await availablePort();
      const url = 'https://' + loopback + ':' + port;
      const migrated = await run(python, ['-m', 'app.migrate'], { cwd: backend, env, windowsHide: true, timeout: 30000 });
      if (migrated.stderr) appendFileSync(log, migrated.stderr);
      services.push(startService(python, ['-m', 'app.serve_local', '--port', String(port), '--stop-on-eof'], backend,
        { ...env, DUOSTUDY_MATERIAL_SESSION: materialSession }, log));
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline && services.every(alive)) {
        if (await responds(url, ca) && services.every(alive)) {
          current = { url, materialSession, source, services };
          return current;
        }
        await delay(200);
      }
      throw new Error('El frontend o el backend local no respondió.');
    } catch (error) {
      const detail = error.stderr || error.message;
      appendFileSync(log, '\n' + detail + '\n');
      await Promise.all(services.map(stop));
      throw new Error('DuoStudy no pudo arrancar. Consulta scripts/auto/logs/' + previewLogName + '.');
    } finally {
      closeSync(log);
    }
  }

  return async () => {
    if (!opening) {
      opening = (async () => {
        const preview = await open();
        // Hand the capability to the logged-in desktop. The HTTP caller receives no secret.
        try {
          await launchBrowser(preview.url + '/#material-session=' + preview.materialSession);
        } catch {
          throw new Error('No se pudo abrir la vista previa en el navegador de esta sesión.');
        }
      })().finally(() => { opening = undefined; });
    }
    await opening;
  };
}

export function previewPage(token, nonce) {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Vista previa · DuoStudy</title>
  <style nonce="${nonce}">
    :root { color-scheme: dark; font: 1rem/1.5 system-ui, sans-serif; }
    body { max-width: 32rem; margin: 12vh auto; padding: 0 1rem; }
    a { color: #9ec9ff; }
  </style>
</head>
<body>
  <h1>Vista previa de DuoStudy</h1>
  <p id="estado" role="status">Abriendo la versión actual con datos de prueba.</p>
  <a href="/">Volver al panel</a>
  <noscript>Activa JavaScript para iniciar la vista previa.</noscript>
  <script nonce="${nonce}">
    (async () => {
      try {
        const response = await fetch('/api/preview', {
          method: 'POST',
          headers: { 'X-Panel-Token': ${JSON.stringify(token)}, 'Content-Type': 'application/json' },
          body: '{}'
        });
        const result = await response.json();
        if (!response.ok) throw new Error(response.status === 403 ?
          'El panel se actualizó. Vuelve a abrir la vista previa.' : result.message);
        document.getElementById('estado').textContent = 'Vista previa abierta en el navegador.';
      } catch (error) {
        document.getElementById('estado').textContent = error.message || 'No se pudo abrir DuoStudy.';
      }
    })();
  </script>
</body>
</html>`;
}
