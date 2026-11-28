import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const modelIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/u;
export const reasoningEfforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const phaseIds = ['1', '2', '3', '4', '5'];

const phasePreferences = [
  ['sol', 'medium', 'Comprueba requisitos, alcance y criterios antes de implementar.'],
  ['sol', 'high', 'Implementa los cambios y verifica las pruebas del módulo.'],
  ['sol', 'medium', 'Contrasta criterios, pruebas y evidencia de navegador.'],
  ['astra', 'high', 'Examina contratos, datos, seguridad y regresiones en las revisiones independientes.'],
  ['sol', 'low', 'Registra la evidencia y cierra el módulo tras las comprobaciones.'],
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

function latestModels(models) {
  const latest = new Map();
  for (const model of models) {
    const family = familyVersion(model.id);
    if (family && (!latest.has(family.family) || compareVersion(family.version, latest.get(family.family).version) > 0)) {
      latest.set(family.family, { id: model.id, version: family.version });
    }
  }
  return models.filter(({ id }) => {
    const family = familyVersion(id);
    return !family || latest.get(family.family).id === id;
  });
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
      .filter(({ visibility, slug }) => visibility === 'list' && typeof slug === 'string' && modelIdPattern.test(slug))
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
    return allModels.length ? { executable, allModels, models: latestModels(allModels) } : null;
  } catch {
    return null;
  }
}

function findFamily(models, family) {
  return models.find(({ id }) => familyVersion(id)?.family === family);
}

function compareCatalogs(left, right) {
  const versionFor = (catalog, family) => familyVersion(findFamily(catalog.models, family)?.id)?.version ?? [];
  return compareVersion(versionFor(left, 'sol'), versionFor(right, 'sol')) ||
    compareVersion(versionFor(left, 'astra'), versionFor(right, 'astra'));
}

async function readCatalog(root) {
  const desktop = desktopExecutable();
  const executables = desktop ? [desktop, 'codex'] : ['codex'];
  const detected = (await Promise.all(executables.map(executable => catalogFrom(root, executable)))).filter(Boolean);
  // Keep the selected catalog tied to the executable that produced it.
  const catalog = detected.sort((left, right) => compareCatalogs(right, left))[0];
  if (!catalog) {
    return {
      executable: desktop ?? 'codex', allModels: [], models: [], recommendations: {},
      error: 'No se pudo cargar el catálogo de modelos de Codex. Se conservan los ajustes guardados.',
      notice: null,
    };
  }
  const sol = findFamily(catalog.models, 'sol');
  const recommendations = Object.fromEntries(phaseIds.map((phase, index) => {
    const [family, effort, reason] = phasePreferences[index];
    const model = findFamily(catalog.models, family) ?? sol ?? catalog.models[0];
    const reasoningEffort = model.efforts.includes(effort) ? effort : (model.defaultEffort ?? 'default');
    return [phase, { model: model.id, reasoningEffort, reason }];
  }));
  const notice = compareVersion(familyVersion(sol?.id)?.version ?? [], [6, 2]) < 0
    ? 'GPT-6.2 Sol no figura en este catálogo. Comprueba la versión de Codex y el acceso de tu cuenta.'
    : null;
  return { ...catalog, recommendations, error: null, notice };
}

function automaticEffort(phase, model, catalog, fallback) {
  const choice = catalog.allModels.find(({ id }) => id === model);
  if (!choice) return model === fallback.model ? fallback.reasoningEffort : 'default';
  const [, effort] = phasePreferences[Number(phase) - 1];
  return choice.efforts.includes(effort) ? effort : (choice.defaultEffort ?? 'default');
}

function buildExecutionPlan(preferences, catalog) {
  const profiles = Object.fromEntries(phaseIds.map(phase => {
    const { model, reasoningEffort } = preferences.phaseProfiles[phase];
    const selected = model === 'auto' ? (catalog.recommendations[phase]?.model ?? preferences.model) : model;
    const effort = reasoningEffort === 'auto' ? automaticEffort(phase, selected, catalog, preferences) : reasoningEffort;
    const known = catalog.allModels.find(({ id }) => id === selected);
    if (known && effort !== 'default' && !known.efforts.includes(effort)) {
      throw new Error('El modelo ' + selected + ' no admite el esfuerzo ' + effort + ' en la fase ' + phase + '.');
    }
    return [phase, { model: selected, reasoningEffort: effort }];
  }));
  return { executable: catalog.executable, profiles, warning: catalog.error };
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
