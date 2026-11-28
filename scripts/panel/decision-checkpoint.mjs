import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDecisionResponses } from './inbox.mjs';
import { executorLocked } from './jobs.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const logDir = join(root, 'scripts', 'auto', 'logs');
try {
  if (!executorLocked(logDir)) throw new Error('El registro de respuestas en un punto seguro requiere el candado de la tanda.');
  const responses = createDecisionResponses(root, logDir, () => true);
  console.log(JSON.stringify(responses.atCheckpoint()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
