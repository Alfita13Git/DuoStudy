import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRoadmap } from './data.mjs';

const source = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(source, '../..');
const output = resolve(root, 'docs/roadmap.html');

function readSource(name) {
  return readFileSync(resolve(source, name), 'utf8').replaceAll('\r\n', '\n');
}

function replaceSlot(text, marker, value) {
  const offset = text.indexOf(marker);
  if (offset < 0 || offset !== text.lastIndexOf(marker)) {
    throw new Error('La plantilla debe contener exactamente una marca ' + marker);
  }
  return text.slice(0, offset) + value + text.slice(offset + marker.length);
}

function loadNunito() {
  const fontDir = resolve(root, 'frontend/public/fonts');
  const font = resolve(fontDir, 'Nunito-Variable.ttf');
  if (!existsSync(font)) return '';

  const license = readFileSync(resolve(fontDir, 'OFL.txt'), 'utf8');
  const data = readFileSync(font).toString('base64');
  return [
    '/*',
    license.trim().split('\n').map((line) => line.trimEnd()).join('\n'),
    '*/',
    '@font-face {',
    '  font-family: Nunito;',
    '  src: url("data:font/ttf;base64,' + data + '") format("truetype");',
    '  font-weight: 200 1000;',
    '  font-style: normal;',
    '  font-display: swap;',
    '}',
  ].join('\n');
}

const { commits, ...data } = readRoadmap(root);
const [flag, stopReason, stopModule] = process.argv.slice(2);
if (flag === '--pausa-tanda' && stopReason) {
  data.batch = {
    ...data.batch,
    state: 'parada',
    reason: stopReason,
    blockedModule: data.modules.some(({ id }) => id === stopModule) ? stopModule : null,
  };
}
const latest = commits[0];
const snapshot = latest ? { short: latest.short, date: latest.date } : null;
const json = JSON.stringify({ ...data, commits, snapshot })
  .replaceAll('<', '\\u003c')
  .replaceAll('\u2028', '\\u2028')
  .replaceAll('\u2029', '\\u2029');

const style = replaceSlot(readSource('panel.css'), '/* NUNITO_FONT */', loadNunito());
const script = readSource('panel.js');
const parts = [
  ['<!-- INLINE_STYLE -->', '<style>\n' + style.trimEnd() + '\n</style>'],
  ['<!-- INLINE_DATA -->', '<script type="application/json" id="roadmap-data">' + json + '</script>'],
  ['<!-- INLINE_SCRIPT -->', '<script>\n' + script.trimEnd() + '\n</script>'],
];
let html = readSource('page.html');
for (const [marker, value] of parts) html = replaceSlot(html, marker, value);
html = html.trimEnd() + '\n';

if (existsSync(output) && readFileSync(output, 'utf8') === html) {
  console.log('docs/roadmap.html ya está actualizado.');
} else {
  const temporary = output + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, html, 'utf8');
    renameSync(temporary, output);
  } finally {
    rmSync(temporary, { force: true });
  }
  console.log('Regenerado docs/roadmap.html (' + data.total + ' módulos).');
}
