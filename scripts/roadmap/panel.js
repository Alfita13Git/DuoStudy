'use strict';

const data = JSON.parse(document.getElementById('roadmap-data').textContent);
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const byId = new Map(data.modules.map(module => [module.id, module]));
const refreshSwitch = document.getElementById('auto-refresh');
const refreshFragment = '#roadmap?';
const savedView = new URLSearchParams(window.location.hash.startsWith(refreshFragment)
  ? window.location.hash.slice(refreshFragment.length) : '');
refreshSwitch.checked = savedView.get('actualizar') === '1';
let activeTab = tabs.find(tab => refreshSwitch.checked && tab.getAttribute('aria-controls') === savedView.get('vista')) || tabs[0];
let reloadTimer;
const amount = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const dateShort = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateFull = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthShort = new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const svgNamespace = 'http://www.w3.org/2000/svg';
const phaseNames = ['Preparar', 'Implementar', 'Aceptar', 'Revisión', 'Cierre'];
const dayMs = 86400000;
let selectedModule = (refreshSwitch.checked && byId.get(savedView.get('modulo'))) ||
  data.modules.find(module => module.state === 'en curso' || module.state === 'parado') ||
  data.modules.find(module => module.id === data.batch.limit) || data.modules[0];
let zoom = 'week';

