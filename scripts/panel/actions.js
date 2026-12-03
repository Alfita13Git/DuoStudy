(() => {
  'use strict';

  const root = document.getElementById('duostudy-actions');
  const session = document.getElementById('duostudy-panel-session');
  if (!root || !session) return;
  const { token, origin } = JSON.parse(session.textContent);
  if (typeof token !== 'string' || !token || location.origin !== origin) return;

  const get = name => root.querySelector('#local-' + name);
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const settingsForm = get('settings');
  const settingsDialog = get('ajustes');
  const phases = ['Preparar', 'Implementar', 'Aceptar', 'Revisar', 'Cerrar'];
  const phaseTitles = ['Preparación', 'Implementación', 'Aceptación', 'Revisión', 'Cierre'];
  const reviewStops = new Set(['revision_desacuerdo', 'hallazgos_persistentes']);
  const effortLabels = {
    default: 'Predeterminado', none: 'Ninguno', minimal: 'Mínimo', low: 'Bajo',
    medium: 'Medio', high: 'Alto', xhigh: 'Muy alto', max: 'Máximo', ultra: 'Ultra',
  };
  const signatures = new Map();
  const drafts = new Map();
  const controls = new Map();
  const reloadSessionKey = 'duostudy-panel-renovando-sesion';
  let state;
  let connected = false;
  let pendingAction;
  let confirmation;
  let readId = 0;
  let settingsEdited = false;
  let lastFinishedJob;

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function setText(element, value = '') {
    if (element.textContent !== value) element.textContent = value;
  }

  function showText(name, value) {
    const element = get(name);
    element.hidden = !value;
    setText(element, value);
  }

  function replaceRows(name, data, renderRow) {
    const signature = JSON.stringify(data);
    if (signatures.get(name) === signature) return;
    get(name).replaceChildren(...data.map(renderRow));
    signatures.set(name, signature);
  }

  function selectTab(tab, focus = false) {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
    }
    const anchor = get(tab.id === 'local-tab-ejecucion' ? 'status-execution' : 'status-home');
    const toolbar = get('status-toolbar');
    if (anchor.nextElementSibling !== toolbar) anchor.after(toolbar);
    if (focus) tab.focus();
    try { sessionStorage.setItem('duostudy-panel-view', tab.id); } catch {}
  }

  function openInbox() {
    selectTab(get('tab-pendientes'), true);
  }

  function openSettings() {
    if (!settingsDialog.open) settingsDialog.showModal();
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      const at = tabs.indexOf(tab);
      const next = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length,
        Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(tabs[next], true);
    });
  }

  function feedback(message, error = false) {
    const name = settingsDialog.open ? 'settings-feedback' : 'feedback';
    showText(name, message);
    get(name).classList.toggle('local-error', error);
    return get(name);
  }

  async function request(path, payload) {
    const headers = { 'X-Panel-Token': token };
    const options = { headers, cache: 'no-store', mode: 'same-origin' };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch('/api/' + path, options);
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.message || 'El servidor rechazó la operación.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function refresh() {
    const id = ++readId;
    let latest;
    try {
      latest = await request('state');
    } catch (error) {
      if (id !== readId) return;
      connected = false;
      if (error.status === 403) {
        try {
          if (!sessionStorage.getItem(reloadSessionKey)) {
            sessionStorage.setItem(reloadSessionKey, 'sí');
            location.reload();
            return;
          }
        } catch {}
      }
      showText('connection', error.status === 403
        ? 'La sesión del panel caducó. Recarga esta página para reconectar.'
        : (error.status ? error.message : 'No se pudo actualizar la tanda.') +
          ' Se intentará de nuevo en unos segundos.');
      renderControls();
      return;
    }
    if (id !== readId) return;
    state = latest;
    connected = true;
    try { sessionStorage.removeItem(reloadSessionKey); } catch {}
    showText('connection', '');
    render();
  }

  async function act(path, payload, done) {
    if (pendingAction || !state || !connected) return;
    pendingAction = path;
    confirmation = undefined;
    const previousJob = state.job?.uuid;
    readId++;
    feedback('');
    renderControls();
    try {
      const result = await request(path, payload);
      if (done) done();
      if (path === 'resolve-stop') {
        confirmation = { id: payload.id, previousJob };
        showText('feedback', 'Comprobando si ' + payload.id + ' puede reanudarse…');
      } else {
        feedback(result.message || 'Cambios guardados.');
      }
      await refresh();
    } catch (error) {
      feedback(error.message, true).scrollIntoView({ block: 'nearest' });
      await refresh();
    } finally {
      pendingAction = undefined;
      renderControls();
    }
  }

  function getBatch() {
    const limit = state.modules.findIndex(({ id }) => id === state.settings.limit);
    return state.modules.slice(0, limit + 1);
  }

  function findModule(id) {
    return state.modules.find(module => module.id === id);
  }

  function phaseName(phase) {
    return phases[phase - 1] || '';
  }

  function summary(module) {
    return module?.overview || module?.criterion || '';
  }

  function isRunning() {
    return Boolean(state?.job?.active || state?.job?.status === 'arrancando' || state?.locked || autoWaiting());
  }

  function autoWaiting() {
    const quota = state?.quota;
    return quota?.active && ['espera_5h', 'cuota_no_verificable'].includes(quota.status);
  }

  function scheduleFor(id) {
    const scheduled = state.plan?.modules?.[id];
    if (state.resumableDecisions?.includes(id) && scheduled?.status === 'requiere_atencion') return null;
    return scheduled;
  }

  function currentModule(batch) {
    if (isRunning()) {
      const active = autoWaiting() && state.quota?.moduleId ||
        (state.execution ? state.execution.moduleId : state.plan?.activeModule);
      return batch.find(({ id }) => id === active);
    }
    const incomplete = batch.filter(({ id }) => state.runs[id]?.estado !== 'hecho');
    return incomplete.find(({ id }) => scheduleFor(id)?.status === 'disponible' && !blockedModule(id)) ||
      incomplete.find(({ id }) => !blockedModule(id)) || incomplete[0];
  }

  function badge(text, kind) {
    return node('span', 'badge badge--' + kind + ' badge--wrap', text);
  }

  function setPill(label, kind) {
    const pill = get('job');
    pill.className = 'badge badge--' + kind;
    setText(pill, label);
  }

  function hasBlockingDecision(moduleId) {
    return state.decisions.some(decision => decision.state === 'pendiente' && decision.affected?.includes(moduleId));
  }

  function buildPhaseRow({ phase, title, label, kind }) {
    const row = node('li', 'local-phase-' + kind);
    const indicator = node('span', 'local-phase-icon', kind === 'done' ? '✓' : String(phase));
    indicator.setAttribute('aria-hidden', 'true');
    if (kind === 'active' || kind === 'paused') row.setAttribute('aria-current', 'step');
    row.append(indicator, node('strong', '', title), node('span', 'local-phase-status', label));
    return row;
  }

  function setMeter(name, maximum, value) {
    const meter = get(name);
    meter.max = maximum || 1;
    meter.value = value;
  }

  function renderExecution(batch, done, module) {
    const run = state.runs[module?.id];
    const job = state.job;
    const execution = state.execution;
    const scheduled = scheduleFor(module?.id);
    const quota = state.quota || {};
    const running = isRunning();
    const waiting = running ? run?.reintento : null;
    const quotaWaiting = autoWaiting() || (!running && Boolean(module) && quota.status === 'espera_5h');
    const weeklyLimit = Boolean(module) && !running && quota.status === 'limite_semanal';
    const weeklyMinimum = quota.limits?.weekly ?? 1;
    const fiveHourMinimum = quota.limits?.fiveHour ?? 3;
    const startError = !running && job?.status === 'error_arranque';
    const stopped = !running && run?.estado === 'parado' && Boolean(run.parada_dura) &&
      !state.resumableDecisions?.includes(module?.id);
    const globalStop = !running && job?.status === 'parada dura';
    const blocker = state.pending.find(entry => entry.module === module?.id || globalStop && entry.module === '—');
    const decisionBlocked = Boolean(module && hasBlockingDecision(module.id));
    const dependencyBlocked = scheduled?.status === 'espera_dependencias' || Boolean(module?.blockedBy?.length);
    const needsAttention = !running && (stopped || globalStop || decisionBlocked || dependencyBlocked);
    const phase = (quotaWaiting && quota.moduleId === module?.id && quota.phase) ||
      (module && execution?.moduleId === module.id && execution.phase) || run?.fase || (running ? null : 1);
    const label = module ? [module.id, phaseName(phase)].filter(Boolean).join(' · ') : 'Hasta ' + state.settings.limit;
    let reason;
    let nextStep;
    let showInbox = false;
    setText(get('mode'), state.settings.autonomous === 'sí' ? 'Modo autónomo' : 'Modo manual');

    if (startError) {
      setPill('Error de arranque', 'paused');
      setText(get('next'), 'La tanda no pudo arrancar.');
      reason = job.message;
      nextStep = job.nextStep || 'Corrige el problema indicado y pulsa Continuar para volver a intentarlo.';
    } else if (quotaWaiting) {
      setPill(quota.status === 'espera_5h' ? 'Esperando cuota' : 'Cuota no verificable', 'paused');
      const nextRead = running ? dateTime(quota.nextCheck) : '';
      setText(get('next'), label + (nextRead ? ' · Próxima lectura ' + nextRead : ''));
      reason = quota.reason;
      nextStep = (nextRead ? 'Próxima lectura ' + nextRead + '. ' : '') +
        'Puedes continuar cuando quede más del ' + fiveHourMinimum + ' % en 5 h y más del ' +
        weeklyMinimum + ' % semanal.';
    } else if (waiting) {
      setPill('En espera', 'paused');
      const nextCheck = dateTime(waiting.hasta);
      setText(get('next'), label + ' · Reintento ' + waiting.intento + ' de ' + waiting.maximo);
      reason = waiting.motivo;
      nextStep = nextCheck ? 'El ejecutor volverá a intentarlo el ' + nextCheck + '.' : 'El ejecutor volverá a intentarlo.';
    } else if (running) {
      const starting = job?.status === 'arrancando';
      setPill(job?.stopping ? 'Deteniendo' : starting ? 'Arrancando' : 'En ejecución', 'active');
      setText(get('next'), module ? label + ' · ' + module.title : starting
        ? 'Preparando Codex y el ejecutor.' : 'El ejecutor está buscando el siguiente paso.');
    } else if (weeklyLimit) {
      setPill('Límite semanal', 'paused');
      setText(get('next'), label + (job ? ' · Tanda detenida' : ' · Tanda en espera'));
      reason = quota.reason;
      nextStep = 'Pulsa Continuar cuando quede más del ' + weeklyMinimum + ' % semanal y más del ' +
        fiveHourMinimum + ' % en 5 h.';
    } else if (needsAttention) {
      setPill(dependencyBlocked ? 'Espera dependencias' : decisionBlocked ? 'Decisión pendiente' : 'Detenida', 'paused');
      setText(get('next'), label + ' · Requiere tu intervención');
      reason = blocker?.reason || scheduled?.reason || (decisionBlocked
        ? 'Una decisión pendiente afecta a este módulo.' : run?.motivo || job?.message);
      showInbox = Boolean(blocker || decisionBlocked || dependencyBlocked);
      nextStep = blocker?.action || (decisionBlocked ? 'Abre Pendientes para revisar la recomendación y responder.'
        : dependencyBlocked ? 'Revisa las decisiones y los módulos que deben completarse antes de este.'
          : job?.nextStep || 'Corrige el motivo indicado y pulsa Continuar.');
    } else if (!module) {
      setPill('Completada', 'done');
      setText(get('next'), 'Se cerraron todos los módulos autorizados.');
    } else if (job?.status === 'pausa solicitada') {
      setPill('Pausada', 'paused');
      setText(get('next'), label + ' · Punto guardado');
      nextStep = 'Pulsa Continuar para retomar la tanda.';
    } else if (job?.status === 'interrumpida' || run?.estado === 'en curso') {
      setPill('Interrumpida', 'paused');
      setText(get('next'), label + ' · Retoma desde el punto guardado');
    } else {
      setPill('Lista', 'pending');
      setText(get('next'), label + ' · Hasta ' + state.settings.limit);
    }

    const activity = execution?.lastActivityAt || run?.actualizado;
    const activityText = dateTime(activity, activityDateFormatter);
    get('last-activity').hidden = !activityText;
    get('activity-time').dateTime = activityText ? new Date(activity).toISOString() : '';
    setText(get('activity-time'), activityText);
    setText(get('current-title'), module ? [module.id, phaseTitles[phase - 1]].filter(Boolean).join(' · ')
      : startError ? 'Error al iniciar' : running ? 'Buscando el siguiente paso'
        : needsAttention ? 'Tanda detenida' : 'Tanda completada');
    showText('current-context', module?.title);
    get('status-toolbar').dataset.compact = String(Boolean(module && !startError && !weeklyLimit &&
      (quotaWaiting || (running && !waiting) || needsAttention)));
    showText('current-activity', running && !quotaWaiting && !waiting ? execution?.message : '');
    const tracking = Boolean(module && phase);
    const percent = tracking && execution?.moduleId === module.id && Number.isInteger(execution.percent)
      ? execution.percent : tracking ? (phase - 1) * 20 : null;
    get('execution-progress').hidden = percent === null;
    if (percent !== null) {
      setMeter('execution-meter', 100, percent);
      setText(get('execution-module'), module.id + ' · ');
      setText(get('execution-value'), percent + ' % por hitos');
    }
    const remaining = quotaWaiting || weeklyLimit ? [
      [quota.fiveHour?.remaining, 'en 5 h'], [quota.weekly?.remaining, 'esta semana'],
    ].filter(([value]) => Number.isFinite(value))
      .map(([value, period]) => percentFormatter.format(value / 100) + ' ' + period).join(' · ') : '';
    const work = (execution?.moduleId === module?.id ? execution?.events : null) || [];
    const latestWork = work.length ? work : (execution?.message && activity ? [{ message: execution.message, at: activity }] : []);
    get('work-log').hidden = !latestWork.length;
    replaceRows('work-events', latestWork, event => node('li', 'local-note',
      [dateTime(event.at, activityDateFormatter), event.message].filter(Boolean).join(' · ')));
    showText('codex', job?.desktop?.message);
    get('current-note').hidden = !(reason || remaining || nextStep || showInbox);
    showText('current-reason', reason);
    showText('current-quota', remaining);
    showText('current-step', nextStep);
    get('see-pending').hidden = !showInbox;
    const destination = decisionBlocked ? 'decisions' : blocker ? 'incidents' : 'progress';
    get('see-pending').dataset.target = destination;
    setText(get('see-pending'), { decisions: 'Ver decisiones', incidents: 'Ver incidencias', progress: 'Ver progreso' }[destination]);
    replaceRows('phases', module ? phases.map((title, index) => {
      const step = index + 1;
      if (step < phase) return { phase: step, title, label: 'Completada', kind: 'done' };
      if (step === phase) {
        if (quotaWaiting || waiting || weeklyLimit) return { phase: step, title, label: 'En espera', kind: 'paused' };
        if (needsAttention || startError) return { phase: step, title, label: 'Detenida', kind: 'paused' };
        return { phase: step, title, label: running ? 'En curso' : 'Siguiente', kind: 'active' };
      }
      return { phase: step, title, label: 'Por hacer', kind: 'pending' };
    }) : [], buildPhaseRow);

    setText(get('batch-value'), String(done));
    setText(get('batch-total'), 'de ' + batch.length);
    const held = batch.filter(({ id }) => blockedModule(id)).length;
    setText(get('batch-note'), 'Límite autorizado · ' + state.settings.limit +
      (held ? ' · ' + held + (held === 1 ? ' módulo bloqueado' : ' módulos bloqueados') : ''));
    const next = module && batch.find(({ id }) => id !== module.id && state.runs[id]?.estado !== 'hecho' && !blockedModule(id));
    get('next-module').hidden = !next;
    setText(get('next-module-title'), next ? next.id + ' · ' + next.title : '');
    setText(get('next-module-context'), summary(next));
  }

  function blockedModule(id) {
    if (state.runs[id]?.estado === 'hecho') return false;
    return ['espera_dependencias', 'requiere_atencion'].includes(scheduleFor(id)?.status) ||
      Boolean(findModule(id)?.blockedBy?.length) ||
      (Boolean(state.runs[id]?.parada_dura) && !state.resumableDecisions?.includes(id)) || hasBlockingDecision(id);
  }

  const dateFormatter = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
  const activityDateFormatter = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const percentFormatter = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });

  function dateTime(value, formatter = dateFormatter) {
    const time = value && new Date(value);
    return time && Number.isFinite(time.getTime()) ? formatter.format(time) : '';
  }

  function renderQuota() {
    const quota = state.quota || {};
    const [label, kind] = {
      lista: ['Verificada', 'done'],
      espera_5h: [quota.active ? 'En espera' : 'Cuota de 5 h baja', 'paused'],
      limite_semanal: ['Límite semanal', 'paused'],
      cuota_no_verificable: ['Cuota no verificable', 'paused'],
      inactiva: ['Sin comprobar', 'pending'],
    }[quota.status] || ['Sin comprobar', 'pending'];
    const status = get('quota-status');
    status.className = 'badge badge--' + kind;
    setText(status, label);
    for (const [data, window, reset] of [
      [quota.fiveHour, 'quota-five-hour', 'quota-five-reset'],
      [quota.weekly, 'quota-weekly', 'quota-weekly-reset'],
    ]) {
      const remaining = data?.remaining;
      setText(get(window), Number.isFinite(remaining)
        ? percentFormatter.format(remaining / 100) + ' disponible'
        : 'Sin datos');
      const renewal = dateTime(data?.resetsAt);
      showText(reset, renewal && 'Se renueva el ' + renewal);
    }
    const nextCheck = dateTime(quota.nextCheck);
    const checked = dateTime(quota.checkedAt);
    showText('quota-reason', quota.reason === get('current-reason').textContent ? '' : quota.reason);
    showText('quota-checked', checked && 'Última lectura · ' + checked);
    showText('quota-next', nextCheck && !autoWaiting() ? 'Próxima lectura · ' + nextCheck : '');
    const { nextStep, tests, review } = quota.checkpoint || {};
    get('quota-checkpoint').hidden = !(nextStep || tests || review);
    showText('quota-step', nextStep && 'Siguiente paso · ' + nextStep);
    showText('quota-tests', tests && 'Pruebas · ' + tests);
    showText('quota-review', review && 'Revisión · ' + review);
  }

  function moduleRow({ module, run, current, authorized, scheduled, blocked, active, paused, phase }) {
    const row = node('li', current ? 'local-module-current' : '');
    const info = node('div');
    info.append(node('strong', '', module.title));
    const text = module.criterion || module.overview;
    if (text) info.append(node('p', 'local-note', text));
    if (scheduled?.reason) info.append(node('p', 'local-note', scheduled.reason));
    const dependencies = scheduled?.blockedBy?.length ? scheduled.blockedBy : module.blockedBy;
    if (authorized && run?.estado !== 'hecho' && dependencies?.length) {
      info.append(node('p', 'local-note', 'Bloqueado por ' + dependencies.join(', ')));
    }
    const detail = run?.estado !== 'hecho' && authorized && phaseName(phase) ? ' · ' + phaseName(phase) : '';
    const [label, kind] = run?.estado === 'hecho' ? ['Cerrado', 'done'] :
      !authorized ? ['Sin autorizar', 'na'] :
      active ? paused ? ['En espera', 'paused'] : ['En curso', 'active'] :
      scheduled?.status === 'espera_dependencias' || module.blockedBy?.length ? ['Espera dependencias', 'paused'] :
      blocked ? ['Detenido', 'paused'] :
      ['en curso', 'parado'].includes(run?.estado) ? ['Punto guardado', 'pending'] : ['Por hacer', 'pending'];
    row.append(node('span', 'local-module-tag', module.id), info, badge(label + detail, kind));
    return row;
  }

  function renderProgress(batch, done, current) {
    const remainder = state.modules.slice(batch.length);
    const totalDone = state.modules.filter(({ id }) => state.runs[id]?.estado === 'hecho').length;
    const held = batch.filter(({ id }) => blockedModule(id)).length;
    setText(get('progress-count'), done + ' de ' + batch.length + ' cerrados en esta tanda · ' +
      totalDone + ' de ' + state.modules.length + ' en el roadmap' +
      (held ? ' · ' + held + (held === 1 ? ' bloqueado' : ' bloqueados') : ''));
    setMeter('progress-meter', batch.length, done);
    replaceRows('module-list', batch.map(module => {
      const run = state.runs[module.id];
      const active = module === current && isRunning();
      const executionPhase = state.execution?.moduleId === module.id ? state.execution.phase : null;
      return {
        module, run, current: module === current, authorized: true,
        scheduled: scheduleFor(module.id), blocked: blockedModule(module.id), active,
        paused: active && Boolean(autoWaiting() || run?.reintento),
        phase: (active && autoWaiting() && state.quota.moduleId === module.id && state.quota.phase) ||
          executionPhase || run?.fase,
      };
    }), moduleRow);
    get('backlog').hidden = !remainder.length;
    setText(get('backlog-heading'), 'Fuera de esta tanda · ' + remainder.length + ' módulos');
    replaceRows('backlog-list', remainder.map(module => ({ module, run: state.runs[module.id], authorized: false })), moduleRow);
  }

  function textGroup(label, text, className) {
    const group = node('div', className);
    group.append(node('strong', '', label), node('p', '', text));
    return group;
  }

  function criteriaList(criteria) {
    const details = node('details', 'local-criteria');
    const list = node('ol');
    for (const criterion of criteria) list.append(node('li', '', criterion));
    details.append(node('summary', '', 'Criterios de la ficha'), list);
    return details;
  }

  function actionButton(label, callback, style = '', permission = 'idle') {
    const button = node('button', 'local-button' + (style ? ' ' + style : ''), label);
    button.type = 'button';
    button.dataset.permission = permission;
    button.addEventListener('click', callback);
    return button;
  }

  function responseForm(key, label, saveLabel, limit, save) {
    const details = node('details', 'local-criteria');
    const heading = node('summary', '', label);
    const form = node('form', 'local-card-form');
    const field = node('label', 'local-field', label);
    const input = node('textarea');
    const draft = drafts.get(key);
    details.open = Boolean(draft?.open);
    input.rows = 4;
    input.maxLength = limit;
    input.required = true;
    input.value = draft?.value || '';
    function keepDraft() { drafts.set(key, { open: details.open, value: input.value }); }
    input.addEventListener('input', keepDraft);
    details.addEventListener('toggle', keepDraft);
    const submit = node('button', 'local-button local-primary', saveLabel);
    submit.type = 'submit';
    form.append(field, submit);
    field.append(input);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (input.value.trim()) save(input.value.trim(), () => {
        details.open = false;
        input.value = '';
        drafts.delete(key);
      });
    });
    details.append(heading, form);
    return { details, submit };
  }

  function decisionCard(entry) {
    const card = node('article', 'card local-item');
    const affected = (entry.affected || []).map(id => {
      const module = findModule(id);
      return id + (module ? ' · ' + module.title : '');
    });
    const meta = node('div', 'local-item-meta');
    meta.append(badge('Decisión', 'pending'));
    if (entry.id) meta.append(node('span', 'local-note', entry.id));
    card.append(meta, node('h3', '', entry.question));
    if (affected.length) card.append(textGroup('Afecta a', entry.blocks === 'todos' ? 'Todo el roadmap' : affected.join(' • '), 'local-note'));
    const module = entry.affected?.length === 1 ? findModule(entry.affected[0]) : null;
    if (summary(module)) card.append(node('p', 'local-note', summary(module)));
    if (module?.criteria?.length) card.append(criteriaList(module.criteria));
    const choices = entry.choices?.slice(0, 3) ?? [];
    if (entry.rationale) card.append(textGroup('Motivo del desacuerdo', entry.rationale, 'local-note'));
    if (!choices.length && entry.recommendation) {
      card.append(textGroup('Sugerencia de IA', entry.recommendation, 'local-suggestion'));
    }
    if (entry.responseStatus === 'queued') {
      card.append(badge('Respuesta guardada', 'done'),
        node('p', 'local-note', 'Se aplicará en el próximo punto de control seguro.'));
      return card;
    }
    if (entry.responseStatus === 'conflict' || entry.responseStatus === 'error') {
      card.append(node('p', 'local-feedback local-error', entry.responseError ||
        'La decisión cambió después de guardar tu respuesta. Revisa esta versión antes de responder.'));
    }
    const data = { id: entry.id, version: entry.version };
    if (choices.length) {
      const list = node('ol', 'local-proposals');
      for (const [index, offer] of choices.entries()) {
        const option = node('li', 'local-suggestion');
        option.append(node('strong', '', offer.text));
        if (offer.reason) option.append(node('p', 'local-note', offer.reason));
        const label = 'Elegir propuesta ' + (index + 1);
        option.append(actionButton(offer.recommended ? label + ' · recomendada' : label,
          () => act('decision', { ...data, choice: 'propuesta', option: offer.id }),
          offer.recommended ? 'local-primary' : '', 'decision'));
        list.append(option);
      }
      card.append(list);
    } else if (entry.recommendation) {
      const accept = actionButton('Aceptar sugerencia', () => act('decision', { ...data, choice: 'recomendacion' }),
        'local-primary', 'decision');
      card.append(accept);
    }
    const write = responseForm('decision-' + entry.id, 'Escribir mi respuesta', 'Guardar respuesta', 2000,
      (answer, done) => act('decision', { ...data, choice: 'respuesta', answer }, done));
    write.submit.dataset.permission = 'decision';
    card.append(write.details);
    return card;
  }

  function reviewForm(card, run, id) {
    const review = state.reviews.find(entry => entry.id === id);
    if (!review) {
      const note = node('p', 'local-note', 'Activa la revisión manual en Ajustes para preparar el rango que hay que revisar.');
      const settings = node('button', 'local-text-button', 'Abrir ajustes de revisión');
      settings.type = 'button';
      settings.addEventListener('click', openSettings);
      card.append(note, settings);
      return;
    }
    if (review.error) card.append(node('p', 'local-feedback local-error', review.error));
    card.append(actionButton(review.ready ? 'Volver a preparar la revisión' : 'Preparar revisión',
      () => act('prepare-review', { id })));
    const result = responseForm('review-' + id + '-' + review.stage, 'Escribir dictamen', 'Guardar dictamen', 65536,
      (text, done) => act('review-result', { id, result: text }, done));
    result.submit.dataset.permission = review.ready ? 'idle' : 'never';
    card.append(result.details);
    if (review.resultReady || !reviewStops.has(run?.parada_dura)) {
      card.append(actionButton('Continuar tanda', () => act(run?.parada_dura ? 'resolve-stop' : 'start',
        run?.parada_dura ? { id } : {}), 'local-primary', review.resultReady ? 'idle' : 'never'));
    }
  }

  function pendingCard({ entry, run, decisionBlocked }) {
    const card = node('article', 'card local-item local-item-stopped');
    const id = entry.module;
    const module = findModule(id);
    const phase = Number(entry.phase);
    const tag = node('div', 'local-item-meta');
    tag.append(badge('Requiere atención', 'paused'));
    if (module) tag.append(node('span', 'local-module-tag', module.id));
    if (phaseName(phase)) tag.append(node('span', 'local-note', 'Fase ' + phase + ' · ' + phaseName(phase)));
    card.append(tag, node('h3', '', entry.title || module?.title || 'Pausa de la tanda'));
    const description = entry.description || summary(module);
    if (description) card.append(node('p', 'local-note', description));
    if (entry.reason) card.append(textGroup('Motivo de la pausa', entry.reason));
    if (entry.action) card.append(textGroup('Qué revisar', entry.action));
    const criteria = entry.criteria?.length ? entry.criteria : module?.criteria;
    if (criteria?.length) card.append(criteriaList(criteria));

    if (entry.actionKind === 'acceptance') {
      card.append(actionButton('Aceptar y continuar', () => act('accept', { id }), 'local-primary'));
      if (phase === 3 && !run?.commit) {
        const failure = responseForm('failure-' + id, 'Registrar un fallo de interfaz', 'Guardar el fallo', 2000,
          (note, done) => act('fail', { id, note }, done));
        failure.submit.dataset.permission = 'idle';
        card.append(failure.details);
      }
    } else if (entry.actionKind === 'review') {
      reviewForm(card, run, id);
    } else if (entry.actionKind === 'decision' && decisionBlocked) {
      card.append(node('p', 'local-note', 'Responde las decisiones vinculadas para poder continuar.'));
    } else if (run?.pendiente_id === entry.id && run.parada_dura) {
      card.append(actionButton('Confirmar y continuar', () => act('resolve-stop', { id }), 'local-primary'));
    } else if (entry.legacy && id !== '—') {
      card.append(actionButton('Continuar tanda', () => act('start', {}), 'local-primary'));
    }
    return card;
  }

  function historyRow(entry) {
    const row = node('li');
    row.append(node('strong', '', [entry.id, entry.module || entry.blocks, entry.date].filter(Boolean).join(' · ')),
      node('p', 'local-note', entry.text));
    return row;
  }

  function renderInbox() {
    const job = state.job;
    const finished = Boolean(job?.id && !isRunning());
    if (confirmation && finished && job.id === confirmation.id && job.uuid !== confirmation.previousJob) {
      confirmation = undefined;
      showText('feedback', '');
    }
    const result = finished && !confirmation && job.message && job.message !== get('current-reason').textContent
      ? 'Último intento para ' + job.id + ' · ' + job.message : '';
    showText('inbox-result', result);
    get('inbox-result').classList.toggle('local-error', Boolean(result && job.exitCode));
    const decisions = state.decisions.filter(entry => entry.state === 'pendiente');
    const pending = state.pending;
    const operational = pending.filter(entry => !(entry.actionKind === 'decision' && decisions.some(decision =>
      decision.affected?.includes(entry.module))));
    const queued = decisions.filter(entry => entry.responseStatus === 'queued').length;
    get('incidents').hidden = !operational.length && !result;
    const count = decisions.length - queued;
    showText('count', count ? String(count) : '');
    get('pending-empty').hidden = Boolean(count || queued);
    setText(get('inbox-note'), queued ? (queued === 1 ? '1 respuesta guardada' : queued + ' respuestas guardadas') +
      ' para el próximo punto de control.' : isRunning()
      ? 'Puedes responder decisiones mientras la tanda está en ejecución.'
      : count === 1 ? '1 decisión requiere tu respuesta.' : count ? count + ' decisiones requieren tu respuesta.' : '');
    replaceRows('decision-list', decisions, decisionCard);
    replaceRows('pending-list', operational.map(entry => ({
      entry, run: state.runs[entry.module], decisionBlocked: hasBlockingDecision(entry.module),
      review: state.reviews.find(review => review.id === entry.module),
    })), pendingCard);
    const open = state.openDecisions || [];
    get('open').hidden = !open.length;
    setText(get('open-heading'), 'Peticiones del roadmap · ' + open.length);
    replaceRows('open-list', open, historyRow);
    const flow = state.flowDecisions || [];
    get('flow').hidden = !flow.length;
    replaceRows('flow-list', flow, historyRow);
  }

  function recommended(phase) {
    return state.modelCatalog?.recommendations?.[phase];
  }

  function modelById(id) {
    return state.modelCatalog?.models.find(model => model.id === id);
  }

  function optionList(select, choices, value) {
    select.replaceChildren(...choices.map(([id, label, disabled]) => {
      const option = new Option(label, id);
      option.disabled = Boolean(disabled);
      return option;
    }));
    select.value = value;
  }

  function setEffort(phase, effort) {
    const { model, reasoning } = controls.get(phase);
    const recommendation = recommended(phase);
    const effective = model.value === 'auto' ? recommendation?.model : model.value;
    const options = modelById(effective)?.efforts || [];
    const recommendedEffort = model.value === 'auto' ? effortLabels[recommendation?.reasoningEffort] : '';
    const choices = [
      ['auto', recommendedEffort ? 'Recomendado · ' + recommendedEffort : 'Recomendado'],
      ['default', effortLabels.default],
      ...options.map(id => [id, effortLabels[id] || id]),
    ];
    if (!choices.some(([id]) => id === effort)) {
      if (effort === state.settings.phaseProfiles?.[phase]?.reasoningEffort) {
        choices.push([effort, (effortLabels[effort] || effort) + ' (guardado)', true]);
      } else {
        effort = 'auto';
      }
    }
    optionList(reasoning, choices, effort);
  }

  function modelCard(phase) {
    const card = node('section', 'card local-model-card');
    const title = node('h4', '', 'Fase ' + phase + ' · ' + phaseName(phase));
    const recommendation = recommended(phase);
    const name = modelById(recommendation?.model)?.label || recommendation?.model;
    if (name) {
      card.append(title, node('p', 'local-model-recommendation',
        name + ' · ' + (effortLabels[recommendation.reasoningEffort] || recommendation.reasoningEffort)));
      if (recommendation.reason) card.append(node('p', 'local-note', recommendation.reason));
    } else {
      card.append(title, node('p', 'local-note', 'La recomendación estará disponible cuando cargue el catálogo.'));
    }
    const layout = node('div', 'local-model-fields');
    const modelLabel = node('label', 'local-field', 'Modelo');
    const effortLabel = node('label', 'local-field', 'Esfuerzo');
    const model = node('select');
    const reasoning = node('select');
    model.setAttribute('aria-label', 'Modelo de la fase ' + phase);
    reasoning.setAttribute('aria-label', 'Esfuerzo de la fase ' + phase);
    modelLabel.append(model);
    effortLabel.append(reasoning);
    layout.append(modelLabel, effortLabel);
    card.append(layout);
    controls.set(phase, { model, reasoning });

    const profile = state.settings.phaseProfiles?.[phase] || {
      model: state.settings.model, reasoningEffort: state.settings.reasoningEffort || 'default',
    };
    const models = state.modelCatalog?.models || [];
    const choices = [['auto', name ? 'Recomendado · ' + name : 'Recomendado'], ...models.map(item => [item.id, item.label])];
    if (profile.model && !choices.some(([id]) => id === profile.model)) {
      choices.push([profile.model, profile.model + ' (guardado)', true]);
    }
    optionList(model, choices, profile.model || 'auto');
    setEffort(phase, profile.reasoningEffort || 'auto');
    model.addEventListener('change', () => setEffort(phase, 'auto'));
    return card;
  }

  function renderSettings() {
    const catalog = state.modelCatalog;
    showText('model-help', catalog?.error || catalog?.notice || '');
    if (settingsEdited) return;
    const formKey = JSON.stringify([state.settings, state.modules.map(({ id, title }) => [id, title]), catalog]);
    if (signatures.get('settings') === formKey) return;
    signatures.set('settings', formKey);
    const elements = settingsForm.elements;
    optionList(elements.limit, state.modules.map(({ id, title }) => [id, id + ' · ' + title]), state.settings.limit);
    elements.autonomous.checked = state.settings.autonomous === 'sí';
    for (const name of ['reviewer', 'retries', 'uiAcceptance', 'notice', 'reviewChat', 'reviewPaths']) {
      elements[name].value = state.settings[name];
    }
    controls.clear();
    get('model-grid').replaceChildren(...phases.map((_, at) => modelCard(at + 1)));
  }

  function renderFinish() {
    const job = state.job;
    get('finish').hidden = !job || isRunning() || job.status === 'error_arranque';
    if (get('finish').hidden) return;
    const label = { completada: 'Tanda completada', 'pausa solicitada': 'Tanda pausada',
      interrumpida: 'Tanda interrumpida' }[job.status] || 'Tanda detenida';
    setText(get('finish-title'), label);
    const repeatsReason = Boolean(job.message && job.message === get('current-reason').textContent);
    get('finish').hidden = repeatsReason && !job.report;
    showText('finish-message', repeatsReason ? '' : job.message);
    showText('finish-report', job.report);
    if (lastFinishedJob === job.uuid) return;
    lastFinishedJob = job.uuid;
    if (state.settings.notice === 'sí' && document.hidden && window.Notification?.permission === 'granted') {
      try { new Notification(label, { body: job.message || job.report }); } catch {}
    }
  }

  function renderControls() {
    const running = isRunning();
    const unavailable = !state || !connected || Boolean(pendingAction);
    get('start').disabled = unavailable;
    get('stop').hidden = !state?.job?.active;
    get('stop').disabled = unavailable || Boolean(state?.job?.stopping);
    settingsForm.querySelector('button[type=submit]').disabled = unavailable || running;
    showText('settings-note', running
      ? 'Podrás guardar los ajustes cuando termine la operación en curso.'
      : 'Los ajustes se guardan en un commit local.');
    for (const button of root.querySelectorAll('[data-permission]')) {
      button.disabled = unavailable || button.dataset.permission === 'never' ||
        (button.dataset.permission === 'idle' && running);
    }
  }

  function render() {
    const batch = getBatch();
    const current = currentModule(batch);
    const done = batch.filter(({ id }) => state.runs[id]?.estado === 'hecho').length;
    renderExecution(batch, done, current);
    renderQuota();
    renderProgress(batch, done, current);
    renderInbox();
    renderSettings();
    renderFinish();
    renderControls();
  }

  get('start').addEventListener('click', () => act('start', {}));
  get('stop').addEventListener('click', () => act('stop', {}));
  get('see-pending').addEventListener('click', () => {
    const target = get('see-pending').dataset.target;
    if (target === 'decisions') openInbox();
    else if (target === 'progress') selectTab(get('tab-progreso'), true);
    else get('incidents-title').focus();
  });
  get('settings-open').addEventListener('click', openSettings);
  get('settings-close').addEventListener('click', () => settingsDialog.close());
  settingsForm.addEventListener('input', () => { settingsEdited = true; });
  get('use-recommended').addEventListener('click', () => {
    settingsEdited = true;
    for (const [phase, { model }] of controls) {
      model.value = 'auto';
      setEffort(phase, 'auto');
    }
  });
  settingsForm.addEventListener('submit', event => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(settingsForm));
    payload.retries = Number(payload.retries);
    payload.autonomous = settingsForm.elements.autonomous.checked ? 'sí' : 'no';
    payload.model = state.settings.model;
    payload.reasoningEffort = state.settings.reasoningEffort;
    payload.phaseProfiles = Object.fromEntries([...controls].map(([phase, { model, reasoning }]) =>
      [phase, { model: model.value, reasoningEffort: reasoning.value }]));
    act('settings', payload, () => {
      settingsEdited = false;
      signatures.delete('settings');
    });
  });

  let previous;
  try { previous = tabs.find(tab => tab.id === sessionStorage.getItem('duostudy-panel-view')); } catch {}
  selectTab(previous || get('tab-ejecucion'));
  root.hidden = false;
  refresh();
  const canRefresh = () => !pendingAction || pendingAction === 'start';
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && canRefresh()) refresh();
  });
  setInterval(() => {
    if (canRefresh()) refresh();
  }, 3000);
})();
