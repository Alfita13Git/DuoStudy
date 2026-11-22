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
  const decisionForm = get('decision');
  const reviewForm = get('review');
  const failureForm = get('failure');
  let state = null;
  let busy = false;
  let requestId = 0;
  let settingsEdited = false;
  let failureId = '';
  const phaseGuides = [
    'la ficha y el alcance',
    'los cambios y el resultado de las comprobaciones',
    'el commit de aceptación y si requiere revisión',
    'el resultado de la revisión',
    'el cierre del módulo'
  ];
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

  function pendingAcceptance(run) {
    return run?.fase === 3 && run?.estado === 'parado' && !run.commit &&
      run.motivo === 'pendiente de aceptación en navegador';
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

  function renderRun() {
    const job = state.job;
    const jobLine = job?.message?.trim().split(/\r?\n/).at(-1);
    const pending = limitedModules().find(({id}) => state.runs[id]?.estado !== 'hecho');
    const nextRun = pending ? state.runs[pending.id] : null;
    const id = target.value || pending?.id;
    const run = id ? state.runs[id] : null;
    const phase = requestedPhase(run);
    const line = get('module-status');
    line.hidden = !id;
    setText(line, id ? [id, run?.estado || 'pendiente', run?.fase ? 'fase ' + run.fase : '', run?.motivo].filter(Boolean).join(' · ') : '');

    let next;
    if (job?.active) {
      jobPill(job.stopping ? 'Deteniendo' : 'En ejecución', job.stopping ? 'paused' : 'active');
      next = job.stopping ? 'La tanda se detendrá en el siguiente punto seguro.'
        : (jobLine || 'La tanda está en ejecución.');
    } else if (phase) {
      jobPill('Parada a petición', 'paused');
      next = id + ' parado tras la fase ' + phase + ' (a petición): revisa ' +
        phaseGuides[phase - 1] + ' y pulsa Reanudar.';
    } else if (!pending) {
      jobPill('Completada', 'done');
      next = 'Todos los módulos autorizados están hechos. Puedes ajustar la siguiente tanda.';
    } else if (pendingAcceptance(nextRun)) {
      jobPill('Aceptación de interfaz', 'pending');
      next = 'Prueba ' + pending.id + ' en el navegador. Si cumple los criterios, pulsa Aceptar.';
    } else if (state.reviews.some(review => review.id === pending.id)) {
      jobPill('Revisión manual', 'pending');
      next = 'Prepara o guarda la revisión de ' + pending.id + ' para reanudar la tanda.';
    } else if (nextRun?.estado === 'parado') {
      jobPill('Parada', 'paused');
      next = nextRun.motivo ? pending.id + ' · ' + nextRun.motivo : 'Revisa el motivo de parada de ' + pending.id + '.';
    } else if (job?.exitCode) {
      jobPill('Error al ejecutar', 'paused');
      next = jobLine || 'La ejecución salió con código ' + job.exitCode + '.';
    } else {
      jobPill('Lista', 'pending');
      next = 'Puedes lanzar o reanudar la tanda desde ' + pending.id + '.';
    }
    setText(get('next'), next);
    const showPaths = !job?.active && phase === 1;
    get('phase-paths').hidden = !showPaths;
    if (showPaths) {
      setText(get('phase-ficha'), 'docs/modules/' + id + '.md');
      setText(get('phase-scope'), 'scripts/auto/logs/' + id + '-alcance.txt');
    }
  }

  function renderControls() {
    const running = Boolean(state?.job?.active);
    const locked = !state || busy || running;
    const id = acceptanceModule();
    const review = chosenReview();
    const decision = chosenDecision();
    const reviewChat = state?.settings.reviewChat === 'claude' ? 'Claude' : 'ChatGPT';
    const useAnswer = decisionForm.elements.choice.value === 'respuesta';
    const noteCanBeSaved = !locked && failureId && pendingAcceptance(state.runs[failureId]);

    target.disabled = locked;
    if (!target.value) stopAt.value = '';
    stopAt.disabled = locked || !target.value;
    get('start').disabled = locked;
    get('stop').disabled = !running || state.job.stopping || busy;
    get('accept').disabled = locked || !id;
    get('fail').disabled = locked || !id;
    if (id) {
      get('accept').setAttribute('aria-label', 'Aceptar ' + id);
      get('fail').setAttribute('aria-label', 'Hay un fallo en ' + id);
    } else {
      get('accept').removeAttribute('aria-label');
      get('fail').removeAttribute('aria-label');
    }
    failureForm.querySelector('[type=submit]').disabled = !noteCanBeSaved;
    settingsForm.querySelector('[type=submit]').disabled = locked;
    decisionForm.querySelector('[type=submit]').disabled = locked || !decision ||
      (!useAnswer && !decision.recommendation);
    reviewForm.querySelector('[type=submit]').disabled = locked || !review?.ready;
    get('prepare').disabled = locked || !review;
    const stage = review?.stage || '';
    setText(get('review-help'), review?.ready
      ? 'El paquete está listo. Pega el resultado del chat y guárdalo.'
      : 'Se copia el prompt y se abre ' + reviewChat + (stage.toLowerCase().includes('verif') ? ' para la verificación.' : '.'));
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
    const stoppedModule = requestedPhase(state.runs[state.job?.id]) ? state.job.id : '';
    options(target, moduleOptions(limitedModules()), 'Tanda completa', stoppedModule);
    if (!settingsEdited) {
      for (const [key, value] of Object.entries(state.settings)) {
        if (settingsForm.elements.namedItem(key)) settingsForm.elements.namedItem(key).value = value ?? '';
      }
    }
    const decisions = availableDecision();
    options(decisionForm.elements.id, decisions.map(entry => [entry.id, entry.id + ' · ' + entry.question]), 'Selecciona una decisión', decisions[0]?.id);
    const count = get('decision-count');
    count.hidden = !decisions.length;
    setText(count, String(decisions.length));
    options(reviewForm.elements.id, state.reviews.map(review => [review.id, review.id +
      (review.stage?.toLowerCase().includes('verif') ? ' · verificación' : '')]), 'Selecciona un módulo', state.reviews[0]?.id);
    updateDrafts();
    renderRun();
    renderControls();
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
    return Object.fromEntries(new FormData(form));
  }

  settingsForm.addEventListener('input', () => { settingsEdited = true; });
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
