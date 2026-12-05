import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const localHost = '127.0.0.1';
const worker = [
  'import sys, threading, uvicorn',
  'server = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=int(sys.argv[1]), log_level="warning"))',
  'def stop():',
  '    sys.stdin.readline()',
  '    server.should_exit = True',
  'threading.Thread(target=stop, daemon=True).start()',
  'server.run()',
].join('\n');

async function until(predicate, label, ms = 8000) {
  const limit = Date.now() + ms;
  let last;
  while (Date.now() < limit) {
    try {
      const result = await predicate();
      if (result) return result;
    } catch (error) {
      last = error.message;
    }
    await delay(60);
  }
  throw new Error(label + (last ? ' · ' + last : ''));
}

async function freePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject).listen(0, localHost, resolvePromise);
  });
  const { port } = server.address();
  await new Promise((done, reject) => server.close((error) => error ? reject(error) : done()));
  return port;
}

async function fetchLocal(url, init = {}) {
  return fetch(url, { redirect: 'error', signal: AbortSignal.timeout(2000), ...init });
}

function fetchTrusted(url, ca, { method = 'GET', headers, body } = {}) {
  const local = new URL(url);
  ok(local.protocol === 'https:' && local.hostname === localHost, 'Se requiere HTTPS de loopback.');
  return new Promise((resolveResponse, reject) => {
    const request = httpsRequest(local, { ca, method, headers, signal: AbortSignal.timeout(2000) }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolveResponse(new Response(
        response.statusCode === 204 ? null : Buffer.concat(chunks), { status: response.statusCode, headers: response.headers },
      )));
    });
    request.on('error', reject);
    request.end(body);
  });
}

function launch(exe, args, options) {
  const child = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...options });
  let log = '';
  const capture = (data) => { log = (log + data).slice(-5000); };
  child.on('error', (error) => capture(error.message));
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.stdin.on('error', () => {});
  return {
    child,
    log: () => log.trim(),
    done: new Promise((finished) => child.once('close', (code) => finished(code))),
  };
}

