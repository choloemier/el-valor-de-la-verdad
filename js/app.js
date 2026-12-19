/**
 * Orquestador principal de El Valor de la Verdad
 * Soporta dos modos en la misma app:
 * - Pantalla TV (default): escenario broadcast idéntico al programa + panel discreto (H)
 * - Consola de Producción (?mode=host): ventana separada sincronizada en tiempo real
 */
import { Store, getLevelMap, getLevelInfoForQuestion, getCurrentQuestion, formatPrize, getSecuredPrize, getTotalQuestions } from './state.js';
import { SoundEngine } from './audio.js';
import { PolygraphCanvas } from './polygraph.js';
import { EditorDialog } from './editor.js';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

class App {
  constructor() {
    this.store = new Store();
    this.sound = new SoundEngine();
    this.sound.updateConfig(this.store.state.audio);
    this.isHostMode = this.store.isHostMode;
    this.suspenseTimer = null;
    this.toastTimer = null;
    this.polygraph = null;
    this.audioUnlocked = false;
    this.editor = new EditorDialog(this.store, this.sound, (msg) => this.showToast(msg));

    this.tvRoot = document.getElementById('tv-stage');
    this.hostRoot = document.getElementById('host-console');
    this.screenSlot = document.getElementById('tv-screen-slot');
    this.dockEl = document.getElementById('host-dock');
    this.toastEl = document.getElementById('toast-banner');

    if (this.isHostMode) {
      document.title = 'Producción · El Valor de la Verdad';
      this.tvRoot.remove();
      this.hostRoot.hidden = false;
    } else {
      this.tvRoot.hidden = false;
      this.hostRoot.hidden = true;
      this.polygraph = new PolygraphCanvas(document.getElementById('polygraph-canvas'));
    }

    this.bindGlobalEvents();
    this.store.subscribe((state, kind, payload) => this.handleStoreEvent(state, kind, payload));
    this.render(false);
    this.updatePolygraphMode();
  }

  unlockAudio() {
    if (!this.audioUnlocked) {
      this.audioUnlocked = true;
      this.sound.preloadAll();
    } else {
      this.sound.ensureContext();
    }
  }

  showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
    }, 2800);
  }

  handleStoreEvent(state, kind, payload) {
    this.sound.updateConfig(state.audio);
    if (kind === 'audio' && payload && !this.isHostMode) {
      this.unlockAudio();
      this.sound.playCue(payload.cue, payload.opts || {});
      return;
    }
    if (kind === 'sync' && payload && !this.isHostMode) {
      this.unlockAudio();
      this.sound.playCue(payload.cue, payload.opts || {});
    }
    this.render(kind === 'update' || kind === 'sync');
    this.updatePolygraphMode();
  }

  emitAudio(cue, opts = {}) {
    if (this.isHostMode) {
      // Send cue to the TV tab; host tab stays quiet so audio doesn't double
      this.store.triggerAudioCue({ cue, opts });
    } else {
      this.unlockAudio();
      this.sound.playCue(cue, opts);
    }
  }

  updatePolygraphMode() {
    if (!this.polygraph) return;
    const s = this.store.state;
    this.polygraph.setPaused(!!s.calmMotion);
    const map = {
      INTRO: 'idle',
      LADDER: 'idle',
      QUESTION: 'question',
      SUSPENSE: 'suspense',
      VERDICT_TRUE: 'true',
      VERDICT_FALSE: 'false',
      RED_BUTTON: 'red_button',
      LEVEL_COMPLETE: 'win',
      FINALE: s.finalReason === 'FALSA' ? 'false' : 'win',
    };
    this.polygraph.setMode(map[s.screen] || 'idle');
  }

  // ---- SHOW ACTIONS (used by TV buttons, Dock, Host Console & Keyboard) ----
  startShow() {
    this.unlockAudio();
    this.emitAudio('INTRO');
    this.store.update((s) => {
      s.screen = 'LADDER';
      s.statusMessage = '';
    });
  }

  showLadder() {
    this.store.update((s) => { s.screen = 'LADDER'; });
  }

  showCurrentQuestion() {
    clearTimeout(this.suspenseTimer);
    const s = this.store.state;
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const q = getCurrentQuestion(s);
    const cueOpts = {
      bedTier: info?.level?.bedTier || 1,
      isFinal: !!info?.isFinalQuestion && !s.isUsingSpare,
      questionText: q.text,
    };
    this.store.update((st) => {
      st.screen = 'QUESTION';
      st.activeAnswer = null;
    }, { audioCue: { cue: 'QUESTION', opts: cueOpts } });
    if (!this.isHostMode) this.sound.playCue('QUESTION', cueOpts);
  }

  lockAnswer(answer) {
    if (!['SI', 'NO'].includes(answer)) return;
    clearTimeout(this.suspenseTimer);
    this.unlockAudio();
    this.store.update((s) => {
      s.activeAnswer = answer;
      s.screen = 'SUSPENSE';
    }, { audioCue: { cue: 'SUSPENSE', opts: {} } });
    if (!this.isHostMode) {
      this.sound.playCue('ANSWER_LOCK');
      this.sound.playCue('SUSPENSE');
    }

    // If polygraph truth is preloaded and auto-reveal enabled, reveal after dramatic pause
    const s = this.store.state;
    const q = getCurrentQuestion(s);
    if (s.audio.usePolygraphOnReveal && (q.truth === 'SI' || q.truth === 'NO')) {
      const delayMs = Math.max(800, (Number(s.audio.suspenseBeforeVerdictSec) || 3) * 1000);
      this.suspenseTimer = setTimeout(() => {
        if (this.store.state.screen === 'SUSPENSE') {
          this.revealVerdict(answer === q.truth ? 'VERDAD' : 'FALSA');
        }
      }, delayMs);
    }
  }

  revealVerdict(verdict) {
    clearTimeout(this.suspenseTimer);
    const s = this.store.state;
    const q = getCurrentQuestion(s);
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const levelName = info?.level?.name || 'Nivel';

    if (verdict === 'VERDAD') {
      this.store.update((st) => {
        st.screen = 'VERDICT_TRUE';
        st.answersHistory.push({
          questionText: q.text,
          answer: st.activeAnswer || '—',
          verdict: 'VERDAD',
          levelName,
          isSpare: st.isUsingSpare,
        });
      }, { audioCue: { cue: 'VERDAD', opts: {} } });
      if (!this.isHostMode) this.sound.playCue('VERDAD');
    } else {
      const penalty = info?.level?.penalty || '';
      this.store.update((st) => {
        st.screen = 'VERDICT_FALSE';
        st.finalReason = 'FALSA';
        st.finalPrizeMoney = 'S/. 0';
        st.finalPrizeExtra = '';
        st.finalPenalty = penalty;
        st.answersHistory.push({
          questionText: q.text,
          answer: st.activeAnswer || '—',
          verdict: 'FALSA',
          levelName,
          isSpare: st.isUsingSpare,
        });
      }, { audioCue: { cue: 'FALSA', opts: {} } });
      if (!this.isHostMode) this.sound.playCue('FALSA');
    }
  }

  pressRedButton() {
    clearTimeout(this.suspenseTimer);
    const s = this.store.state;
    if (s.redButtonsUsed >= s.redButtonsMax) {
      this.showToast('Ya no quedan usos del Botón Rojo');
      return;
    }
    const q = getCurrentQuestion(s);
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const sparePool = s.spareQuestions;
    const spareQ = sparePool[s.redButtonsUsed % Math.max(1, sparePool.length)] || {
      id: 'sp_auto',
      text: 'Pregunta de repuesto: ¿Hay un secreto que todavía nadie de este grupo sabe?',
      truth: 'manual',
    };

    this.store.update((st) => {
      st.redButtonsUsed += 1;
      st.screen = 'RED_BUTTON';
      st.activeAnswer = null;
      st.activeSpareQuestion = { ...spareQ };
      st.answersHistory.push({
        questionText: q.text,
        answer: 'ANULADA',
        verdict: 'BOTON_ROJO',
        levelName: info?.level?.name || 'Nivel',
        isSpare: false,
      });
    }, { audioCue: { cue: 'BOTON_ROJO', opts: {} } });
    if (!this.isHostMode) this.sound.playCue('BOTON_ROJO');
  }

  enterSpareQuestion() {
    const s = this.store.state;
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const cueOpts = {
      bedTier: info?.level?.bedTier || 1,
      isFinal: false,
      questionText: s.activeSpareQuestion?.text || '',
    };
    this.store.update((st) => {
      st.isUsingSpare = true;
      st.activeAnswer = null;
      st.screen = 'QUESTION';
    }, { audioCue: { cue: 'QUESTION', opts: cueOpts } });
    if (!this.isHostMode) this.sound.playCue('QUESTION', cueOpts);
  }

  advanceAfterTruth() {
    const s = this.store.state;
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    if (!info) return;

    if (info.isFinalQuestion) {
      const top = s.levels[s.levels.length - 1];
      this.store.update((st) => {
        st.highestCompletedLevelIndex = st.levels.length - 1;
        st.isUsingSpare = false;
        st.activeSpareQuestion = null;
        st.activeAnswer = null;
        st.finalReason = 'GANADOR';
        st.finalPrizeMoney = top?.moneyPrize || 'S/. 50,000';
        st.finalPrizeExtra = top?.extraPrize || '';
        st.finalPenalty = '';
        st.screen = 'FINALE';
      }, { audioCue: { cue: 'LEVEL_COMPLETE', opts: {} } });
      if (!this.isHostMode) this.sound.playCue('LEVEL_COMPLETE');
      return;
    }

    if (info.isLastInLevel) {
      this.store.update((st) => {
        st.highestCompletedLevelIndex = Math.max(st.highestCompletedLevelIndex, info.levelIndex);
        st.lastCompletedLevelIndex = info.levelIndex;
        st.isUsingSpare = false;
        st.activeSpareQuestion = null;
        st.activeAnswer = null;
        st.screen = 'LEVEL_COMPLETE';
      }, { audioCue: { cue: 'LEVEL_COMPLETE', opts: {} } });
      if (!this.isHostMode) this.sound.playCue('LEVEL_COMPLETE');
      return;
    }

    this.store.update((st) => {
      st.currentQuestionIndex += 1;
      st.isUsingSpare = false;
      st.activeSpareQuestion = null;
      st.activeAnswer = null;
    });
    this.showCurrentQuestion();
  }

  continueNextLevel() {
    this.store.update((st) => {
      st.currentQuestionIndex += 1;
      st.isUsingSpare = false;
      st.activeSpareQuestion = null;
      st.activeAnswer = null;
      st.screen = 'LADDER';
    });
  }

  cashOut() {
    const secured = getSecuredPrize(this.store.state);
    this.store.update((st) => {
      st.finalReason = 'PLANTADO';
      st.finalPrizeMoney = secured.money;
      st.finalPrizeExtra = secured.extra;
      st.finalPenalty = '';
      st.screen = 'FINALE';
    }, { audioCue: { cue: 'LEVEL_COMPLETE', opts: {} } });
    if (!this.isHostMode) this.sound.playCue('LEVEL_COMPLETE');
  }

  showFinaleAfterFalse() {
    this.store.update((st) => {
      st.screen = 'FINALE';
    });
  }

  toggleMute() {
    const next = !this.store.state.audio.muted;
    this.store.update((s) => { s.audio.muted = next; });
    this.sound.updateConfig({ muted: next });
    this.showToast(next ? 'Audio silenciado' : 'Audio activado');
  }

  toggleCalmMotion() {
    this.store.update((s) => { s.calmMotion = !s.calmMotion; });
  }

  toggleDock() {
    this.store.update((s) => { s.showInScreenHostPanel = !s.showInScreenHostPanel; });
  }

  openHostWindow() {
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'host');
    window.open(url.toString(), 'evdlv-host-console', 'width=1020,height=780');
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // ---- KEYBOARD SHORTCUTS ----
  bindGlobalEvents() {
    document.addEventListener('pointerdown', () => this.unlockAudio(), { once: true });

    document.addEventListener('keydown', (e) => {
      if (this.editor.dialog.open) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = e.key.toLowerCase();
      const s = this.store.state;

      if (key === ' ') {
        e.preventDefault();
        if (s.screen === 'INTRO') this.startShow();
        else if (s.screen === 'LADDER') this.showCurrentQuestion();
        else if (s.screen === 'VERDICT_TRUE') this.advanceAfterTruth();
        else if (s.screen === 'VERDICT_FALSE') this.showFinaleAfterFalse();
        else if (s.screen === 'RED_BUTTON') this.enterSpareQuestion();
        else if (s.screen === 'LEVEL_COMPLETE') this.continueNextLevel();
      } else if (key === 's' || key === '1') {
        if (s.screen === 'QUESTION') this.lockAnswer('SI');
      } else if (key === 'n' || key === '2') {
        if (s.screen === 'QUESTION') this.lockAnswer('NO');
      } else if (key === 'v') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.revealVerdict('VERDAD');
      } else if (key === 'f') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.revealVerdict('FALSA');
      } else if (key === 'b') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.pressRedButton();
      } else if (key === 'r') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') {
          this.store.update((st) => { st.screen = 'SUSPENSE'; }, { audioCue: { cue: 'SUSPENSE', opts: {} } });
          if (!this.isHostMode) this.sound.playCue('SUSPENSE');
        }
      } else if (key === 'l') {
        this.showLadder();
      } else if (key === 'p') {
        this.emitAudio('APPLAUSE');
      } else if (key === 'm') {
        this.toggleMute();
      } else if (key === 'h' && !this.isHostMode) {
        this.toggleDock();
      } else if (key === 'e') {
        this.editor.open();
      }
    });
  }

  // ---- RENDER WITH VIEW TRANSITIONS ----
  render(useTransition = false) {
    if (this.isHostMode) {
      this.renderHostConsole();
      return;
    }

    const doUpdate = () => {
      this.tvRoot.setAttribute('data-screen', this.store.state.screen);
      this.tvRoot.setAttribute('data-calm', this.store.state.calmMotion ? 'true' : 'false');
      this.renderTopBar();
      this.renderTVScreen();
      this.renderFloatingDock();
    };

    if (useTransition && document.startViewTransition && !this.store.state.calmMotion && this.lastRenderedScreen !== this.store.state.screen) {
      const prevScreen = this.lastRenderedScreen;
      this.lastRenderedScreen = this.store.state.screen;
      const vt = document.startViewTransition(doUpdate);
      vt.finished.finally(() => {
        if (prevScreen !== this.store.state.screen) {
          this.screenSlot.querySelector('.screen')?.focus({ preventScroll: true });
        }
      });
    } else {
      const changed = this.lastRenderedScreen !== this.store.state.screen;
      this.lastRenderedScreen = this.store.state.screen;
      doUpdate();
      if (changed) {
        this.screenSlot.querySelector('.screen')?.focus({ preventScroll: true });
      }
    }
  }

  renderTopBar() {
    const s = this.store.state;
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const total = getTotalQuestions(s);
    const redLeft = Math.max(0, s.redButtonsMax - s.redButtonsUsed);

    const badges = document.getElementById('tv-badges');
    badges.replaceChildren(
      el('span', { class: 'tv-pill tv-pill--blue', text: info?.level?.name || 'Nivel 1' }),
      el('span', { class: 'tv-pill', text: `Pregunta ${Math.min(s.currentQuestionIndex + 1, total)} / ${total}` }),
      el('span', { class: 'tv-pill tv-pill--gold', text: formatPrize(info?.level) }),
      el('span', { class: 'tv-pill tv-pill--red', text: `Botón Rojo: ${redLeft}` })
    );

    const muteBtn = document.getElementById('btn-mute');
    muteBtn.textContent = s.audio.muted ? '🔇 Silencio' : '🔊 Audio';
    muteBtn.setAttribute('aria-pressed', s.audio.muted ? 'true' : 'false');

    const calmBtn = document.getElementById('btn-calm');
    calmBtn.textContent = s.calmMotion ? '▶ Animar' : '⏸ Calma';
    calmBtn.setAttribute('aria-pressed', s.calmMotion ? 'true' : 'false');

    const dockBtn = document.getElementById('btn-dock');
    dockBtn.setAttribute('aria-pressed', s.showInScreenHostPanel ? 'true' : 'false');
  }

  renderTVScreen() {
    const s = this.store.state;
    const slot = this.screenSlot;
    slot.replaceChildren();

    switch (s.screen) {
      case 'INTRO': slot.appendChild(this.buildIntroScreen(s)); break;
      case 'LADDER': slot.appendChild(this.buildLadderScreen(s)); break;
      case 'QUESTION': slot.appendChild(this.buildQuestionScreen(s)); break;
      case 'SUSPENSE': slot.appendChild(this.buildSuspenseScreen(s)); break;
      case 'VERDICT_TRUE': slot.appendChild(this.buildVerdadScreen(s)); break;
      case 'VERDICT_FALSE': slot.appendChild(this.buildFalsaScreen(s)); break;
      case 'RED_BUTTON': slot.appendChild(this.buildRedButtonScreen(s)); break;
      case 'LEVEL_COMPLETE': slot.appendChild(this.buildLevelCompleteScreen(s)); break;
      case 'FINALE': slot.appendChild(this.buildFinaleScreen(s)); break;
    }
  }

  buildIntroScreen(s) {
    const topPrize = s.levels[s.levels.length - 1];
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Inicio del programa' }, [
      el('div', { class: 'emblem-wrap' }, [
        el('div', { class: 'emblem-ring' }),
        el('div', { class: 'emblem-ring-inner' }),
        el('div', { class: 'emblem-text' }, [
          el('span', { class: 'emblem-el', text: 'EL' }),
          el('span', { class: 'emblem-valor', text: 'VALOR' }),
          el('span', { class: 'emblem-dela', text: 'DE LA' }),
          el('span', { class: 'emblem-verdad', text: 'VERDAD' }),
        ]),
      ]),
      el('div', { class: 'sillon-plate' }, [
        el('span', { class: 'sillon-label', text: 'En el sillón rojo' }),
        el('span', { class: 'sillon-name', text: s.contestant || 'Invitado Estrella' }),
        el('span', { class: 'sillon-sub', text: `Premio mayor: ${formatPrize(topPrize)} · ${getTotalQuestions(s)} preguntas` }),
      ]),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--primary', text: '▶ Iniciar Show', onclick: () => this.startShow() }),
        el('button', { type: 'button', class: 'btn-tv btn-tv--blue', text: '⚙ Premios y Preguntas', onclick: () => this.editor.open('tab-levels') }),
        el('button', { type: 'button', class: 'btn-tv btn-tv--ghost', text: '📺 Abrir Consola Producción', onclick: () => this.openHostWindow() }),
      ]),
    ]);
  }

  buildLadderScreen(s) {
    const map = getLevelMap(s);
    const secured = getSecuredPrize(s);
    const rows = map.map((entry) => {
      const isDone = entry.levelIndex <= s.highestCompletedLevelIndex;
      const isActive = !isDone && s.currentQuestionIndex >= entry.start && s.currentQuestionIndex <= entry.end;
      const boxes = [];
      for (let i = 0; i < entry.count; i++) {
        const qGlobal = entry.start + i;
        let cls = 'q-box';
        if (qGlobal < s.currentQuestionIndex || isDone) cls += ' is-done';
        else if (qGlobal === s.currentQuestionIndex) cls += ' is-current';
        boxes.push(el('span', { class: cls, text: String(qGlobal + 1) }));
      }
      return el('div', { class: `ladder-row ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''}` }, [
        el('div', { class: 'ladder-level-num', text: entry.level.name }),
        el('div', { class: 'ladder-boxes' }, boxes),
        el('div', { class: 'ladder-prize' }, [
          el('span', { class: 'ladder-money', text: entry.level.moneyPrize || '—' }),
          entry.level.extraPrize ? el('span', { class: 'ladder-extra', text: entry.level.extraPrize }) : null,
          entry.level.penalty ? el('span', { class: 'ladder-penalty', text: `Si miente: ${entry.level.penalty}` }) : null,
        ]),
      ]);
    });

    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Escalera de niveles y premios' }, [
      el('h1', { class: 'screen-heading', text: 'Niveles y Premios' }),
      el('div', { class: 'secured-strip', text: `Acumulado seguro: ${secured.combined}` }),
      el('div', { class: 'ladder-board' }, rows),
      el('div', { class: 'cta-row' }, [
        el('button', {
          type: 'button',
          class: 'btn-tv btn-tv--primary',
          text: `▶ Ir a la Pregunta ${s.currentQuestionIndex + 1}`,
          onclick: () => this.showCurrentQuestion(),
        }),
        el('button', {
          type: 'button',
          class: 'btn-tv btn-tv--ghost',
          text: 'Editar premios',
          onclick: () => this.editor.open('tab-levels'),
        }),
      ]),
    ]);
  }

  buildQuestionScreen(s) {
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const q = getCurrentQuestion(s);
    const redLeft = Math.max(0, s.redButtonsMax - s.redButtonsUsed);
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Pregunta actual' }, [
      el('div', { class: 'question-frame' }, [
        s.isUsingSpare ? el('div', { class: 'spare-ribbon', text: '● Pregunta de repuesto (Botón Rojo)' }) : null,
        el('div', {
          class: 'question-number',
          text: `${info?.level?.name || 'Nivel'} · Pregunta ${s.currentQuestionIndex + 1} de ${getTotalQuestions(s)} · Por ${formatPrize(info?.level)}`,
        }),
        el('h1', { class: 'question-text', text: q.text }),
      ]),
      el('div', { class: 'answer-choices' }, [
        el('button', {
          type: 'button',
          class: `answer-btn answer-btn--si ${s.activeAnswer === 'SI' ? 'is-selected' : ''}`,
          text: 'SÍ',
          onclick: () => this.lockAnswer('SI'),
        }),
        el('button', {
          type: 'button',
          class: `answer-btn answer-btn--no ${s.activeAnswer === 'NO' ? 'is-selected' : ''}`,
          text: 'NO',
          onclick: () => this.lockAnswer('NO'),
        }),
      ]),
      el('div', { class: 'cta-row' }, [
        redLeft > 0 ? el('button', {
          type: 'button',
          class: 'btn-tv btn-tv--ghost',
          style: 'border-color:rgba(255,46,61,0.65); color:#ffb8bd;',
          text: `🔴 Botón Rojo (${redLeft})`,
          onclick: () => this.pressRedButton(),
        }) : null,
        el('button', { type: 'button', class: 'btn-tv btn-tv--ghost', text: 'Ver Escalera (L)', onclick: () => this.showLadder() }),
      ]),
    ]);
  }

  buildSuspenseScreen(s) {
    const q = getCurrentQuestion(s);
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Suspenso del polígrafo' }, [
      el('div', { class: 'suspense-label', text: 'La respuesta es...' }),
      el('p', { class: 'suspense-question', text: q.text }),
      el('div', { class: 'suspense-answer-box', text: s.activeAnswer || '?' }),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--green', text: '✓ Revelar VERDAD (V)', onclick: () => this.revealVerdict('VERDAD') }),
        el('button', { type: 'button', class: 'btn-tv btn-tv--primary', text: '✕ Revelar FALSA (F)', onclick: () => this.revealVerdict('FALSA') }),
      ]),
    ]);
  }

  buildVerdadScreen(s) {
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const nextLabel = info?.isFinalQuestion
      ? '🏆 Ver Gran Final'
      : (info?.isLastInLevel ? `★ Superar ${info.level.name}` : 'Siguiente Pregunta →');
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Veredicto: Verdad' }, [
      el('h1', { class: 'verdict-word verdict-word--true', text: 'VERDAD' }),
      el('div', { class: 'verdict-detail-card' }, [
        el('div', { class: 'verdict-sub', text: `${s.contestant} respondió "${s.activeAnswer || '—'}" con la verdad` }),
      ]),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--green', text: nextLabel, onclick: () => this.advanceAfterTruth() }),
      ]),
    ]);
  }

  buildFalsaScreen(s) {
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Veredicto: Falsa' }, [
      el('h1', { class: 'verdict-word verdict-word--false', text: 'FALSA' }),
      el('div', { class: 'verdict-detail-card' }, [
        el('div', { class: 'verdict-sub', text: `${s.contestant} mintió y pierde el acumulado.` }),
        s.finalPenalty ? el('div', { style: 'margin-top:8px; color:#ffd166; font-weight:800; font-size:1.1rem;', text: `Castigo: ${s.finalPenalty}` }) : null,
      ]),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--primary', text: 'Ver Resumen Final', onclick: () => this.showFinaleAfterFalse() }),
        el('button', { type: 'button', class: 'btn-tv btn-tv--ghost', text: 'Nueva Partida', onclick: () => this.store.resetMatch(true) }),
      ]),
    ]);
  }

  buildRedButtonScreen() {
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Botón rojo activado' }, [
      el('h1', { class: 'verdict-word verdict-word--redbtn', text: '¡BOTÓN ROJO!' }),
      el('div', { class: 'verdict-detail-card' }, [
        el('div', { class: 'verdict-sub', text: 'Pregunta anulada por tus amigos. Entra la pregunta de repuesto.' }),
      ]),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--primary', text: 'Mostrar Pregunta de Repuesto →', onclick: () => this.enterSpareQuestion() }),
      ]),
    ]);
  }

  buildLevelCompleteScreen(s) {
    const lvl = s.levels[s.lastCompletedLevelIndex];
    const nextLvl = s.levels[s.lastCompletedLevelIndex + 1];
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Nivel superado' }, [
      el('div', { class: 'suspense-label', text: `¡Superaste el ${lvl?.name || 'Nivel'}!` }),
      el('h1', { class: 'level-win-prize', text: formatPrize(lvl) }),
      nextLvl ? el('p', {
        class: 'verdict-sub',
        text: `¿Te plantas con lo ganado o arriesgas todo por ${formatPrize(nextLvl)}?`,
      }) : null,
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--gold', text: '✋ Me planto con el premio', onclick: () => this.cashOut() }),
        nextLvl ? el('button', { type: 'button', class: 'btn-tv btn-tv--blue', text: `▶ Seguir a ${nextLvl.name}`, onclick: () => this.continueNextLevel() }) : null,
      ]),
    ]);
  }

  buildFinaleScreen(s) {
    const title = s.finalReason === 'GANADOR'
      ? '¡GANADOR DE LA VERDAD!'
      : (s.finalReason === 'PLANTADO' ? '¡SE PLANTÓ A TIEMPO!' : 'FIN DEL JUEGO');
    const truthCount = s.answersHistory.filter((h) => h.verdict === 'VERDAD').length;
    const redCount = s.answersHistory.filter((h) => h.verdict === 'BOTON_ROJO').length;

    const historyItems = s.answersHistory.map((h, i) =>
      el('div', { class: 'history-item' }, [
        el('span', { text: `${i + 1}. ${h.questionText}` }),
        el('span', { style: 'color:var(--text-secondary); font-weight:700;', text: h.answer }),
        el('span', { class: `history-badge history-badge--${h.verdict}`, text: h.verdict.replace('_', ' ') }),
      ])
    );

    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Resumen final' }, [
      el('h1', { class: 'screen-heading', text: title }),
      el('div', { class: 'finale-summary-grid' }, [
        el('div', { class: 'summary-stat' }, [
          el('div', { class: 'summary-stat-label', text: 'Participante' }),
          el('div', { class: 'summary-stat-val', text: s.contestant }),
        ]),
        el('div', { class: 'summary-stat' }, [
          el('div', { class: 'summary-stat-label', text: 'Premio Final' }),
          el('div', {
            class: 'summary-stat-val',
            style: 'color:var(--ev-gold);',
            text: s.finalPrizeExtra ? `${s.finalPrizeMoney} · ${s.finalPrizeExtra}` : s.finalPrizeMoney,
          }),
        ]),
        el('div', { class: 'summary-stat' }, [
          el('div', { class: 'summary-stat-label', text: 'Verdades / Botón Rojo' }),
          el('div', { class: 'summary-stat-val', text: `${truthCount} / ${redCount}` }),
        ]),
      ]),
      s.finalPenalty ? el('div', {
        class: 'verdict-detail-card',
        style: 'border-color:rgba(255,46,61,0.6); color:#ffd166; font-weight:800;',
        text: `Castigo pendiente: ${s.finalPenalty}`,
      }) : null,
      historyItems.length ? el('div', { class: 'history-list' }, historyItems) : null,
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-tv btn-tv--primary', text: '↺ Nueva Partida', onclick: () => this.store.resetMatch(true) }),
        el('button', { type: 'button', class: 'btn-tv btn-tv--blue', text: '⚙ Cambiar Participante / Preguntas', onclick: () => this.editor.open('tab-setup') }),
      ]),
    ]);
  }

  // ---- FLOATING DISCREET HOST DOCK (TV MODE, KEY H) ----
  renderFloatingDock() {
    const s = this.store.state;
    this.dockEl.hidden = !s.showInScreenHostPanel;
    if (!s.showInScreenHostPanel) return;

    const q = getCurrentQuestion(s);
    const truthLabel = q.truth === 'SI' ? 'Polígrafo secreto: VERDAD si dice SÍ'
      : (q.truth === 'NO' ? 'Polígrafo secreto: VERDAD si dice NO' : 'Modo Manual (tú decides V / F)');

    this.dockEl.replaceChildren(
      el('div', { class: 'host-dock-header' }, [
        el('h2', { class: 'host-dock-title', text: 'Panel Conductor (H)' }),
        el('button', { type: 'button', class: 'h-btn', text: '✕', 'aria-label': 'Cerrar panel', onclick: () => this.toggleDock() }),
      ]),
      el('div', { class: 'secret-truth-pill', text: truthLabel }),
      el('div', { class: 'dock-section' }, [
        el('span', { class: 'dock-section-label', text: 'Respuesta & Veredicto' }),
        el('div', { class: 'dock-grid' }, [
          el('button', { type: 'button', class: 'h-btn h-btn--blue', text: 'SÍ (S)', onclick: () => this.lockAnswer('SI') }),
          el('button', { type: 'button', class: 'h-btn h-btn--red', text: 'NO (N)', onclick: () => this.lockAnswer('NO') }),
          el('button', { type: 'button', class: 'h-btn h-btn--green', text: 'VERDAD (V)', onclick: () => this.revealVerdict('VERDAD') }),
          el('button', { type: 'button', class: 'h-btn h-btn--red', text: 'FALSA (F)', onclick: () => this.revealVerdict('FALSA') }),
        ]),
        el('div', { class: 'dock-grid' }, [
          el('button', { type: 'button', class: 'h-btn h-btn--gold', text: 'Botón Rojo (B)', onclick: () => this.pressRedButton() }),
          el('button', { type: 'button', class: 'h-btn', text: 'Escalera (L)', onclick: () => this.showLadder() }),
        ]),
      ]),
      el('div', { class: 'dock-section' }, [
        el('span', { class: 'dock-section-label', text: 'Soundboard' }),
        el('div', { class: 'dock-grid-3' }, [
          el('button', { type: 'button', class: 'h-btn', text: 'Intro', onclick: () => this.emitAudio('INTRO') }),
          el('button', { type: 'button', class: 'h-btn', text: 'Suspenso', onclick: () => this.emitAudio('SUSPENSE') }),
          el('button', { type: 'button', class: 'h-btn', text: 'Aplauso', onclick: () => this.emitAudio('APPLAUSE') }),
        ]),
      ]),
      el('div', { class: 'dock-section' }, [
        el('div', { class: 'dock-grid' }, [
          el('button', { type: 'button', class: 'h-btn', text: '⚙ Editor (E)', onclick: () => this.editor.open() }),
          el('button', { type: 'button', class: 'h-btn', text: 'Ventana Host', onclick: () => this.openHostWindow() }),
        ]),
      ])
    );
  }

  // ---- STANDALONE HOST PRODUCTION CONSOLE (?mode=host) ----
  renderHostConsole() {
    const s = this.store.state;
    const q = getCurrentQuestion(s);
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const redLeft = Math.max(0, s.redButtonsMax - s.redButtonsUsed);
    const truthHint = q.truth === 'SI' ? 'POLÍGRAFO: VERDAD = SÍ'
      : (q.truth === 'NO' ? 'POLÍGRAFO: VERDAD = NO' : 'POLÍGRAFO: MODO MANUAL');

    this.hostRoot.replaceChildren(
      el('div', { class: 'host-shell' }, [
        el('header', { class: 'host-header' }, [
          el('div', {}, [
            el('h1', { text: 'Consola de Producción · EVDLV' }),
            el('div', { style: 'font-size:0.84rem; color:var(--text-secondary);', text: `Participante: ${s.contestant} · Pantalla en vivo: ${s.screen}` }),
          ]),
          el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, [
            el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '⚙ Configurar', onclick: () => this.editor.open() }),
            el('button', {
              type: 'button',
              class: 'h-btn',
              text: s.audio.muted ? '🔇 Silenciado' : '🔊 Audio TV Activo',
              onclick: () => this.toggleMute(),
            }),
            el('button', { type: 'button', class: 'h-btn h-btn--red', text: '↺ Reiniciar Partida', onclick: () => this.store.resetMatch(true) }),
          ]),
        ]),
        el('div', { class: 'host-grid' }, [
          el('section', { class: 'host-card' }, [
            el('h2', { text: `Control en Vivo · ${info?.level?.name || 'Nivel'} · Pregunta ${s.currentQuestionIndex + 1} / ${getTotalQuestions(s)}` }),
            el('div', { class: 'host-q-preview', text: q.text }),
            el('div', { class: 'secret-truth-pill', text: `${truthHint} · Premio del nivel: ${formatPrize(info?.level)} · Castigo si miente: ${info?.level?.penalty || '—'}` }),
            el('div', { class: 'dock-grid' }, [
              el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '1. Mostrar Escalera', onclick: () => this.showLadder() }),
              el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '2. Mostrar Pregunta', onclick: () => this.showCurrentQuestion() }),
              el('button', { type: 'button', class: 'h-btn', text: 'Marcar SÍ + Suspenso', onclick: () => this.lockAnswer('SI') }),
              el('button', { type: 'button', class: 'h-btn', text: 'Marcar NO + Suspenso', onclick: () => this.lockAnswer('NO') }),
              el('button', { type: 'button', class: 'h-btn h-btn--green', text: '✓ Revelar VERDAD (V)', onclick: () => this.revealVerdict('VERDAD') }),
              el('button', { type: 'button', class: 'h-btn h-btn--red', text: '✕ Revelar FALSA (F)', onclick: () => this.revealVerdict('FALSA') }),
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: `🔴 Botón Rojo (${redLeft})`, onclick: () => this.pressRedButton() }),
              el('button', {
                type: 'button',
                class: 'h-btn',
                text: 'Siguiente / Avanzar →',
                onclick: () => {
                  if (s.screen === 'VERDICT_TRUE') this.advanceAfterTruth();
                  else if (s.screen === 'RED_BUTTON') this.enterSpareQuestion();
                  else if (s.screen === 'LEVEL_COMPLETE') this.continueNextLevel();
                  else if (s.screen === 'VERDICT_FALSE') this.showFinaleAfterFalse();
                  else this.showCurrentQuestion();
                },
              }),
            ]),
            el('div', { class: 'dock-grid' }, [
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: '✋ Me Planto (Cerrar con premio)', onclick: () => this.cashOut() }),
              el('button', { type: 'button', class: 'h-btn', text: 'Ir a Intro', onclick: () => this.store.update((st) => { st.screen = 'INTRO'; }) }),
            ]),
          ]),
          el('section', { class: 'host-card' }, [
            el('h2', { text: 'Soundboard TV (suena en Pantalla TV)' }),
            el('div', { class: 'dock-grid' }, [
              el('button', { type: 'button', class: 'h-btn', text: '🎬 Intro Show', onclick: () => this.emitAudio('INTRO') }),
              el('button', { type: 'button', class: 'h-btn', text: '💓 Suspenso', onclick: () => this.emitAudio('SUSPENSE') }),
              el('button', { type: 'button', class: 'h-btn h-btn--green', text: 'Verdad SFX', onclick: () => this.emitAudio('VERDAD') }),
              el('button', { type: 'button', class: 'h-btn h-btn--red', text: 'Falsa SFX', onclick: () => this.emitAudio('FALSA') }),
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: 'Botón Rojo SFX', onclick: () => this.emitAudio('BOTON_ROJO') }),
              el('button', { type: 'button', class: 'h-btn', text: '🏆 Nivel Win', onclick: () => this.emitAudio('LEVEL_COMPLETE') }),
              el('button', { type: 'button', class: 'h-btn', text: '👏 Aplausos', onclick: () => this.emitAudio('APPLAUSE') }),
              el('button', { type: 'button', class: 'h-btn', text: '■ Parar Audio', onclick: () => this.emitAudio('STOP_ALL') }),
            ]),
            el('h2', { style: 'margin-top:8px;', text: 'Atajos de teclado' }),
            el('div', { class: 'shortcuts-list' }, [
              el('span', {}, [el('kbd', { text: 'Space' }), 'Avanzar']),
              el('span', {}, [el('kbd', { text: 'S / 1' }), 'Marcar SÍ']),
              el('span', {}, [el('kbd', { text: 'N / 2' }), 'Marcar NO']),
              el('span', {}, [el('kbd', { text: 'V' }), 'VERDAD']),
              el('span', {}, [el('kbd', { text: 'F' }), 'FALSA']),
              el('span', {}, [el('kbd', { text: 'B' }), 'Botón Rojo']),
              el('span', {}, [el('kbd', { text: 'R' }), 'Suspenso']),
              el('span', {}, [el('kbd', { text: 'L' }), 'Escalera']),
              el('span', {}, [el('kbd', { text: 'P' }), 'Aplausos']),
              el('span', {}, [el('kbd', { text: 'M' }), 'Silencio']),
              el('span', {}, [el('kbd', { text: 'E' }), 'Editor']),
            ]),
          ]),
        ]),
      ])
    );
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  document.getElementById('btn-mute')?.addEventListener('click', () => app.toggleMute());
  document.getElementById('btn-calm')?.addEventListener('click', () => app.toggleCalmMotion());
  document.getElementById('btn-dock')?.addEventListener('click', () => app.toggleDock());
  document.getElementById('btn-editor')?.addEventListener('click', () => app.editor.open());
  document.getElementById('btn-fullscreen')?.addEventListener('click', () => app.toggleFullscreen());
  window.__EVDLV_APP__ = app;
});
