import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrowserSession } from './navegador.mjs';

const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const moduleId = /^M\d{2}$/u;
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function readCriteria(id) {
  const lines = readFileSync(join(root, 'docs/modules', id + '.md'), 'utf8').split(/\r?\n/u);
  const heading = /^(#{1,6})\s+Criterios\b/iu;
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return [];
  const level = heading.exec(lines[start])[1].length;
  const criteria = [];
  for (const line of lines.slice(start + 1)) {
    const nextHeading = /^(#{1,6})\s/u.exec(line);
    if (nextHeading && nextHeading[1].length <= level) break;
    const item = /^ {0,3}(\d+)[.)]\s+(\S.*)$/u.exec(line);
    const previous = criteria.at(-1);
    if (item) {
      criteria.push({ id: item[1], text: item[2] });
    } else if (line.trim()) {
      if (!previous || !/^ {2,}|^\t/u.test(line)) {
        throw new Error('La sección de criterios necesita una lista numerada sin bloques adicionales.');
      }
      previous.text += ' ' + line.trim();
    }
  }
  if (criteria.some((entry, index) => entry.id !== String(index + 1))) {
    throw new Error('Numera los criterios de la ficha consecutivamente desde 1.');
  }
  return criteria.map(({ id, text }) => {
    const criterio = text.trim().replace(/\s+/gu, ' ').normalize('NFC');
    return { id, criterio, sha256: sha256(criterio) };
  });
}

const schema = {
  navegar: { ruta: 'url' },
  recargar: {},
  reiniciarApi: {},
  ancho: { px: 'width' },
  pulsar: { selector: 'string' },
  rellenar: { selector: 'string', texto: 'string' },
  tecla: { selector: 'string', tecla: 'key' },
  subir: { selector: 'string', nombre: 'filename', contenido: 'string' },
  texto: { selector: 'string', esperado: 'string' },
  valor: { selector: 'string', esperado: 'string' },
  visible: { selector: 'string' },
  ausente: { selector: 'string' },
  peticion: { ruta: 'api', metodo: 'method', estado: 'status' },
  json: { ruta: 'api', esperado: 'json' },
};
const browserChecks = new Set(['texto', 'valor', 'visible', 'ausente']);
const browserActions = new Set(['pulsar', 'rellenar', 'tecla', 'subir', 'navegar']);
const types = {
  string: (value) => typeof value === 'string' && value.length <= 8192,
  url: (value) => typeof value === 'string' && /^\/(?!\/)[^\\\u0000-\u001f]*$/u.test(value),
  api: (value) => typeof value === 'string' && /^\/api\/(?!\/)[^\\\u0000-\u001f]*$/u.test(value),
  width: (value) => Number.isInteger(value) && value >= 320 && value <= 1920,
  key: (value) => ['Enter', 'Space', 'Tab'].includes(value),
  method: (value) => ['GET', 'POST', 'PUT', 'PATCH'].includes(value),
  status: (value) => Number.isInteger(value) && value >= 100 && value <= 599,
  filename: (value) => typeof value === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$/u.test(value),
  json: (value) => value !== undefined && JSON.stringify(value).length <= 65536,
};

function validStep(step) {
  if (!step || typeof step !== 'object' || !Object.hasOwn(schema, step.accion)) return false;
  const fields = schema[step.accion];
  return Object.keys(step).every((key) =>
    key === 'accion' || Object.hasOwn(fields, key) || (step.accion === 'peticion' && key === 'cuerpo' && types.json(step.cuerpo))
  ) && Object.entries(fields).every(([name, type]) => types[type](step[name]));
}

function loadCases(id) {
  const file = join(root, 'frontend/e2e', id + '.json');
  if (!existsSync(file)) return {};
  if (!lstatSync(file).isFile() || lstatSync(file).size > 512 * 1024 || realpathSync(file) !== file) {
    throw new Error('El guion e2e debe ser un archivo JSON del repositorio (máximo 512 KiB).');
  }
  const value = JSON.parse(readFileSync(file, 'utf8'));
  if (value?.version !== 1 || !value.criterios || typeof value.criterios !== 'object' || Array.isArray(value.criterios)) {
    throw new Error('Guion e2e inválido. Usa el protocolo de frontend/e2e/README.md.');
  }
  return value.criterios;
}

function evidenceDirectory(id, destination) {
  if (!destination || !isAbsolute(destination)) throw new Error('Indica una ruta absoluta para las evidencias.');
  const directory = realpathSync(destination);
  const moduleEvidence = join(root, 'docs/evidence', id);
  const subpath = relative(moduleEvidence, directory);
  if (directory !== resolve(destination) || !subpath || isAbsolute(subpath) ||
      subpath === '..' || subpath.startsWith('../') || subpath.startsWith('..\\') || readdirSync(directory).length) {
    throw new Error('Las evidencias requieren un subdirectorio real y vacío de docs/evidence/' + id + '/.');
  }
  return directory;
}

async function run(id, destination) {
  const directory = evidenceDirectory(id, destination);
  const evidence = [];
  const completed = [];
  const pending = [];
  let state = 'ok';
  let reason = '';
  let session;
  try {
    const criteria = readCriteria(id);
    const cases = loadCases(id);
    const runnable = [];
    if (criteria.length === 0) pending.push('La ficha no contiene criterios de aceptación numerados.');
    for (const criterion of criteria) {
      const scenario = Object.hasOwn(cases, criterion.id) ? cases[criterion.id] : null;
      const steps = scenario?.pasos;
      const valid = Array.isArray(steps) && steps.length <= 100 && steps.every(validStep) &&
        steps.findLastIndex(({ accion }) => browserChecks.has(accion)) >
          steps.findLastIndex(({ accion }) => browserActions.has(accion)) &&
        steps.some(({ accion }) => browserActions.has(accion));
      if (scenario?.sha256 === criterion.sha256 && valid) {
        runnable.push({ ...criterion, steps });
      } else {
        const problem = !scenario ? 'sin guion' : scenario.sha256 !== criterion.sha256 ? 'el criterio cambió' : 'guion sin pasos o aserciones de navegador válidos';
        pending.push(criterion.id + '. ' + criterion.criterio + ' (' + problem + ')');
      }
    }
    if (runnable.length) {
      session = await createBrowserSession(root, directory, { secure: id === 'M09' });
      for (const { id: number, sha256: fingerprint, steps } of runnable) {
        let index = 0;
        try {
          for (const step of steps) {
            index++;
            await session.perform(step);
          }
        } catch (error) {
          throw new Error('Criterio ' + number + ', paso ' + index + ' (' + steps[index - 1].accion + '): ' + error.message);
        }
        const screenshot = 'criterio-' + number + '.png';
        await session.screenshot(screenshot);
        completed.push({ id: number, sha256: fingerprint, pasos: steps.map(({ accion }) => accion), captura: screenshot });
        evidence.push(screenshot);
      }
    }
    if (pending.length) {
      state = 'humana';
      reason = 'Aceptación humana para ' + pending.length + ' criterio(s) sin comprobación válida.';
    }
  } catch (error) {
    state = 'fallo';
    reason = error.message;
  } finally {
    if (session) await session.close();
  }
  const report = 'resultado.json';
  writeFileSync(join(directory, report), JSON.stringify({
    modulo: id, estado: state, motivo: reason, navegador: session?.browserVersion ?? null,
    comprobados: completed, pendientes: pending,
  }, null, 2) + '\n', { flag: 'wx' });
  return {
    estado: state, motivo: reason, pendientes: pending,
    evidencias: [...evidence, report].map((file) => relative(root, join(directory, file)).replaceAll('\\', '/')),
  };
}

try {
  const [mode, arg, ...extra] = process.argv.slice(2);
  if (extra.length || !(mode === '--criterios' ? moduleId.test(arg ?? '') : moduleId.test(mode ?? ''))) {
    throw new Error('Uso: node scripts/auto/aceptacion-ui.mjs Mxx <directorio absoluto> | --criterios Mxx');
  }
  console.log(JSON.stringify(mode === '--criterios' ? readCriteria(arg) : await run(mode, arg)));
} catch (error) {
  console.log(JSON.stringify({ estado: 'fallo', motivo: error.message, pendientes: [], evidencias: [] }));
}
