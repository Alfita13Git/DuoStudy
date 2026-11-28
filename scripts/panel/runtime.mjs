import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
export const root = resolve(here, '../..');
export const logDir = join(root, 'scripts/auto/logs');
export const hostname = '127.0.0.1';
export const port = 4317;
export const host = hostname + ':' + port;
export const origin = 'http://' + host;
export const bookmarkHost = 'duostudy.localhost';
export const bookmarkPort = 80;
export const bookmarkOrigin = 'http://' + bookmarkHost;

const canonicalRoot = realpathSync.native(root);
export const checkout = createHash('sha256')
  .update(process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot)
  .digest('hex');

export const windowsPowerShell = process.platform === 'win32'
  ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : null;