async function completion(process, timeout) {
  let timer;
  try {
    return await Promise.race([
      process.done,
      new Promise((resolvePromise) => { timer = setTimeout(() => resolvePromise('timeout'), timeout); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function stop(process) {
  if (!process) return;
  if (process.child.exitCode === null && process.child.signalCode === null) process.child.kill();
  await completion(process, 3000);
}

async function execute(exe, args, options, label) {
  const process = launch(exe, args, options);
  const code = await completion(process, 120000);
  if (code !== 0) {
    await stop(process);
    throw new Error(label + ' (' + code + ') · ' + process.log());
  }
}

function chromium() {
  const override = process.env.DUOSTUDY_CHROMIUM;
  if (override) {
    ok(isAbsolute(override) && existsSync(override), 'DUOSTUDY_CHROMIUM debe apuntar a un ejecutable de Chromium.');
    return override;
  }
  const locations = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const options = locations.flatMap((folder) => [
    join(folder, 'Google/Chrome/Application/chrome.exe'),
    join(folder, 'Microsoft/Edge/Application/msedge.exe'),
  ]);
  options.push('/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  const exe = options.find(existsSync);
  ok(exe, 'Instala Chromium, Chrome o Edge, o configura DUOSTUDY_CHROMIUM con la ruta absoluta de un ejecutable disponible.');
  return exe;
}

async function connect(debuggerUrl) {
  ok(/^ws:\/\/127\.0\.0\.1:\d+\//u.test(debuggerUrl), 'El navegador debe exponer CDP en loopback.');
  const socket = new WebSocket(debuggerUrl);
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });
  socket.addEventListener('close', () => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Chromium cerró la conexión de depuración.'));
    }
    pending.clear();
  });
  let timer;
  try {
    await new Promise((opened, reject) => {
      timer = setTimeout(() => reject(new Error('Chromium no abrió la conexión CDP.')), 5000);
      socket.addEventListener('open', opened, { once: true });
      socket.addEventListener('error', () => reject(new Error('Conexión CDP fallida.')), { once: true });
    });
  } catch (error) {
    socket.close();
    throw error;
  } finally {
    clearTimeout(timer);
  }
  return {
    close: () => socket.close(),
    send(method, params = {}) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Conexión CDP cerrada.');
      return new Promise((resolvePromise, reject) => {
        const id = ++serial;
        const eventTimer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('Tiempo agotado al ejecutar ' + method));
        }, 5000);
        pending.set(id, { resolve: resolvePromise, reject, timer: eventTimer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

export async function createBrowserSession(root, evidence, { secure = false } = {}) {
  const chrome = chromium();
  const frontendRoot = join(root, 'frontend');
  const backendRoot = join(root, 'backend');
  const python = join(backendRoot, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
  const vite = join(frontendRoot, 'node_modules/vite/bin/vite.js');
  ok(existsSync(python) && existsSync(vite), 'Prepara backend/.venv y frontend/node_modules para ejecutar la aceptación UI.');
  const tls = Object.fromEntries(['DUOSTUDY_TLS_CA', 'DUOSTUDY_TLS_CERT', 'DUOSTUDY_TLS_KEY']
    .map(name => [name, process.env[name]]));
  if (secure) ok(Object.values(tls).every(Boolean), 'Configura la identidad HTTPS local para verificar M09.');
  const tempRoot = resolve(tmpdir());
  const scratch = mkdtempSync(join(tempRoot, 'DuoStudy-e2e-'));
  const outDir = join(scratch, 'build');
  const profile = join(scratch, 'chromium');
  const storage = join(scratch, 'materiales');
  mkdirSync(storage);
  const productEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^DUOSTUDY_/iu.test(name)));
  const materialSession = randomBytes(32).toString('hex');
  const backendEnv = { ...productEnv, ...(secure ? tls : {}), DUOSTUDY_DB_PATH: join(scratch, 'duostudy.sqlite3'),
    DUOSTUDY_MATERIAL_SESSION: materialSession,
    DUOSTUDY_MATERIALS_PATH: storage, LOCALAPPDATA: scratch, PYTHONIOENCODING: 'utf-8' };
  const ca = secure ? readFileSync(tls.DUOSTUDY_TLS_CA) : null;
  const requestLocal = secure ? (url, init) => fetchTrusted(url, ca, init) : fetchLocal;
  let backPort;
  let origin;
  let backend;
  let frontend;
  let browser;
  let page;
  let browserSocket;
  let browserVersion;

  async function startBackend() {
    const args = secure
      ? ['-m', 'app.serve_local', '--port', String(backPort), '--frontend-dir', outDir, '--stop-on-eof']
      : ['-c', worker, String(backPort)];
    backend = launch(python, args, { cwd: backendRoot, env: backendEnv });
    const check = secure ? origin + '/api/asignaturas' : 'http://' + localHost + ':' + backPort + '/asignaturas';
    await until(async () => (await requestLocal(check)).ok,
      'La API temporal no arrancó', 15000).catch((error) => {
      throw new Error(error.message + ' · ' + backend.log());
    });
  }

  async function stopBackend() {
    if (!backend) return;
    const stopped = backend;
    backend = undefined;
    stopped.child.stdin.end('\n');
    if (await completion(stopped, 4000) !== 0) {
      await stop(stopped);
      throw new Error('No se pudo cerrar limpiamente la API temporal.');
    }
  }

  async function cleanup() {
    if (browserSocket) {
      try { await browserSocket.send('Browser.close'); } catch {}
      browserSocket.close();
      await completion(browser, 3000);
    }
    if (page) page.close();
    try { await stopBackend(); } catch {}
    await Promise.all([stop(frontend), stop(browser)]);
    if (dirname(scratch) === tempRoot && scratch.startsWith(join(tempRoot, 'DuoStudy-e2e-'))) {
      try { rmSync(scratch, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch {}
    }
  }

  function localURL(route) {
    const url = new URL(route, origin);
    equal(url.origin, origin, 'La prueba solo puede usar los servicios temporales de loopback.');
    return url;
  }

  async function evaluate(fn, ...args) {
    const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
    const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  function viewport(width) {
    return page.send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: false,
    });
  }

  async function focus(selector) {
    return evaluate((sel) => document.activeElement === document.querySelector(sel), selector);
  }

  async function press(key) {
    const keys = { Enter: { code: 'Enter', keyCode: 13, text: '\r' }, Space: { code: 'Space', keyCode: 32, text: ' ' },
      Tab: { code: 'Tab', keyCode: 9 } };
    const { code, keyCode, text } = keys[key];
    const props = { code, key: key === 'Space' ? ' ' : key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...props, ...(text ? { text, unmodifiedText: text } : {}) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...props });
  }

  async function perform(step) {
    const { accion, selector, esperado, ruta } = step;
    switch (accion) {
      case 'navegar': {
        const result = await page.send('Page.navigate', { url: localURL(ruta).href });
        ok(!result.errorText, result.errorText);
        break;
      }
      case 'recargar': {
        const currentLoader = async () => (await page.send('Page.getFrameTree')).frameTree.frame.loaderId;
        const loader = await currentLoader();
        await page.send('Page.reload', { ignoreCache: true });
        await until(async () => await currentLoader() !== loader, 'El navegador no recargó el documento.');
        break;
      }
      case 'reiniciarApi':
        await stopBackend();
        await startBackend();
        break;
      case 'ancho':
        await viewport(step.px);
        break;
      case 'pulsar': {
        const point = await until(() => evaluate((sel) => {
          const item = document.querySelector(sel);
          if (!item || item.disabled || !item.getClientRects().length) return null;
          item.scrollIntoView({ block: 'center', behavior: 'instant' });
          const rect = item.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }, selector), 'Control no visible o deshabilitado: ' + selector);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await page.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
        }
        break;
      }
      case 'rellenar':
        await until(() => evaluate((sel) => {
          const input = document.querySelector(sel);
          if (!input?.select || input.disabled || input.readOnly || !input.getClientRects().length) return false;
          input.focus();
          input.select();
          return true;
        }, selector), 'Campo no editable: ' + selector);
        await page.send('Input.insertText', { text: step.texto });
        break;
      case 'tecla':
        if (step.tecla === 'Tab') {
          for (let i = 0; i < 30 && !(await focus(selector)); i++) await press('Tab');
          ok(await focus(selector), 'Tab no alcanzó ' + selector);
        } else {
          ok(await focus(selector), 'El control carece de foco: ' + selector);
          await press(step.tecla);
        }
        break;
      case 'subir': {
        const uploaded = join(scratch, step.nombre);
        writeFileSync(uploaded, step.contenido);
        const { root: document } = await page.send('DOM.getDocument');
        const { nodeId } = await page.send('DOM.querySelector', { nodeId: document.nodeId, selector });
        ok(nodeId, 'Control de archivo inexistente: ' + selector);
        await page.send('DOM.setFileInputFiles', { nodeId, files: [uploaded] });
        break;
      }
      case 'texto':
        await until(() => evaluate((sel, text) => {
          const item = document.querySelector(sel);
          return !!item?.getClientRects().length && item.innerText.trim() === text;
        }, selector, esperado), selector + ' no muestra «' + esperado + '».');
        break;
      case 'valor':
        await until(() => evaluate((sel, value) => document.querySelector(sel)?.value === value, selector, esperado),
          selector + ' no contiene el valor esperado.');
        break;
      case 'visible':
      case 'ausente':
        await until(() => evaluate((sel, visible) =>
          Boolean(document.querySelector(sel)?.getClientRects().length) === visible, selector, accion === 'visible'),
        'Visibilidad inesperada: ' + selector);
        break;
      case 'peticion': {
        const url = localURL(ruta);
        const request = { method: step.metodo };
        if (Object.hasOwn(step, 'cuerpo')) {
          request.headers = { 'Content-Type': 'application/json' };
          request.body = JSON.stringify(step.cuerpo);
        }
        const response = await requestLocal(url, request);
        equal(response.status, step.estado, step.metodo + ' ' + ruta + ' devolvió ' + response.status);
        await response.body?.cancel();
        break;
      }
      case 'json':
        await until(async () => {
          const response = await requestLocal(localURL(ruta));
          equal(response.status, 200);
          deepStrictEqual(await response.json(), esperado);
          return true;
        }, ruta + ' no devuelve el JSON esperado.');
        break;
      default:
        throw new Error('Acción de navegador no admitida: ' + accion);
    }
  }

  async function screenshot(name) {
    const { cssContentSize } = await page.send('Page.getLayoutMetrics');
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: Math.min(cssContentSize.width, 1920), height: Math.min(cssContentSize.height, 4000), scale: 1 } });
    const bytes = Buffer.from(data, 'base64');
    ok(bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'Chromium no generó un PNG.');
    writeFileSync(join(evidence, name), bytes, { flag: 'wx' });
  }

  try {
    backPort = await freePort();
    const frontPort = secure ? backPort : await freePort();
    origin = (secure ? 'https://' : 'http://') + localHost + ':' + frontPort;
    const frontEnv = { ...productEnv, DUOSTUDY_API_TARGET: 'http://' + localHost + ':' + backPort };
    await execute(python, ['-m', 'app.migrate'], { cwd: backendRoot, env: backendEnv }, 'No se pudo migrar la base temporal');
    await execute(process.execPath, [vite, 'build', '--outDir', outDir], { cwd: frontendRoot, env: frontEnv }, 'El build temporal de Vite falló');
    await startBackend();
    if (!secure) {
      frontend = launch(process.execPath, [vite, 'preview', '--host', localHost, '--port', String(frontPort),
        '--strictPort', '--outDir', outDir], { cwd: frontendRoot, env: frontEnv });
      await until(async () => (await fetchLocal(origin + '/api/asignaturas')).ok, 'Vite preview no arrancó', 12000);
    }

    browser = launch(chrome, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=' + localHost,
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
      '--user-data-dir=' + profile, 'about:blank']);
    const portFile = join(profile, 'DevToolsActivePort');
    const port = await until(() => {
      const value = readFileSync(portFile, 'utf8').split(/\r?\n/u)[0];
      return /^\d{1,5}$/u.test(value) && value;
    }, 'No se pudo iniciar Chromium en un perfil de prueba', 15000);
    const debuggerOrigin = 'http://' + localHost + ':' + port;
    const info = await (await fetchLocal(debuggerOrigin + '/json/version')).json();
    browserVersion = info.Browser;
    browserSocket = await connect(info.webSocketDebuggerUrl);
    const target = await until(async () => {
      const pages = await (await fetchLocal(debuggerOrigin + '/json/list')).json();
      return pages.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
    }, 'Chromium no creó una pestaña de prueba.');
    page = await connect(target.webSocketDebuggerUrl);
    await page.send('Page.enable');
    // The isolated browser profile and backend share a credential for this run.
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'if (window === window.top && location.origin === ' + JSON.stringify(origin) +
        ') sessionStorage.setItem("duostudy-material-session", ' + JSON.stringify(materialSession) + ');',
    });
    await viewport(1280);
    await page.send('Page.bringToFront');
    return { perform, screenshot, close: cleanup, browserVersion };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export { chromium, connect, fetchTrusted, freePort, launch, stop, until };