const paths = {
  current: 'M12 3v4m0 10v4m9-9h-4M7 12H3m13 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  accepted: 'M4 12h16M4 6h16M4 18h8m3-1 2 2 4-4',
  speed: 'M4 17a8 8 0 1 1 16 0M12 13l4-4',
  done: 'm5 12 4 4L19 6',
  active: 'm8 5 11 7-11 7z',
  paused: 'M9 5v14m6-14v14',
  pending: 'M12 8v5l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  na: 'M5 12h14',
  previous: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7'
};

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function svg(tag, attributes) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function icon(name) {
  const node = svg('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  node.append(svg('path', { d: paths[name] }));
  return node;
}

function shown(value) {
  return value === null || value === undefined || value === '' ? 'sin dato' : String(value);
}

function unknown(message = 'sin dato') {
  return element('p', 'unknown', message);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const parsed = Date.parse(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(parsed) ? parsed : null;
}

function dateText(value, format = dateFull) {
  const parsed = calendarDay(value);
  return parsed === null ? 'sin dato' : format.format(parsed);
}

const states = {
  hecho: ['done', 'Hecho'],
  'en curso': ['active', 'En curso'],
  parado: ['paused', 'Parado'],
  pendiente: ['pending', 'Pendiente']
};

function badge(kind, label) {
  const marker = element('span', 'badge badge--' + kind);
  marker.append(icon(kind), element('span', '', label));
  return marker;
}

function moduleBadge(state, run) {
  if (run?.aceptacion_pendiente) {
    const marker = badge('paused', 'Pendiente de aceptación');
    marker.classList.add('badge--wrap');
    return marker;
  }
  return badge(...(states[state] || ['na', 'sin dato']));
}

function section(title, className = '', heading = 'h2') {
  const card = element('section', 'card ' + className);
  card.append(element(heading, '', title));
  return card;
}

function heading(title, note) {
  const header = element('div', 'section-head');
  const copy = element('div');
  copy.append(element('h2', '', title));
  if (note) copy.append(element('p', 'section-note', note));
  header.append(copy);
  return header;
}

function metric(title, value, symbol, note, lead = false, suffix) {
  const card = element('div', 'card metric' + (lead ? ' metric--lead' : ''));
  const label = element('p', 'metric-label');
  label.append(icon(symbol), element('span', '', title));
  const measure = element('p', 'metric-value numeric' + (value === 'sin dato' ? ' unknown' : ''), value);
  if (suffix) measure.append(element('span', 'metric-suffix', suffix));
  card.append(label, measure);
  if (note) card.append(element('p', 'metric-note', note));
  return card;
}

function moduleButton(module, text = module.id) {
  const button = element('button', 'module-link module-id', text);
  button.type = 'button';
  button.dataset.module = module.id;
  button.setAttribute('aria-label', 'Abrir ficha de ' + module.id + ' · ' + shown(module.title));
  button.addEventListener('click', () => openDetail(module.id));
  return button;
}

function direction(name, label, action) {
  const button = element('button', 'icon-button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  button.addEventListener('click', action);
  return button;
}

function copyCommit(commit, label) {
  const controls = element('div', 'commit-copy');
  const button = element('button', 'commit-copy-button', 'Copiar');
  button.type = 'button';
  button.title = commit.hash;
  button.setAttribute('aria-label', 'Copiar hash de ' + label);
  const status = element('span', 'commit-copy-status');
  status.setAttribute('role', 'status');
  button.addEventListener('click', async () => {
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(commit.hash);
      status.textContent = 'Copiado';
    } catch {
      const field = element('textarea', 'commit-copy-source');
      field.value = commit.hash;
      field.readOnly = true;
      field.tabIndex = -1;
      document.body.append(field);
      try {
        field.select();
        status.textContent = document.execCommand('copy') ? 'Copiado' : 'No se pudo copiar';
      } catch {
        status.textContent = 'No se pudo copiar';
      } finally {
        field.remove();
        button.focus({ preventScroll: true });
      }
    }
  });
  controls.append(button, status);
  return controls;
}

function commitList(commits, moduleDetails = false) {
  if (!Array.isArray(commits) || !commits.length) return unknown();
  const table = element('table', 'data-table');
  const thead = table.createTHead();
  const header = thead.insertRow();
  for (const [name, css] of [['Commit', ''], ['Fecha', 'commit-date-column'], ['Líneas', '']]) {
    const col = element('th', css, name);
    col.scope = 'col';
    header.append(col);
  }
  const tbody = table.createTBody();
  for (const commit of commits) {
    const row = tbody.insertRow();
    const main = row.insertCell();
    main.className = 'commit-main';
    const label = shown(commit.label ?? commit.subject);
    const name = element('p', 'commit-label', label);
    if (commit.hash) name.title = commit.hash;
    main.append(name);
    const when = row.insertCell();
    when.className = 'commit-date-column';
    const date = element('time', 'commit-date', dateText(commit.date));
    if (calendarDay(commit.date) !== null) date.dateTime = commit.date;
    const inlineDate = date.cloneNode(true);
    inlineDate.classList.add('commit-date-inline');
    main.append(inlineDate);
    if (moduleDetails && commit.hash) main.append(copyCommit(commit, label));
    when.append(date);
    const cell = row.insertCell();
    const diff = element('div', 'diff');
    if (moduleDetails && commit.shared) {
      diff.append(element('span', 'unknown', 'sin dato'));
      diff.title = 'Commit compartido. Las líneas por módulo no están individualizadas.';
    } else {
      const additions = element('span', finite(commit.additions) ? 'add' : 'unknown',
        finite(commit.additions) ? '+' + amount.format(commit.additions) : 'sin dato');
      const deletions = element('span', finite(commit.deletions) ? 'del' : 'unknown',
        finite(commit.deletions) ? '−' + amount.format(commit.deletions) : 'sin dato');
      additions.setAttribute('aria-label', finite(commit.additions) ? amount.format(commit.additions) + ' añadidas' : 'Añadidas, sin dato');
      deletions.setAttribute('aria-label', finite(commit.deletions) ? amount.format(commit.deletions) + ' eliminadas' : 'Eliminadas, sin dato');
      diff.append(additions, deletions);
    }
    cell.append(diff);
  }
  return table;
}

function decisionList(decisions) {
  if (!Array.isArray(decisions) || !decisions.length) return unknown();
  const list = element('ul', 'decision-list');
  for (const decision of decisions) {
    const item = element('li');
    const copy = element('div');
    copy.append(element('p', '', shown(decision.text)));
    if (decision.state) copy.append(element('span', 'decision-state', decision.state));
    item.append(element('code', 'reference-chip', shown(decision.id)), copy);
    list.append(item);
  }
  return list;
}

function queueList(queue) {
  if (!Array.isArray(queue)) return unknown();
  const list = element('ul', 'queue-items');
  for (const entry of queue) {
    const item = element('li');
    const kind = entry.state === 'pendiente' ? 'paused' : entry.state === 'resuelta' ? 'done' : 'na';
    item.append(element('code', 'reference-chip', shown(entry.id)), ' ', badge(kind, shown(entry.state)));
    item.append(element('strong', '', shown(entry.question)));
    item.append(element('p', '', 'Recomendación · ' + shown(entry.recommendation)));
    item.append(element('p', 'muted', 'Bloquea · ' + shown(entry.blocks)));
    list.append(item);
  }
  return list;
}

function renderSummary() {
  const panel = document.getElementById('resumen');
  panel.classList.add('panel-stack');
  const idle = data.inProgress === 'Ninguno';
  const stats = element('div', 'stats' + (idle ? ' stats--idle' : ''));
  if (idle) {
    const current = element('section', 'card summary-compact summary-compact--current');
    current.setAttribute('aria-label', 'Módulo en curso');
    const status = element('p');
    status.append(element('strong', '', 'Ninguno'));
    const nextIndex = data.modules.findIndex(module => module.accepted !== true);
    const next = data.modules[nextIndex];
    if (next?.accepted === false) {
      const limitIndex = data.modules.findIndex(module => module.id === data.batch.limit);
      const authorization = limitIndex >= 0 && nextIndex > limitIndex ? ', requiere autorización' : '';
      status.append(' · próximo: ' + next.id + authorization);
    }
    current.append(icon('current'), status);
    panel.append(current);
  } else {
    const inProgress = metric('Módulo en curso', shown(data.inProgress), 'current', '', true);
    const activeModule = byId.get(data.inProgress);
    if (activeModule) {
      const link = moduleButton(activeModule, activeModule.title);
      link.classList.add('metric-note');
      inProgress.append(link);
    }
    stats.append(inProgress);
  }
  const acceptedKnown = finite(data.acceptedCount) && finite(data.total) && data.total > 0;
  const accepted = metric('Módulos aceptados', acceptedKnown ? percent.format(data.acceptedCount / data.total) : 'sin dato',
    'accepted', acceptedKnown ? data.acceptedCount + ' de ' + data.total + ' módulos' : '');
  if (acceptedKnown) {
    const progress = element('progress', 'progress');
    progress.max = data.total;
    progress.value = data.acceptedCount;
    progress.setAttribute('aria-label', 'Progreso del roadmap');
    accepted.append(progress);
  }
  const rate = metric('Ritmo medio', finite(data.rate) ? amount.format(data.rate) : 'sin dato', 'speed',
    data.ratePeriod, false, finite(data.rate) ? 'módulos al día' : null);
  stats.append(accepted, rate);

  const columns = element('div', 'summary-columns');
  const commits = element('section', 'card commits-card');
  const commitsHeading = heading('Últimos commits');
  const latest = data.snapshot?.subject ? data.snapshot : data.commits?.[0];
  if (latest) {
    const version = element('p', 'version-label', 'Última versión: ' + shown(latest.subject) + ' · ' + dateText(latest.date));
    if (latest.hash) version.title = latest.hash;
    commitsHeading.append(version);
  }
  commits.append(commitsHeading, commitList(data.commits));
  const side = element('div', 'summary-side');
  const batch = element('section', 'card');
  const batchHead = heading('Tanda');
  const batchState = data.batch.state;
  const blockedRun = byId.get(data.batch.blockedModule)?.run;
  const waitingForBrowser = blockedRun?.aceptacion_pendiente && data.batch.reason === blockedRun.motivo;
  const batchStatus = waitingForBrowser ? moduleBadge('parado', blockedRun) :
    batchState === 'completada' ? badge('done', 'Completada') :
    batchState === 'parada' ? badge('paused', 'Parada') : moduleBadge(batchState);
  batchHead.append(batchStatus);
  batch.append(batchHead);
  const batchData = element('dl', 'batch-data');
  for (const [label, value] of [
    ['Límite', data.batch.limit], ['Autónomo', data.batch.autonomous],
    ['Revisor', data.batch.autonomous === 'Sí' ? 'Codex · doble' : data.batch.reviewer],
    ['Reintentos de pruebas', data.batch.autonomous === 'Sí' ? 1 : data.batch.retries]
  ]) {
    const fact = element('div');
    fact.append(element('dt', '', label), element('dd', '', shown(value)));
    batchData.append(fact);
  }
  batch.append(batchData);
  if (batchState === 'parada' || batchState === 'parado' || data.batch.reason) {
    const blocked = data.batch.blockedModule ? data.batch.blockedModule + ' · ' : '';
    const reason = waitingForBrowser ? 'Aceptación en navegador' : 'Motivo · ' + shown(data.batch.reason);
    batch.append(element('p', 'batch-note', blocked + reason));
  }
  if (data.batch.forcedReviews?.length) {
    batch.append(element('p', 'batch-note', 'Revisión forzada · ' + data.batch.forcedReviews.join(', ')));
  }

  const queueEmpty = Array.isArray(data.queue) && data.queue.length === 0;
  side.append(batch);
  if (queueEmpty) {
    const queue = section('Cola de decisiones', 'summary-compact');
    queue.append(element('p', 'summary-compact-count numeric', '0 pendientes'));
    side.append(queue);
  }
  const open = element('section', 'card');
  open.append(heading('Decisiones pendientes'), decisionList(data.openDecisions));
  side.append(open);
  columns.append(commits, side);
  panel.append(stats, columns);
  if (!queueEmpty) {
    const queue = element('section', 'card');
    queue.append(heading('Cola de decisiones'), queueList(data.queue));
    panel.append(queue);
  }
}

function hasPhase(run) {
  return run && Number.isInteger(run.fase) && run.fase >= 1 && run.fase <= 5;
}

function phaseState(run, index) {
  if (!hasPhase(run)) return ['na', 'sin dato'];
  const phase = index + 1;
  if (phase === 3 && run.aceptacion_pendiente) return ['paused', 'pendiente de aceptación'];
  if (phase === 4 && run.fase >= 4) {
    if (run.revision === 'no aplica') return ['na', 'no aplica'];
    if (run.revision === 'OK') return ['done', 'OK'];
    if (run.revision === 'hallazgos') return ['paused', 'hallazgos'];
    if (run.revision === 'pendiente' && run.fase > 4) return ['pending', 'pendiente'];
  }
  if (run.estado === 'hecho' || phase < run.fase) return ['done', 'hecho'];
  if (phase === run.fase && run.estado === 'en curso') return ['active', 'en curso'];
  if (phase === run.fase && run.estado === 'parado') return ['paused', 'parado'];
  return ['pending', 'pendiente'];
}

let syncPhaseScroll = () => {};

function renderPhases() {
  const panel = document.getElementById('fases');
  const board = element('section', 'card phase-board');
  const head = heading('Fases por módulo', 'Abre una ficha desde el identificador del módulo.');
  const legend = element('div', 'legend');
  legend.setAttribute('aria-label', 'Estados de los módulos');
  for (const [kind, title] of Object.values(states)) legend.append(badge(kind, title));
  const scroll = element('div', 'phase-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Columnas de módulos, desplazamiento horizontal');
  const stepX = () => Math.max(150, scroll.clientWidth - 100);
  const prev = direction('previous', 'Ver módulos anteriores', () => scroll.scrollBy(-stepX(), 0));
  const next = direction('next', 'Ver módulos siguientes', () => scroll.scrollBy(stepX(), 0));
  syncPhaseScroll = () => {
    prev.disabled = scroll.scrollLeft < 2;
    next.disabled = scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 2;
  };
  const controls = element('div', 'scroll-tools');
  controls.append(prev, next);
  head.append(controls);

  const track = element('div', 'phase-track');
  let currentGroup;
  let groupCards;
  for (const module of data.modules) {
    const group = shown(module.group);
    if (group !== currentGroup) {
      currentGroup = group;
      const container = element('section', 'phase-group');
      groupCards = element('div', 'phase-group-cards');
      container.append(element('h3', 'phase-group-title', group), groupCards);
      track.append(container);
    }
    const card = element('article', 'phase-card phase-card--' + (states[module.state] || ['na'])[0]);
    card.append(moduleButton(module), element('p', 'phase-name', shown(module.title)), moduleBadge(module.state, module.run));
    const list = element('ol', 'phase-steps');
    list.setAttribute('aria-label', 'Cinco pasos de ' + module.id);
    phaseNames.forEach((name, index) => {
      const [kind, status] = phaseState(module.run, index);
      const step = element('li', 'step step--' + kind, index + 1);
      step.title = name + ' · ' + status;
      step.setAttribute('aria-label', step.title);
      list.append(step);
    });
    card.append(list);
    if (!hasPhase(module.run)) card.append(element('p', 'phase-steps-note', 'Fases · sin dato'));
    if (module.run?.revision_forzada) card.append(element('p', 'phase-steps-note', 'Revisión forzada'));
    groupCards.append(card);
  }
  scroll.append(track);
  const help = element('p', 'phase-help', '1 Preparar · 2 Implementar · 3 Aceptar · 4 Revisión · 5 Cierre');
  board.append(head, legend, scroll, help);
  panel.append(board);
  scroll.addEventListener('scroll', syncPhaseScroll, { passive: true });
  window.addEventListener('resize', syncPhaseScroll);
}

function zoomScale(dates) {
  const first = Math.min(...dates);
  const last = Math.max(...dates);
  const ticks = [];
  if (zoom === 'month') {
    let cursor = new Date(first);
    cursor = Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
    const start = cursor;
    while (cursor <= last) {
      ticks.push({ value: cursor, label: monthShort.format(cursor) });
      const previous = new Date(cursor);
      cursor = Date.UTC(previous.getUTCFullYear(), previous.getUTCMonth() + 1, 1);
    }
    return { start, end: cursor, ticks, pixels: 17 };
  }
  const interval = zoom === 'week' ? 7 : 1;
  const offset = zoom === 'week' ? (new Date(first).getUTCDay() + 6) % 7 : 0;
  const start = first - offset * dayMs;
  let cursor = start;
  while (cursor <= last) {
    ticks.push({ value: cursor, label: dateShort.format(cursor) });
    cursor += interval * dayMs;
  }
  return { start, end: cursor, ticks, pixels: zoom === 'week' ? 38 : 68 };
}

function timelineRow(entry, scale, width) {
  const row = element('div', 'timeline-row');
  const label = element('div', 'timeline-label');
  label.append(moduleButton(entry.module), element('span', 'timeline-module', shown(entry.module.title)));
  const plot = element('div', 'timeline-plot');
  const picture = svg('svg', { viewBox: '0 0 ' + width + ' 56', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const x = time => (time - scale.start) / dayMs * scale.pixels;
  for (const tick of scale.ticks) {
    picture.append(svg('line', { x1: x(tick.value), x2: x(tick.value), y1: 0, y2: 56, stroke: '#dbe6d8' }));
  }
  const anchor = x(entry.start ?? entry.end);
  const end = entry.start === null || entry.end === null ? null : x(entry.end + dayMs);
  const bar = end === null ? 9 : end - anchor - 5;
  const shared = entry.module.commits.find(commit => commit.shared);
  const status = shared ? ' · ' + shown(shared.label ?? shared.version) : '';
  const range = entry.start === entry.end ? dateShort.format(entry.start) :
    dateText(entry.module.start, dateShort) + ' – ' + dateText(entry.module.end, dateShort);
  const rowText = range + status;
  plot.title = shared?.hash ? rowText + '\n' + shared.hash : rowText;
  if (end === null) {
    const center = anchor + scale.pixels / 2;
    picture.append(svg('path', { d: 'M' + center + ' 10l6 6-6 6-6-6z', fill: '#4e7555' }));
  } else {
    picture.append(svg('rect', {
      x: anchor + 2, y: 9, width: Math.max(bar, 5), height: 17, rx: 5,
      fill: shared ? '#bfd8a5' : '#b6e18e', stroke: '#4a7a38', 'stroke-width': 1
    }));
  }
  plot.append(picture);
  const text = element('span', 'timeline-plot-label', rowText);
  const estimatedText = rowText.length * 6.4;
  text.style.marginLeft = Math.max(1, Math.min(anchor + 2, width - estimatedText - 4)) + 'px';
  plot.append(text);
  row.append(label, plot);
  return row;
}

const narrowTimeline = window.matchMedia('(max-width: 600px)');
let timelineObserver;
let syncTimelineLayout = () => {};

function renderTimeline() {
  const panel = document.getElementById('tiempo');
  const card = element('section', 'card');
  const head = heading('Línea de tiempo', 'Fechas documentadas del módulo. Los módulos con la misma versión comparten el commit.');
  const controls = element('div', 'zoom-tools');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Escala de la línea de tiempo');
  for (const [key, title] of [['day', 'Día'], ['week', 'Semana'], ['month', 'Mes']]) {
    const button = element('button', '', title);
    button.type = 'button';
    button.dataset.zoom = key;
    button.setAttribute('aria-pressed', String(zoom === key));
    button.addEventListener('click', () => {
      if (zoom === key) return;
      zoom = key;
      renderTimeline();
      panel.querySelector('[data-zoom="' + key + '"]').focus();
    });
    controls.append(button);
  }
  const tools = element('div', 'timeline-tools');
  tools.append(controls);
  head.append(tools);
  card.append(head);
  const dated = [];
  const undated = [];
  for (const module of data.modules) {
    const start = calendarDay(module.start);
    const end = calendarDay(module.end);
    if (start === null && end === null || start !== null && end !== null && end < start) {
      undated.push(module);
    } else {
      dated.push({ module, start, end });
    }
  }
  if (dated.length) {
    const dates = dated.flatMap(record => [record.start, record.end]).filter(value => value !== null);
    const scale = zoomScale(dates);
    const width = (scale.end - scale.start) / dayMs * scale.pixels;
    const scroll = element('div', 'timeline-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Gráfico de fechas, desplazamiento horizontal');
    const hint = element('p', 'timeline-scroll-hint', 'Desliza para ver más fechas.');
    hint.id = 'timeline-scroll-hint';
    const grid = element('div', 'timeline-grid');
    grid.style.setProperty('--chart-width', width + 'px');
    const ruler = element('div', 'timeline-row');
    const ticks = element('div', 'timeline-scale');
    for (const tick of scale.ticks) {
      const label = element('span', 'timeline-tick', tick.label);
      label.style.left = (tick.value - scale.start) / dayMs * scale.pixels + 'px';
      ticks.append(label);
    }
    ruler.append(element('div', 'timeline-label', monthYear.format(scale.start)), ticks);
    grid.append(ruler);
    for (const entry of dated) grid.append(timelineRow(entry, scale, width));
    scroll.append(grid);
    const arrows = element('div', 'scroll-tools');
    arrows.setAttribute('role', 'group');
    arrows.setAttribute('aria-label', 'Desplazar la línea de tiempo');
    const delta = () => Math.max(90, scroll.clientWidth - 110);
    const previous = direction('previous', 'Ver fechas anteriores', () => scroll.scrollBy(-delta(), 0));
    const next = direction('next', 'Ver fechas siguientes', () => scroll.scrollBy(delta(), 0));
    arrows.append(previous, next);
    tools.append(arrows);
    const adjustArrows = () => {
      const overflows = scroll.scrollWidth > scroll.clientWidth + 2;
      arrows.hidden = !overflows;
      hint.hidden = !overflows || !narrowTimeline.matches;
      if (hint.hidden) scroll.removeAttribute('aria-describedby');
      else scroll.setAttribute('aria-describedby', hint.id);
      previous.disabled = scroll.scrollLeft < 2;
      next.disabled = scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 2;
    };
    let centerOnOpen = true;
    const firstDateX = (Math.min(...dates) - scale.start) / dayMs * scale.pixels + scale.pixels / 2;
    syncTimelineLayout = () => {
      const viewport = scroll.clientWidth;
      if (!viewport) return;

      if (narrowTimeline.matches) {
        const labelWidth = ruler.firstElementChild.getBoundingClientRect().width;
        const halfPlot = Math.max(0, (viewport - labelWidth) / 2);
        // Give the first date room to reach the midpoint even at the edge of a scale.
        const leadingSpace = Math.max(0, halfPlot - firstDateX);
        const trailingSpace = Math.max(0, halfPlot - (width - firstDateX));
        grid.style.setProperty('--chart-leading-space', leadingSpace + 'px');
        grid.style.setProperty('--chart-trailing-space', trailingSpace + 'px');
        if (centerOnOpen) {
          scroll.scrollLeft = leadingSpace + firstDateX - halfPlot;
          centerOnOpen = false;
        }
      } else {
        grid.style.removeProperty('--chart-leading-space');
        grid.style.removeProperty('--chart-trailing-space');
        centerOnOpen = true;
      }
      adjustArrows();
    };
    scroll.addEventListener('scroll', adjustArrows, { passive: true });
    const observer = new ResizeObserver(syncTimelineLayout);
    timelineObserver?.disconnect();
    timelineObserver = observer;
    observer.observe(scroll);
    card.append(hint, scroll);
  } else {
    card.append(unknown());
  }
  if (undated.length) {
    const details = element('details', 'unknown-modules');
    details.open = panel.querySelector('.unknown-modules')?.open ?? false;
    details.append(element('summary', '', 'Módulos sin fecha · ' + undated.length));
    const links = element('div', 'unknown-module-list');
    for (const module of undated) links.append(moduleButton(module, module.id + ' · sin dato'));
    details.append(links);
    card.append(details);
  }
  panel.replaceChildren(card);
  syncTimelineLayout();
}

function detailList(values) {
  if (!Array.isArray(values) || !values.length) return unknown();
  const list = element('ul', 'detail-list');
  for (const value of values) list.append(element('li', '', shown(value)));
  return list;
}

function detailSection(title, contents) {
  const block = section(title, 'detail-section', 'h3');
  block.append(contents);
  return block;
}

function renderDetail(focusTarget) {
  const panel = document.getElementById('ficha');
  panel.classList.add('panel-stack');
  if (!selectedModule) {
    panel.replaceChildren(unknown());
    return;
  }
  const module = selectedModule;
  const position = data.modules.indexOf(module);
  const chapter = element('section', 'card detail-head');
  const head = element('div', 'section-head');
  head.append(element('p', 'module-filter-label', 'Módulo'));
  const selector = element('div', 'module-picker');
  const previous = direction('previous', 'Módulo anterior', () => {
    selectedModule = data.modules[position - 1];
    renderDetail('previous');
  });
  const next = direction('next', 'Módulo siguiente', () => {
    selectedModule = data.modules[position + 1];
    renderDetail('next');
  });
  previous.disabled = position === 0;
  next.disabled = position === data.modules.length - 1;
  const options = element('select');
  options.setAttribute('aria-label', 'Selecciona un módulo');
  for (const choice of data.modules) {
    const option = element('option', '', choice.id + ' · ' + shown(choice.title));
    option.value = choice.id;
    options.append(option);
  }
  options.value = module.id;
  options.addEventListener('change', () => {
    selectedModule = byId.get(options.value);
    renderDetail('select');
  });
  selector.append(previous, options, next);
  head.append(selector);
  const title = element('div', 'module-title');
  const name = element('h2', '', shown(module.title));
  name.tabIndex = -1;
  title.append(element('div', 'module-id', module.id), name, element('p', '', shown(module.criterion)));
  const meta = element('div', 'module-overview');
  meta.append(moduleBadge(module.state, module.run), element('span', '', shown(module.group)));
  if (module.run) {
    meta.append(element('span', '', 'Fase ' + shown(module.run.fase) + ' de 5'),
      element('span', '', 'Pruebas · ' + shown(module.run.pruebas)));
  }
  chapter.append(head, title, meta);
  const columns = element('div', 'detail-columns');
  const first = element('div', 'detail-column');
  const second = element('div', 'detail-column');
  first.append(detailSection('Qué incluye', detailList(module.includes)),
    detailSection('Verificación', detailList(module.verification)),
    detailSection('Dependencias', detailList(module.dependencies)));
  const review = element('div');
  const status = module.review?.status;
  if (status) {
    const variant = status.toLowerCase() === 'ok' ? 'done' : status.toLowerCase() === 'hallazgos' ? 'paused' : 'na';
    review.append(badge(variant, status));
    if (module.review.text) review.append(element('p', 'review-text', module.review.text));
  } else {
    review.append(unknown());
  }
  if (module.run?.revision_forzada) review.append(element('p', 'detail-key', 'Revisión forzada'));
  second.append(detailSection('Commits', commitList(module.commits, true)),
    detailSection('Revisión', review), detailSection('Decisiones relacionadas', decisionList(module.decisions)));
  columns.append(first, second);
  panel.replaceChildren(chapter, columns);
  rememberView();
  if (focusTarget) {
    const target = { heading: name, previous, next, select: options }[focusTarget];
    (target.disabled ? options : target).focus({ preventScroll: true });
  }
}

function rememberView() {
  const url = new URL(window.location.href);
  if (refreshSwitch.checked) {
    const state = new URLSearchParams({ actualizar: '1', vista: activeTab.getAttribute('aria-controls') });
    if (selectedModule) state.set('modulo', selectedModule.id);
    url.hash = refreshFragment + state;
  } else if (url.hash.startsWith(refreshFragment)) {
    url.hash = '';
  }
  if (url.href !== window.location.href) history.replaceState(history.state, '', url);
}

function scheduleReload() {
  window.clearTimeout(reloadTimer);
  rememberView();
  if (refreshSwitch.checked) {
    reloadTimer = window.setTimeout(() => {
      rememberView();
      window.location.reload();
    }, 30_000);
  }
}

function selectTab(tab, focus = true) {
  activeTab = tab;
  for (const item of tabs) {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
  }
  if (focus) tab.focus({ preventScroll: true });
  if (tab.id === 'tab-fases') syncPhaseScroll();
  if (tab.id === 'tab-tiempo') syncTimelineLayout();
  rememberView();
}

function openDetail(id) {
  selectedModule = byId.get(id);
  selectTab(document.getElementById('tab-ficha'), false);
  renderDetail('heading');
  document.querySelector('.detail-head').scrollIntoView({ block: 'nearest' });
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const position = tabs.indexOf(tab);
    const targets = {
      ArrowRight: (position + 1) % tabs.length,
      ArrowLeft: (position + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    selectTab(tabs[targets[event.key]]);
  });
}

renderSummary();
renderPhases();
renderTimeline();
renderDetail();
selectTab(activeTab, false);
refreshSwitch.addEventListener('change', scheduleReload);
refreshSwitch.closest('label').hidden = false;
scheduleReload();
