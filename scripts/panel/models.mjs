import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const modelIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/u;
export const reasoningEfforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

async function readCatalog(root) {
  try {
    const { stdout } = await run('codex', ['debug', 'models'], {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024,
    });
    const models = JSON.parse(stdout).models
      .filter(({ visibility, slug }) => visibility === 'list' && typeof slug === 'string' && modelIdPattern.test(slug))
      .map((model) => {
        const efforts = (model.supported_reasoning_levels ?? []).map(({ effort }) => effort);
        const supported = reasoningEfforts.filter((effort) => efforts.includes(effort));
        return {
          id: model.slug,
          label: model.display_name || model.slug,
          efforts: supported,
          defaultEffort: supported.includes(model.default_reasoning_level) ? model.default_reasoning_level : null,
        };
      });
    if (models.length) return { models, error: null };
  } catch {
    // Los ajustes guardados siguen visibles si Codex no devuelve un catálogo.
  }
  return { models: [], error: 'No se pudo cargar el catálogo de modelos de Codex.' };
}

export function createModelCatalog(root) {
  let pending;
  let refreshAfter = 0;
  return () => {
    if (!pending || Date.now() >= refreshAfter) {
      refreshAfter = Infinity;
      pending = readCatalog(root).then((catalog) => {
        refreshAfter = Date.now() + (catalog.error ? 15_000 : 60_000);
        return catalog;
      });
    }
    return pending;
  };
}
