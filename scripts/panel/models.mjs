import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const solModelPattern = /^gpt-\d+(?:\.\d+)*-sol$/u;
export const reasoningEfforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const phaseIds = ['1', '2', '3', '4', '5'];

const phasePreferences = [
  ['medium', 'Comprueba requisitos, alcance y criterios antes de implementar.'],
  ['medium', 'Implementa los cambios y verifica las pruebas del módulo.'],
  ['low', 'Contrasta criterios, pruebas y evidencia de navegador.'],
  ['medium', 'Examina contratos, datos, seguridad y regresiones en las revisiones independientes.'],
  ['low', 'Registra la evidencia y cierra el módulo tras las comprobaciones.'],
];

function familyVersion(id) {
  const match = /^gpt-(\d+(?:\.\d+)*)-([a-z][a-z0-9-]*)$/iu.exec(id);
  return match ? { family: match[2].toLowerCase(), version: match[1].split('.').map(Number) } : null;
}

function compareVersion(left, right) {
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const order = (left[i] ?? 0) - (right[i] ?? 0);
    if (order) return order;
  }
  return 0;
}

function desktopExecutable() {
  const explicit = process.env.CODEX_APP_RUNTIME_CLI_PATH;
  try {
    if (explicit && isAbsolute(explicit) && statSync(explicit, { throwIfNoEntry: false })?.isFile()) return explicit;
  } catch {
    // The inherited app path may have disappeared after an update.
  }
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null;

  // The Windows desktop app stores its CLI runtime under a versioned bin directory.
  const bin = join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin');
  try {
    const runtimes = readdirSync(bin, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^[a-f0-9]{12,64}$/iu.test(entry.name))
      .map(entry => join(bin, entry.name, 'codex.exe'))
      .map(path => ({ path, stat: statSync(path, { throwIfNoEntry: false }) }))
      .filter(({ stat }) => stat?.isFile())
      .sort((left, right) => right.stat.mtimeMs - left.stat.mtimeMs || left.path.localeCompare(right.path));
    return runtimes[0]?.path ?? null;
  } catch {
    return null;
  }
}

async function catalogFrom(root, executable) {
  try {
    const { stdout } = await run(executable, ['debug', 'models'], {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024,
    });
    const allModels = JSON.parse(stdout).models
      .filter(({ visibility, slug }) => visibility === 'list' && typeof slug === 'string' && solModelPattern.test(slug))
      .map((model) => {
        const efforts = (model.supported_reasoning_levels ?? []).map(({ effort }) => effort);
        const supported = reasoningEfforts.filter((effort) => efforts.includes(effort));
        const label = typeof model.display_name === 'string' && model.display_name.trim()
          ? model.display_name.replace(/^(GPT-\d+(?:\.\d+)*)-(?=[A-Z])/u, '$1 ')
          : model.slug;
        return {
          id: model.slug,
          label,
          efforts: supported,
          defaultEffort: supported.includes(model.default_reasoning_level) ? model.default_reasoning_level : null,
        };
      });
    allModels.sort((left, right) => compareVersion(familyVersion(right.id).version, familyVersion(left.id).version));
    return allModels.length ? { executable, models: [allModels[0]] } : null;
  } catch {
    return null;
  }
}

async function readCatalog(root) {
  const desktop = desktopExecutable();
  const executables = desktop ? [desktop, 'codex'] : ['codex'];
  const detected = (await Promise.all(executables.map(executable => catalogFrom(root, executable)))).filter(Boolean);
  // Keep the selected catalog tied to the executable that produced it.
  const catalog = detected.sort((left, right) => compareVersion(familyVersion(right.models[0].id).version, familyVersion(left.models[0].id).version))[0];
  if (!catalog) {
    return {
      executable: desktop ?? 'codex', models: [], recommendations: {},
      error: 'No aparece ningún Sol en el catálogo de Codex. Comprueba la instalación y la cuenta.',
      notice: null,
    };
  }
  const [sol] = catalog.models;
  const recommendations = Object.fromEntries(phaseIds.map((phase, index) => {
    const [effort, reason] = phasePreferences[index];
    const model = sol;
    const reasoningEffort = model.efforts.includes(effort) ? effort : (model.defaultEffort ?? 'default');
    return [phase, { model: model.id, reasoningEffort, reason }];
  }));
  const notice = compareVersion(familyVersion(sol?.id)?.version ?? [], [6, 2]) < 0
    ? 'GPT-6.2 Sol no figura en este catálogo. Comprueba la versión de Codex y el acceso de tu cuenta.'
    : null;
  return { ...catalog, recommendations, error: null, notice };
}

function buildExecutionPlan(preferences, catalog) {
  if (!solModelPattern.test(preferences.model)) throw new Error('DuoStudy requiere un modelo Sol como respaldo.');
  const [sol] = catalog.models;
  const profiles = Object.fromEntries(phaseIds.map((phase, index) => {
    const { model, reasoningEffort } = preferences.phaseProfiles[phase];
    if (model !== 'auto' && !solModelPattern.test(model)) {
      throw new Error('DuoStudy requiere un modelo Sol en la fase ' + phase + '.');
    }
    if (sol && model !== 'auto' && model !== sol.id) {
      throw new Error('La fase ' + phase + ' debe usar «auto» o el Sol más reciente disponible: ' + sol.id + '.');
    }
    const selected = sol?.id ?? (model === 'auto' ? preferences.model : model);
    const effort = reasoningEffort === 'auto'
      ? (catalog.recommendations[phase]?.reasoningEffort ?? phasePreferences[index][0]) : reasoningEffort;
    const supported = sol?.efforts ?? ['low', 'medium', 'high', 'xhigh', 'max'];
    if (effort !== 'default' && !supported.includes(effort)) {
      throw new Error('El modelo ' + selected + ' no admite el esfuerzo ' + effort + ' en la fase ' + phase + '.');
    }
    return [phase, { model: selected, reasoningEffort: effort }];
  }));
  return {
    executable: catalog.executable,
    profiles,
    warning: sol ? null : 'Catálogo Sol no disponible. Se usará el Sol guardado en cada fase.',
  };
}

export async function resolveCodexExecutable(root) {
  return (await readCatalog(root)).executable;
}

export function createModelCatalog(root) {
  let pending;
  let refreshAfter = 0;
  return () => {
    if (!pending || Date.now() >= refreshAfter) {
      refreshAfter = Infinity;
      pending = readCatalog(root).then(({ models, recommendations, error, notice }) => {
        refreshAfter = Date.now() + (error ? 15_000 : 60_000);
        return { models, recommendations, error, notice };
      });
    }
    return pending;
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--plan') {
  try {
    const preferences = JSON.parse(readFileSync(0, 'utf8'));
    const catalog = await readCatalog(process.cwd());
    process.stdout.write(JSON.stringify(buildExecutionPlan(preferences, catalog)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
