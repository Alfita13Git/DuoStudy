(() => {
  'use strict';

  const root = document.getElementById('duostudy-actions');
  const session = document.getElementById('duostudy-panel-session');
  if (!root || !session || location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
  const {token} = JSON.parse(session.textContent);
  if (typeof token !== 'string' || !token) return;

  const get = name => root.querySelector('#local-' + name);
  const target = get('module');
  const stopAt = get('stop-at');
  const settingsForm = get('settings');
  const modelSelect = settingsForm.elements.model;
  const effortSelect = settingsForm.elements.reasoningEffort;
  const decisionForm = get('decision');
  const reviewForm = get('review');
  const failureForm = get('failure');
  let state = null;
  let busy = false;
  let requestId = 0;
  let settingsEdited = false;
  let failureId = '';
  let lastFinishedJob = null;
  let inboxSignature = '';
  const phaseGuides = [
    'la ficha y el alcance',
    'los cambios y el resultado de las comprobaciones',
    'el commit de aceptación y si requiere revisión',
    'el resultado de la revisión',
    'el cierre del módulo'
  ];
  const recoveryGuides = [
    [/^cambios ajenos al punto de control\./iu,
      'Ejecuta «git status --short». Los cambios del panel o del ejecutor pendientes de integrar requieren un commit local autorizado. Si ves cambios de otro trabajo, consérvalos fuera de la tanda antes de reanudar.'],
    [/cambios ajenos|HEAD dejó|cambió HEAD|índice de Git|árbol de Git|git status no quedó limpio|proceso externo/iu,
      'Revisa «git status --short» y el historial desde el punto de control. Conserva los cambios y vuelve al estado esperado de la tanda antes de reanudar.'],
    [/falta el punto de control/iu,
      'Recupera el archivo de estado de este módulo en scripts/auto/logs/ antes de reanudar.'],
    [/decisión bloqueante/iu,
      'Abre «Responder decisiones», guarda una respuesta para cada ID indicado y pulsa «Lanzar / Reanudar».'],
    [/modelo .*no está disponible|modelo no disponible|model_not_found/iu,
      'En «Ajustes de tanda», elige un modelo del catálogo y un esfuerzo compatible. Guarda los ajustes y pulsa «Lanzar / Reanudar».'],
    [/cuota|límite de solicitudes/iu,
      'Espera a que se restablezca la cuota del proveedor y pulsa «Lanzar / Reanudar».'],
    [/autenticación|no está autenticado/iu,
      'Vuelve a iniciar sesión en la CLI del proveedor que falló y pulsa «Lanzar / Reanudar».'],
    [/sandbox de Windows/iu,
      'Abre el registro de la fase indicado en el motivo para diagnosticar el arranque del sandbox de Windows. Reanuda cuando arranque correctamente.'],
    [/pruebas fallidas/iu,
      'Abre los registros de backend o frontend de la fase, corrige los fallos indicados y pulsa «Lanzar / Reanudar» para repetir las pruebas.'],
    [/quedan hallazgos/iu,
      'Consulta la ficha de revisión en docs/reviews/, verifica los hallazgos restantes y registra las correcciones según la revisión manual antes de reanudar.'],
    [/claude no está instalado/iu,
      'Instala Claude CLI o selecciona otro revisor en «Ajustes de tanda». Guarda los ajustes y reanuda.'],
    [/espera de aceptación|frontend cambió|diff de interfaz/iu,
      'Vuelve a probar los cambios de interfaz en el navegador y revisa la aceptación del módulo antes de continuar.'],
    [/parada solicitada desde el panel/iu,
      'Pulsa «Lanzar / Reanudar» cuando quieras continuar desde el punto de control.'],
    [/ejecutor ya está activo|bloqueo/iu,
      'Comprueba si hay otra tanda en ejecución y espera a que termine antes de lanzar otra.'],
    [/docs\/tanda\.md|autorización de tanda|fuera de la tanda/iu,
      'Revisa «Ajustes de tanda» y corrige el campo indicado antes de volver a lanzar.']
  ];
  const effortLabels = {
    none: 'Ninguno', minimal: 'Mínimo', low: 'Bajo', medium: 'Medio', high: 'Alto',
    xhigh: 'Muy alto', max: 'Máximo', ultra: 'Ultra'
  };
  const choiceSignatures = new WeakMap();
  const reviewDrafts = new Map();
  const decisionDrafts = new Map();
  let reviewDraftId = '';
  let decisionDraftId = '';

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function showFeedback(message, isError = false) {
    const node = get('feedback');
    node.hidden = !message;
    node.classList.toggle('local-error', isError);
    setText(node, message);
  }

  async function request(path, payload) {
    const headers = {'X-Panel-Token': token};
    const options = {headers, cache: 'no-store', mode: 'same-origin'};
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch('/api/' + path, options);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || body.message || 'El servidor rechazó la operación.');
    return body;
  }

  function options(select, items, placeholder, preferred = '') {
    const signature = JSON.stringify([placeholder, items]);
    if (choiceSignatures.get(select) === signature) return;
    const initial = !choiceSignatures.has(select);
    const previous = select.value;
    const entries = placeholder === null ? items : [['', placeholder], ...items];
    select.replaceChildren(...entries.map(([value, title]) => new Option(title, value)));
    const desired = initial && preferred ? preferred : previous;
    if (entries.some(([value]) => value === desired)) select.value = desired;
    else if (placeholder !== null) select.value = '';
    choiceSignatures.set(select, signature);
  }

  function selectedModel() {
    return state?.modelCatalog?.models.find(({id}) => id === modelSelect.value);
  }

  function canSaveModel() {
    if (!state || !modelSelect.value || !effortSelect.value) return false;
    const model = selectedModel();
    if (model) return effortSelect.value === 'default' || model.efforts.includes(effortSelect.value);
    return modelSelect.value === state.settings.model && effortSelect.value === (state.settings.reasoningEffort || 'default');
  }

  function renderModelSettings(modelId, effort) {
    const catalog = state.modelCatalog;
    const models = catalog?.models ?? [];
    const choices = models.map(({id, label}) => [id, label]);
    const savedId = state.settings.model;
    for (const id of new Set([savedId, modelId])) {
      if (id && !models.some(model => model.id === id)) {
        choices.push([id, id + (id === savedId ? ' (guardado)' : ' (no disponible)')]);
      }
    }
    options(modelSelect, choices, 'Selecciona un modelo');
    if (modelSelect.value !== modelId) modelSelect.value = modelId;

    const model = selectedModel();
    const defaultLabel = effortLabels[model?.defaultEffort];
    const efforts = model ? [
      ['default', defaultLabel ? 'Predeterminado (' + defaultLabel.toLocaleLowerCase('es') + ')' : 'Predeterminado'],
      ...model.efforts.map(value => [value, effortLabels[value]])
    ] : [];
    if (!efforts.some(([value]) => value === effort)) {
      efforts.unshift([effort, (effortLabels[effort] || 'Predeterminado') + ' (guardado)']);
    }
    options(effortSelect, efforts, null);
    if (effortSelect.value !== effort) effortSelect.value = effort;

    const help = catalog?.error || (!model && modelId ? 'El modelo seleccionado no aparece en el catálogo de Codex.' :
      model && effort !== 'default' && !model.efforts.includes(effort) ? 'El esfuerzo seleccionado ya no está disponible para este modelo.' : '');
    const note = get('model-help');
    note.hidden = !help;
    setText(note, help);
  }

  function pendingAcceptance(run) {
    return run?.estado === 'parado' && (run.parada_dura === 'aceptacion_humana' ||
      (run.fase === 3 && !run.commit && run.motivo === 'pendiente de aceptación en navegador'));
  }

  function canReportFailure(run) {
    return pendingAcceptance(run) && run.fase === 3 && !run.commit;
  }

  function limitedModules() {
    const last = state.modules.findIndex(({id}) => id === state.settings.limit);
    return last < 0 ? [] : state.modules.slice(0, last + 1);
  }

  function availableDecision() {
    return state ? state.decisions.filter(entry => entry.state?.toLocaleLowerCase('es') === 'pendiente') : [];
  }

  function chosenDecision() {
    return availableDecision().find(entry => entry.id === decisionForm.elements.id.value);
  }

  function chosenReview() {
    return state?.reviews.find(entry => entry.id === reviewForm.elements.id.value);
  }

  function acceptanceModule() {
    if (!state) return '';
    if (target.value) return pendingAcceptance(state.runs[target.value]) ? target.value : '';
    return limitedModules().find(({id}) => pendingAcceptance(state.runs[id]))?.id || '';
  }

  function jobPill(label, style) {
    const node = get('job');
    node.className = 'badge badge--' + style;
    setText(node, label);
  }

  function requestedPhase(run) {
    if (run?.estado !== 'parado') return 0;
    return Number(run.motivo?.match(/^Límite de fases \(([1-5])\) alcanzado\./)?.[1]) || 0;
  }

  function recoveryFor(reason) {
    return recoveryGuides.find(([pattern]) => pattern.test(reason))?.[1] ||
      'Consulta el registro de la fase en scripts/auto/logs/. Corrige el error indicado y pulsa «Lanzar / Reanudar».';
  }

  function selectedRun() {
    const id = target.value || limitedModules().find(({id}) => state.runs[id]?.estado !== 'hecho')?.id;
    return state.runs[id];
  }

  function renderRun() {
    const job = state.job;
    const modules = limitedModules();
    const pending = modules.find(({id}) => state.runs[id]?.estado !== 'hecho');
    const id = target.value || pending?.id;
    const run = id ? state.runs[id] : null;
    const phase = requestedPhase(run);
    const review = state.reviews.find(entry => entry.id === id);
    const line = get('module-status');
    line.hidden = !id;
    setText(line, id ? [id, run?.estado || 'pendiente', run?.fase ? 'fase ' + run.fase : ''].filter(Boolean).join(' · ') : '');

    let next;
    let reason = '';
    let fix = '';
    if (job?.active) {
      const runningId = job.id || modules.find(({id}) => state.runs[id]?.reintento)?.id ||
        modules.find(({id}) => state.runs[id]?.estado === 'en curso')?.id;
      const runningRun = state.runs[runningId];
      const runningPhase = runningRun?.fase;
      const wait = runningRun?.reintento;
      jobPill(job.stopping ? 'Deteniendo' : wait ? 'En espera' : 'En ejecución', job.stopping || wait ? 'paused' : 'active');
      const running = runningId ? runningId + (runningPhase ? ' · fase ' + runningPhase : '') : 'Tanda en ejecución';
      next = running + (job.stopping ? ' · parada solicitada' : ' · en curso');
      reason = job.stopping ? 'El ejecutor espera a que termine la operación actual antes de guardar el punto de control.'
        : 'El ejecutor todavía está trabajando.';
      fix = job.stopping ? 'Espera a que el panel muestre la parada.' : 'Espera a que termine. Si quieres detenerla, pulsa «Parar».';
      if (wait && !job.stopping) {
        const when = new Date(wait.hasta);
        const resumeAt = Number.isFinite(when.getTime()) ? new Intl.DateTimeFormat('es-ES', {
          dateStyle: 'short', timeStyle: 'short'
        }).format(when) : '';
        next = running + ' · reintento ' + wait.intento + ' de ' + wait.maximo;
        reason = wait.motivo;
        fix = resumeAt ? 'El ejecutor reintentará el ' + resumeAt + '.' : 'El ejecutor reintentará automáticamente.';
      }
    } else if (state.locked) {
      jobPill('En ejecución', 'active');
      next = 'La tanda sigue en ejecución.';
      reason = 'El ejecutor tiene el control del repositorio.';
    } else if (phase) {
      jobPill('Parada a petición', 'paused');
      next = id + ' parado tras la fase ' + phase + ' (a petición).';
      reason = run.motivo;
      fix = 'Revisa ' + phaseGuides[phase - 1] + ' y pulsa «Lanzar / Reanudar».';
    } else if (pendingAcceptance(run)) {
      jobPill('Aceptación de interfaz', 'pending');
      next = id + ' espera tu aceptación.';
      const pending = state.pending.find(entry => entry.id === run.pendiente_id);
      reason = pending?.reason || 'Pendiente de aceptación en navegador.';
      fix = pending?.action || 'Prueba los criterios de la ficha. Si se cumplen, pulsa «Aceptar». Si algo falla, usa «Hay un fallo».';
    } else if (review && (run?.estado !== 'parado' || /revisión manual pendiente|quedan hallazgos/iu.test(run.motivo))) {
      jobPill('Revisión manual', 'pending');
      next = id + ' espera la revisión manual.';
      reason = run?.estado === 'parado' && run.motivo ? run.motivo : 'El ejecutor requiere un resultado de revisión.';
      fix = review.ready ? 'Pega y guarda el resultado en «Revisión manual» y pulsa «Lanzar / Reanudar».'
        : 'Pulsa «Preparar revisión». Pega y guarda la respuesta del chat. Después pulsa «Lanzar / Reanudar».';
    } else if (run?.estado === 'parado') {
      const pending = state.pending.find(entry => entry.id === run.pendiente_id);
      jobPill('Parada', 'paused');
      next = id + ' parado' + (run.fase ? ' en la fase ' + run.fase : '') + '.';
      reason = pending?.reason || run.motivo || 'El ejecutor no registró el motivo de la parada.';
      fix = pending?.action || recoveryFor(reason);
    } else if (job?.exitCode && (!target.value || job.id === id)) {
      jobPill('Error al ejecutar', 'paused');
      next = 'La tanda terminó con un error.';
      reason = job.message?.trim().split(/\r?\n/).map(entry => entry.trim())
        .findLast(entry => entry && !/^(Regenerado |Aviso del panel |Tanda (iniciada|hasta))/u.test(entry)) ||
        'La ejecución salió con código ' + job.exitCode + '.';
      fix = recoveryFor(reason);
    } else if (run?.estado === 'en curso') {
      jobPill('Estado por comprobar', 'pending');
      next = id + ' quedó registrado en curso.';
      reason = 'El panel no tiene una ejecución activa para confirmar el estado de este módulo.';
      fix = 'Comprueba si la tanda sigue abierta en otra terminal. Si terminó, pulsa «Lanzar / Reanudar».';
    } else if (!pending) {
      jobPill('Completada', 'done');
      next = 'Todos los módulos autorizados están hechos. Puedes ajustar la siguiente tanda.';
    } else if (run?.estado === 'hecho') {
      jobPill('Módulo completado', 'done');
      next = id + ' está hecho. El siguiente módulo pendiente es ' + pending.id + '.';
    } else {
      jobPill('Lista', 'pending');
      next = 'Puedes lanzar o reanudar la tanda desde ' + id + '.';
    }
    setText(get('next'), next);
    setText(get('stop-reason'), reason);
    setText(get('stop-fix'), fix);
    get('stop-guide').hidden = !reason;
    const showPaths = !job?.active && phase === 1;
    get('phase-paths').hidden = !showPaths;
    if (showPaths) {
      setText(get('phase-ficha'), 'docs/modules/' + id + '.md');
      setText(get('phase-scope'), 'scripts/auto/logs/' + id + '-alcance.txt');
    }
  }

  function renderControls() {
    const running = Boolean(state?.job?.active);
    const locked = !state || busy || running || state.locked;
    const id = acceptanceModule();
    const review = chosenReview();
    const decision = chosenDecision();
    const reviewChat = state?.settings.reviewChat === 'claude' ? 'Claude' : 'ChatGPT';
    const useAnswer = decisionForm.elements.choice.value === 'respuesta';
    const noteCanBeSaved = !locked && failureId && canReportFailure(state.runs[failureId]);

    target.disabled = locked;
    if (!target.value) stopAt.value = '';
    stopAt.disabled = locked || !target.value;
    get('start').disabled = locked || Boolean(selectedRun()?.parada_dura);
    get('stop').disabled = !running || state.job.stopping || busy;
    get('accept').disabled = locked || !id;
    get('fail').disabled = locked || !id || !canReportFailure(state.runs[id]);
    for (const button of get('pending-list').querySelectorAll('button')) {
      button.disabled = locked || button.dataset.ready !== 'sí';
    }
    if (id) {
      get('accept').setAttribute('aria-label', 'Aceptar ' + id);
      get('fail').setAttribute('aria-label', 'Hay un fallo en ' + id);
    } else {
      get('accept').removeAttribute('aria-label');
      get('fail').removeAttribute('aria-label');
    }
    failureForm.querySelector('[type=submit]').disabled = !noteCanBeSaved;
    settingsForm.querySelector('[type=submit]').disabled = locked || !canSaveModel();
    decisionForm.querySelector('[type=submit]').disabled = locked || !decision ||
      (!useAnswer && !decision.recommendation);
    reviewForm.querySelector('[type=submit]').disabled = locked || !review?.ready;
    get('prepare').disabled = locked || !review || Boolean(review.error);
    const stage = review?.stage || '';
    setText(get('review-help'), review?.error || (review?.ready
      ? 'El paquete está listo. Pega el resultado del chat y guárdalo.'
      : 'Se copia el prompt y se abre ' + reviewChat + (stage.toLowerCase().includes('verif') ? ' para la verificación.' : '.')));
    get('answer').hidden = !useAnswer;
    decisionForm.elements.answer.required = useAnswer;
    get('decision-detail').hidden = !decision;
    setText(get('decision-question'), decision?.question || '');
    setText(get('decision-recommendation'), decision?.recommendation ? 'Recomendación · ' + decision.recommendation : '');
  }

  function updateDrafts() {
    const nextReview = reviewForm.elements.id.value;
    if (nextReview !== reviewDraftId) {
      if (reviewDraftId) reviewDrafts.set(reviewDraftId, reviewForm.elements.result.value);
      reviewForm.elements.result.value = reviewDrafts.get(nextReview) || '';
      reviewDraftId = nextReview;
    }
    const nextDecision = decisionForm.elements.id.value;
    if (nextDecision !== decisionDraftId) {
      if (decisionDraftId) {
        decisionDrafts.set(decisionDraftId, {
          choice: decisionForm.elements.choice.value, answer: decisionForm.elements.answer.value
        });
      }
      const draft = decisionDrafts.get(nextDecision);
      decisionForm.elements.choice.value = draft?.choice || 'recomendacion';
      decisionForm.elements.answer.value = draft?.answer || '';
      decisionDraftId = nextDecision;
    }
  }

  function render() {
    const moduleOptions = modules => modules.map(({id, title}) => [id, id + ' · ' + title]);
    options(settingsForm.elements.limit, moduleOptions(state.modules), null);
    const stoppedModule = state.runs[state.job?.id]?.estado === 'parado' ? state.job.id : '';
    options(target, moduleOptions(limitedModules()), 'Tanda completa', stoppedModule);
    if (!settingsEdited) {
      for (const [key, value] of Object.entries(state.settings)) {
        const field = settingsForm.elements.namedItem(key);
        if (key === 'autonomous') field.checked = value === 'sí';
        else if (field && field !== modelSelect && field !== effortSelect) field.value = value ?? '';
      }
    }
    renderModelSettings(settingsEdited ? modelSelect.value : (state.settings.model || ''),
      (settingsEdited ? effortSelect.value : state.settings.reasoningEffort) || 'default');
    const decisions = availableDecision();
    options(decisionForm.elements.id, decisions.map(entry => [entry.id, entry.id + ' · ' + entry.question]), 'Selecciona una decisión', decisions[0]?.id);
    const count = get('decision-count');
    count.hidden = !decisions.length;
    setText(count, String(decisions.length));
    options(reviewForm.elements.id, state.reviews.map(review => [review.id, review.id +
      (review.stage?.toLowerCase().includes('verif') ? ' · verificación' : '')]), 'Selecciona un módulo', state.reviews[0]?.id);
    updateDrafts();
    renderInbox();
    renderFinish();
    renderRun();
    renderControls();
  }

  function rowList(name, entries, makeRow) {
    const list = get(name + '-list');
    get(name + '-empty').hidden = entries.length > 0;
    list.hidden = entries.length === 0;
    list.replaceChildren(...entries.map(makeRow));
  }

  function rowText(row, tag, text, className) {
    if (!text) return;
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    row.append(node);
  }

  function renderInbox() {
    const resumable = limitedModules().filter(({id}) => state.runs[id]?.parada_dura &&
      state.runs[id].parada_dura !== 'aceptacion_humana').map(({id}) => id);
    const manual = state.settings.reviewer === 'manual' && state.settings.autonomous !== 'sí';
    const signature = JSON.stringify([state.pending, state.flowDecisions, resumable, manual, state.reviews]);
    if (signature === inboxSignature) return;
    inboxSignature = signature;
    rowList('pending', state.pending, entry => {
      const row = document.createElement('li');
      rowText(row, 'strong', [entry.module !== '—' ? entry.module : 'Tanda', entry.phase !== '—' ? 'fase ' + entry.phase : '', entry.id]
        .filter(Boolean).join(' · '));
      rowText(row, 'p', entry.reason);
      rowText(row, 'p', entry.action, 'local-note');
      if (resumable.includes(entry.module) && state.runs[entry.module].pendiente_id === entry.id) {
        const code = state.runs[entry.module].parada_dura;
        const requiresReview = ['revision_desacuerdo', 'hallazgos_persistentes'].includes(code);
        const review = state.reviews.find(({id}) => id === entry.module);
        const ready = !requiresReview || Boolean(review?.resultReady);
        if (!ready) {
          const instruction = manual ? review?.error || (review?.stage === 'verificacion'
            ? 'Prepara el paquete del rango actual y guarda un dictamen de verificación OK.'
            : 'Prepara el paquete del rango actual y guarda el dictamen manual.')
            : 'En Ajustes, desactiva Autónomo y selecciona Revisor manual.';
          rowText(row, 'p', instruction, 'local-note');
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'local-button';
        button.dataset.ready = ready ? 'sí' : 'no';
        button.textContent = 'Confirmar y reanudar ' + entry.module;
        button.addEventListener('click', () => act('resolve-stop', {id: entry.module}));
        row.append(button);
      }
      return row;
    });
    rowList('flow', state.flowDecisions, entry => {
      const row = document.createElement('li');
      rowText(row, 'strong', [entry.id, entry.module, entry.date].filter(Boolean).join(' · '));
      rowText(row, 'p', entry.text);
      rowText(row, 'p', entry.source, 'local-note');
      return row;
    });
  }

  function renderFinish() {
    const {job} = state;
    const node = get('finish');
    const finished = job && !job.active && !state.locked;
    node.hidden = !finished;
    if (!finished) return;
    const outcome = job.status === 'interrumpida' ? 'Tanda interrumpida.' :
      job.status === 'pausa solicitada' ? 'Tanda pausada.' :
      job.status === 'completada' ? 'Tanda finalizada.' : 'Tanda detenida.';
    const details = [...new Set([outcome, job.message, job.report].filter(Boolean))].join(' ');
    setText(node, details);
    if (lastFinishedJob === job.uuid) return;
    lastFinishedJob = job.uuid;
    if (state.settings.notice === 'sí' && document.hidden && window.Notification?.permission === 'granted') {
      try { new Notification(outcome, {body: job.report || job.message}); } catch {}
    }
  }

  async function refresh() {
    const currentRequest = ++requestId;
    try {
      const latest = await request('state');
      if (currentRequest !== requestId) return;
      state = latest;
      render();
    } catch (error) {
      if (currentRequest === requestId) showFeedback(error.message || 'No hay conexión con el servidor.', true);
    }
  }

  async function act(path, payload, done) {
    if (busy || !state) return;
    busy = true;
    requestId++;
    showFeedback('');
    renderControls();
    try {
      const response = await request(path, payload);
      if (done) done();
      showFeedback(response.message || 'Cambios guardados.');
      await refresh();
    } catch (error) {
      showFeedback(error.message, true);
      get('feedback').scrollIntoView({block: 'nearest'});
    } finally {
      busy = false;
      renderControls();
    }
  }

  function hideFailure() {
    failureId = '';
    failureForm.hidden = true;
    get('fail').setAttribute('aria-expanded', 'false');
  }

  async function copyPath(pathNode) {
    try {
      await navigator.clipboard.writeText(pathNode.textContent);
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(pathNode);
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        if (!document.execCommand('copy')) throw new Error();
        selection.removeAllRanges();
      } catch {
        showFeedback('La ruta queda seleccionada para que puedas copiarla.', true);
        return;
      }
    }
    showFeedback('Ruta copiada.');
  }

  get('copy-ficha').addEventListener('click', () => copyPath(get('phase-ficha')));
  get('copy-scope').addEventListener('click', () => copyPath(get('phase-scope')));
  target.addEventListener('change', () => {
    stopAt.value = '';
    renderRun();
    renderControls();
  });
  get('start').addEventListener('click', () => {
    const payload = target.value ? {id: target.value} : {};
    if (payload.id && stopAt.value) payload.hastaFase = Number(stopAt.value);
    act('start', payload, () => { stopAt.value = ''; });
  });
  get('stop').addEventListener('click', () => act('stop', {}));
  get('accept').addEventListener('click', () => act('accept', {id: acceptanceModule()}));
  get('fail').addEventListener('click', () => {
    const id = acceptanceModule();
    if (failureId && failureId !== id && failureForm.elements.note.value.trim()) {
      showFeedback('Termina la nota abierta antes de registrar un fallo en otro módulo.', true);
      return;
    }
    failureId = id;
    setText(get('failure-module'), ' · ' + failureId);
    failureForm.hidden = false;
    get('fail').setAttribute('aria-expanded', 'true');
    renderControls();
    failureForm.elements.note.focus();
  });
  get('failure-cancel').addEventListener('click', () => {
    failureForm.reset();
    hideFailure();
    get('fail').focus();
  });
  failureForm.addEventListener('submit', event => {
    event.preventDefault();
    act('fail', {id: failureId, note: failureForm.elements.note.value.trim()}, () => {
      failureForm.reset();
      hideFailure();
      get('start').focus();
    });
  });

  function values(form) {
    const raw = Object.fromEntries(new FormData(form));
    if (form === settingsForm) raw.autonomous = form.elements.autonomous.checked ? 'sí' : 'no';
    return raw;
  }

  settingsForm.addEventListener('input', () => { settingsEdited = true; });
  modelSelect.addEventListener('change', () => {
    const effort = modelSelect.value === state.settings.model ? state.settings.reasoningEffort : 'default';
    renderModelSettings(modelSelect.value, effort || 'default');
    renderControls();
  });
  effortSelect.addEventListener('change', () => {
    renderModelSettings(modelSelect.value, effortSelect.value);
    renderControls();
  });
  settingsForm.addEventListener('submit', event => {
    event.preventDefault();
    const raw = values(settingsForm);
    act('settings', {...raw, retries: Number(raw.retries)}, () => {
      settingsEdited = JSON.stringify(values(settingsForm)) !== JSON.stringify(raw);
    });
  });
  decisionForm.addEventListener('change', () => {
    updateDrafts();
    renderControls();
  });
  decisionForm.addEventListener('submit', event => {
    event.preventDefault();
    const {id, choice, answer} = values(decisionForm);
    act('decision', choice === 'respuesta' ? {id, choice, answer: answer.trim()} : {id, choice}, () => {
      if (decisionDraftId === id) decisionForm.elements.answer.value = '';
      decisionDrafts.delete(id);
    });
  });
  reviewForm.elements.id.addEventListener('change', () => {
    updateDrafts();
    renderControls();
  });
  get('prepare').addEventListener('click', () => act('prepare-review', {id: reviewForm.elements.id.value}));
  reviewForm.addEventListener('submit', event => {
    event.preventDefault();
    const {id, result} = values(reviewForm);
    act('review-result', {id, result: result.trim()}, () => {
      if (reviewDraftId === id) reviewForm.elements.result.value = '';
      reviewDrafts.delete(id);
    });
  });

  renderControls();
  root.hidden = false;
  refresh();
  setInterval(() => {
    if (!busy) refresh();
  }, 3000);
})();
