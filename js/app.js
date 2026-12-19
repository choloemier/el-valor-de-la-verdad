/**
 * Orquestador principal de El Valor de la Verdad — Edición Broadcast TV Real
 * - Pantalla TV (default): estudio broadcast limpio + Botón Rojo 3D + panel discreto (H)
 * - Consola de Producción (?mode=host): ventana separada sincronizada en tiempo real
 * - Audio: 100% pistas y voces ORIGINALES con precarga RAM y cero fallos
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
    this.sound.onError = (msg) => this.showToast(msg);
    this.isHostMode = this.store.isHostMode;
    this.suspenseTimer = null;
    this.toastTimer = null;
    this.polygraph = null;
    this.cleanMode = false;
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
      this.sound.onStatusChange((prog) => this.updateAudioBadge(prog));
      this.updateAudioBadge(this.sound.getReadyProgress());
    }

    this.bindGlobalEvents();
    this.store.subscribe((state, kind, payload) => this.handleStoreEvent(state, kind, payload));
    this.render(false);
    this.updatePolygraphMode();
  }

  unlockAudio() {
    this.sound.ensureContext();
    this.sound.preloadAll();
  }

  updateAudioBadge(prog) {
    const dot = document.getElementById('audio-ready-dot');
    const txt = document.getElementById('audio-ready-text');
    if (!dot || !txt) return;
    if (prog.done) {
      dot.classList.add('is-ready');
      txt.textContent = `${prog.ready}/${prog.total}`;
    } else if (prog.ready > 0) {
      dot.classList.remove('is-ready');
      txt.textContent = `${prog.ready}/${prog.total}`;
    } else {
      dot.classList.remove('is-ready');
      txt.textContent = 'Audio';
    }
  }

  showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
    }, 2600);
  }

  handleStoreEvent(state, kind, payload) {
    this.sound.updateConfig(state.audio);
    if (kind === 'audio' && payload && !this.isHostMode) {
      this.sound.playCue(payload.cue, payload.opts || {});
      return;
    }
    if (kind === 'sync' && payload && !this.isHostMode) {
      this.sound.playCue(payload.cue, payload.opts || {});
    }
    this.render(kind === 'update' || kind === 'sync');
    this.updatePolygraphMode();
  }

  emitAudio(cue, opts = {}) {
    if (this.isHostMode) {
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

  // ---- SHOW ACTIONS ----
  startShow() {
    this.unlockAudio();
    const contestant = (this.store.state.contestant || '').trim() || 'Invitado Estrella';
    const opts = { contestant };
    this.store.update((s) => {
      s.contestant = contestant;
      s.screen = 'LADDER';
      s.statusMessage = '';
    }, { audioCue: { cue: 'INTRO', opts } });
    if (!this.isHostMode) this.sound.playCue('INTRO', opts);
  }

  showLadder() {
    this.store.update((s) => { s.screen = 'LADDER'; });
  }

  getQuestionCueOpts() {
    const s = this.store.state;
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const q = getCurrentQuestion(s);
    return {
      bedTier: info?.level?.bedTier || Math.min(6, (info?.levelIndex || 0) + 1),
      isFinal: !!info?.isFinalQuestion && !s.isUsingSpare,
      isSpare: !!s.isUsingSpare,
      questionNum: Math.min(s.currentQuestionIndex + 1, getTotalQuestions(s)),
      prizeText: formatPrize(info?.level),
      contestant: (s.contestant || '').trim(),
      questionText: q.text,
    };
  }

  showCurrentQuestion() {
    clearTimeout(this.suspenseTimer);
    const cueOpts = this.getQuestionCueOpts();
    this.unlockAudio();
    this.store.update((st) => {
      st.screen = 'QUESTION';
      st.activeAnswer = null;
    }, { audioCue: { cue: 'QUESTION', opts: cueOpts } });
    if (!this.isHostMode) this.sound.playCue('QUESTION', cueOpts);
  }

  readCurrentQuestion() {
    this.emitAudio('READ_QUESTION', this.getQuestionCueOpts());
  }

  announceContestant() {
    const contestant = (this.store.state.contestant || '').trim() || 'Invitado Estrella';
    this.emitAudio('ANNOUNCE_PLAYER', { contestant });
  }

  discoverAnswer() {
    clearTimeout(this.suspenseTimer);
    this.unlockAudio();
    this.store.update((s) => {
      s.activeAnswer = null;
      s.screen = 'SUSPENSE';
    }, { audioCue: { cue: 'SUSPENSE', opts: {} } });
    if (!this.isHostMode) {
      this.sound.playCue('ANSWER_LOCK');
      setTimeout(() => {
        if (this.store.state.screen === 'SUSPENSE') this.sound.playCue('SUSPENSE');
      }, 280);
    }

    const s = this.store.state;
    const q = getCurrentQuestion(s);
    if (s.audio.usePolygraphOnReveal && (q.truth === 'VERDAD' || q.truth === 'FALSA')) {
      const delayMs = Math.max(1500, (Number(s.audio.suspenseBeforeVerdictSec) || 6.5) * 1000);
      this.suspenseTimer = setTimeout(() => {
        if (this.store.state.screen === 'SUSPENSE') {
          this.revealVerdict(q.truth);
        }
      }, delayMs);
    }
  }

  revealVerdict(verdict) {
    clearTimeout(this.suspenseTimer);
    this.unlockAudio();
    const s = this.store.state;
    const q = getCurrentQuestion(s);
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const levelName = info?.level?.name || 'Nivel';
    const isFinal = !!info?.isFinalQuestion && !s.isUsingSpare;

    if (verdict === 'VERDAD') {
      const opts = { isFinal };
      this.store.update((st) => {
        st.screen = 'VERDICT_TRUE';
        st.answersHistory.push({
          questionText: q.text,
          answer: st.activeAnswer || '—',
          verdict: 'VERDAD',
          levelName,
          isSpare: st.isUsingSpare,
        });
      }, { audioCue: { cue: 'VERDAD', opts } });
      if (!this.isHostMode) this.sound.playCue('VERDAD', opts);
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
    this.unlockAudio();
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
      bedTier: info?.level?.bedTier || Math.min(6, (info?.levelIndex || 0) + 1),
      isFinal: false,
      questionText: s.activeSpareQuestion?.text || '',
    };
    this.unlockAudio();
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
    this.store.update((st) => { st.screen = 'FINALE'; });
  }

  toggleMute() {
    const next = !this.store.state.audio.muted;
    this.store.update((s) => { s.audio.muted = next; });
    this.sound.updateConfig({ muted: next });
    this.showToast(next ? 'Audio silenciado' : 'Audio activado');
  }

  toggleCleanMode() {
    this.cleanMode = !this.cleanMode;
    this.tvRoot?.setAttribute('data-clean', this.cleanMode ? 'true' : 'false');
    this.showToast(this.cleanMode ? 'Modo TV limpio activo (T para mostrar controles)' : 'Controles visibles');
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
        else if (s.screen === 'QUESTION') this.discoverAnswer();
        else if (s.screen === 'VERDICT_TRUE') this.advanceAfterTruth();
        else if (s.screen === 'VERDICT_FALSE') this.showFinaleAfterFalse();
        else if (s.screen === 'RED_BUTTON') this.enterSpareQuestion();
        else if (s.screen === 'LEVEL_COMPLETE') this.continueNextLevel();
      } else if (key === 'q') {
        if (s.screen === 'QUESTION') this.readCurrentQuestion();
      } else if (key === 'v') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.revealVerdict('VERDAD');
      } else if (key === 'f') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.revealVerdict('FALSA');
      } else if (key === 'b') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.pressRedButton();
      } else if (key === 'r') {
        if (s.screen === 'QUESTION' || s.screen === 'SUSPENSE') this.discoverAnswer();
      } else if (key === 'l') {
        this.showLadder();
      } else if (key === 'p') {
        this.emitAudio('APPLAUSE');
      } else if (key === 'm') {
        this.toggleMute();
      } else if (key === 't' && !this.isHostMode) {
        this.toggleCleanMode();
      } else if (key === 'h' && !this.isHostMode) {
        this.toggleDock();
      } else if (key === 'e') {
        this.editor.open();
      }
    });
  }

  // ---- RENDER ----
  render(useTransition = false) {
    if (this.isHostMode) {
      this.renderHostConsole();
      return;
    }

    const doUpdate = () => {
      this.tvRoot.setAttribute('data-screen', this.store.state.screen);
      this.tvRoot.setAttribute('data-calm', this.store.state.calmMotion ? 'true' : 'false');
      this.tvRoot.setAttribute('data-clean', this.cleanMode ? 'true' : 'false');
      this.updateCornerControls();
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

  updateCornerControls() {
    const s = this.store.state;
    const muteBtn = document.getElementById('btn-mute');
    if (muteBtn) {
      muteBtn.textContent = s.audio.muted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-pressed', s.audio.muted ? 'true' : 'false');
    }
    const dockBtn = document.getElementById('btn-dock');
    if (dockBtn) {
      dockBtn.setAttribute('aria-pressed', s.showInScreenHostPanel ? 'true' : 'false');
    }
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
    const nameInput = el('input', {
      type: 'text',
      id: 'intro-contestant-input',
      class: 'lower-third-input',
      value: s.contestant || '',
      placeholder: 'ESCRIBE TU NOMBRE',
      maxlength: '48',
      'aria-label': 'Nombre del participante en el sillón rojo',
      oninput: (e) => {
        // Save silently without re-rendering so input focus stays intact while typing
        this.store.state.contestant = e.target.value;
        this.store.save(true);
      },
      onkeydown: (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          this.startShow();
        }
      },
    });
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Inicio del programa' }, [
      el('div', { class: 'emblem-stage' }, [
        el('div', { class: 'emblem-outer-halo' }),
        el('div', { class: 'emblem-ring' }),
        el('div', { class: 'emblem-dial' }),
        el('div', { class: 'emblem-stack' }, [
          el('span', { class: 'emblem-el', text: 'EL' }),
          el('span', { class: 'emblem-valor', text: 'VALOR' }),
          el('span', { class: 'emblem-dela', text: 'DE LA' }),
          el('span', { class: 'emblem-verdad', text: 'VERDAD' }),
        ]),
      ]),
      el('div', { class: 'lower-third-plate' }, [
        el('span', { class: 'lower-third-eyebrow', text: 'En el sillón rojo' }),
        nameInput,
        el('span', { class: 'lower-third-prize', text: `Premio mayor: ${formatPrize(topPrize)} · ${getTotalQuestions(s)} preguntas` }),
        el('span', { class: 'lower-third-hint', text: 'Escribe el nombre · el presentador lo anunciará al iniciar' }),
      ]),
      el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--red', text: '▶ Comenzar Programa', onclick: () => this.startShow() }),
      el('div', { class: 'subtle-links' }, [
        el('button', { type: 'button', class: 'link-btn', text: '🎤 Probar nombre', onclick: () => this.announceContestant() }),
        el('span', { text: '·' }),
        el('button', {
          type: 'button',
          class: 'link-btn',
          style: this.sound.hasFishConfigured() ? 'color:var(--ev-green);' : 'color:var(--ev-gold);',
          text: this.sound.hasFishConfigured() ? '✓ Voz Fish Audio' : '🎙️ Voz Presentador (Fish Audio)',
          onclick: () => this.editor.open('tab-audio'),
        }),
        el('span', { text: '·' }),
        el('button', { type: 'button', class: 'link-btn', text: '⚙ Premios y preguntas', onclick: () => this.editor.open('tab-levels') }),
        el('span', { text: '·' }),
        el('button', { type: 'button', class: 'link-btn', text: '📺 Consola producción', onclick: () => this.openHostWindow() }),
        el('span', { text: '·' }),
        el('button', { type: 'button', class: 'link-btn', text: '🎛 Panel conductor (H)', onclick: () => this.toggleDock() }),
      ]),
    ]);
  }

  buildLadderScreen(s) {
    const map = getLevelMap(s);
    const secured = getSecuredPrize(s);
    const rows = map.map((entry, idx) => {
      const isDone = entry.levelIndex <= s.highestCompletedLevelIndex;
      const isActive = !isDone && s.currentQuestionIndex >= entry.start && s.currentQuestionIndex <= entry.end;
      const isTop = idx === map.length - 1;
      const pips = [];
      for (let i = 0; i < entry.count; i++) {
        const qGlobal = entry.start + i;
        let cls = 'q-pip';
        if (qGlobal < s.currentQuestionIndex || isDone) cls += ' is-done';
        else if (qGlobal === s.currentQuestionIndex) cls += ' is-current';
        pips.push(el('span', { class: cls, text: String(qGlobal + 1) }));
      }
      return el('div', { class: `ladder-bar ${isTop ? 'is-top' : ''} ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''}` }, [
        el('div', { class: 'ladder-lvl', text: isTop ? `★ ${entry.level.name}` : entry.level.name }),
        el('div', { class: 'ladder-pips' }, pips),
        el('div', { class: 'ladder-prize-col' }, [
          el('span', { class: 'ladder-money', text: entry.level.moneyPrize || '—' }),
          entry.level.extraPrize ? el('span', { class: 'ladder-extra', text: entry.level.extraPrize }) : null,
          entry.level.penalty ? el('span', { class: 'ladder-penalty', text: `Si miente: ${entry.level.penalty}` }) : null,
        ]),
      ]);
    });

    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Escalera de niveles y premios' }, [
      el('h1', { class: 'broadcast-title', text: 'Niveles y Premios' }),
      el('div', { class: 'secured-ticker', text: `Acumulado seguro: ${secured.combined}` }),
      el('div', { class: 'ladder-tower' }, rows),
      el('div', { class: 'cta-row' }, [
        el('button', {
          type: 'button',
          class: 'btn-broadcast btn-broadcast--red',
          text: `▶ Pregunta ${s.currentQuestionIndex + 1}`,
          onclick: () => this.showCurrentQuestion(),
        }),
        el('button', {
          type: 'button',
          class: 'btn-broadcast btn-broadcast--dark',
          text: '⚙ Editar premios',
          onclick: () => this.editor.open('tab-levels'),
        }),
      ]),
    ]);
  }

  buildQuestionScreen(s) {
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const q = getCurrentQuestion(s);
    const redLeft = Math.max(0, s.redButtonsMax - s.redButtonsUsed);
    const qNum = String(Math.min(s.currentQuestionIndex + 1, getTotalQuestions(s))).padStart(2, '0');
    const qTot = String(getTotalQuestions(s)).padStart(2, '0');

    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Pregunta actual' }, [
      el('div', { class: 'q-broadcast-header' }, [
        el('span', { class: 'q-hdr-seg q-hdr-seg--cyan', text: info?.level?.name || 'Nivel' }),
        el('span', { class: 'q-hdr-seg', text: `PREGUNTA ${qNum} / ${qTot}` }),
        el('span', { class: 'q-hdr-seg q-hdr-seg--prize', text: formatPrize(info?.level) }),
      ]),
      el('div', { class: 'question-hero-board' }, [
        s.isUsingSpare ? el('div', { class: 'spare-badge', text: '● Pregunta de repuesto · Botón Rojo' }) : null,
        el('h1', { class: 'question-text', text: q.text }),
      ]),
      el('div', { class: 'question-console-row' }, [
        el('button', {
          type: 'button',
          class: 'discover-btn',
          text: '▶ Descubrir Respuesta',
          onclick: () => this.discoverAnswer(),
        }),
        el('div', { class: 'red-button-unit' }, [
          el('button', {
            type: 'button',
            class: 'red-dome-btn',
            disabled: redLeft <= 0,
            'aria-label': `Presionar Botón Rojo (${redLeft} disponibles)`,
            title: redLeft > 0 ? 'Botón Rojo — Anula la pregunta (B)' : 'Botón Rojo agotado',
            onclick: () => this.pressRedButton(),
          }),
          el('span', { class: 'red-dome-label', text: redLeft > 0 ? `Botón Rojo (${redLeft})` : 'Agotado' }),
        ]),
      ]),
      el('div', { class: 'subtle-links judge-controls' }, [
        el('button', { type: 'button', class: 'link-btn', text: '🔊 Leer pregunta (Q)', onclick: () => this.readCurrentQuestion() }),
        el('span', { text: '·' }),
        el('button', { type: 'button', class: 'link-btn', text: 'Ver escalera (L)', onclick: () => this.showLadder() }),
        el('span', { text: '·' }),
        el('button', { type: 'button', class: 'link-btn', text: 'Ocultar controles (T)', onclick: () => this.toggleCleanMode() }),
      ]),
    ]);
  }

  buildSuspenseScreen(s) {
    const q = getCurrentQuestion(s);
    const isManual = q.truth === 'manual' || !s.audio.usePolygraphOnReveal;
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Suspenso del polígrafo' }, [
      el('div', { class: 'suspense-caption', text: 'La respuesta es...' }),
      el('p', { class: 'suspense-q-recall', text: q.text }),
      el('div', { class: 'polygraph-core', role: 'status', 'aria-live': 'polite' }, [
        el('div', { class: 'polygraph-core-ring', 'aria-hidden': 'true' }),
        el('span', { class: 'polygraph-core-text', text: 'Analizando' }),
      ]),
      isManual ? el('div', { class: 'subtle-links judge-controls', text: 'Modo manual: pulsa V (Verdad) o F (Falsa) en tu teclado' }) : null,
    ]);
  }

  buildVerdadScreen(s) {
    const info = getLevelInfoForQuestion(s, s.currentQuestionIndex);
    const nextLabel = info?.isFinalQuestion
      ? '🏆 Ver Gran Final'
      : (info?.isLastInLevel ? `★ Superar ${info.level.name}` : 'Siguiente Pregunta →');
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Veredicto: Verdad' }, [
      el('h1', { class: 'verdict-massive verdict-massive--true', text: 'VERDAD' }),
      el('div', { class: 'verdict-band', text: `${s.contestant || 'El participante'} dijo la verdad` }),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--green', text: nextLabel, onclick: () => this.advanceAfterTruth() }),
      ]),
    ]);
  }

  buildFalsaScreen(s) {
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Veredicto: Falsa' }, [
      el('h1', { class: 'verdict-massive verdict-massive--false', text: 'FALSA' }),
      el('div', { class: 'verdict-band' }, [
        `${s.contestant || 'El participante'} mintió y pierde el acumulado.`,
        s.finalPenalty ? el('div', { style: 'margin-top:6px; color:var(--ev-gold);', text: `Castigo: ${s.finalPenalty}` }) : null,
      ]),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--red', text: 'Ver Resumen Final', onclick: () => this.showFinaleAfterFalse() }),
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--dark', text: 'Nueva Partida', onclick: () => this.store.resetMatch(true) }),
      ]),
    ]);
  }

  buildRedButtonScreen() {
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Botón rojo activado' }, [
      el('h1', { class: 'verdict-massive verdict-massive--redbtn', text: '¡BOTÓN ROJO!' }),
      el('div', { class: 'verdict-band', text: 'Pregunta anulada · Entra la pregunta de repuesto' }),
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--red', text: 'Mostrar Repuesto →', onclick: () => this.enterSpareQuestion() }),
      ]),
    ]);
  }

  buildLevelCompleteScreen(s) {
    const lvl = s.levels[s.lastCompletedLevelIndex];
    const nextLvl = s.levels[s.lastCompletedLevelIndex + 1];
    return el('section', { class: 'screen', tabindex: '-1', 'aria-label': 'Nivel superado' }, [
      el('div', { class: 'suspense-caption', text: `¡Superaste el ${lvl?.name || 'Nivel'}!` }),
      el('h1', { class: 'level-win-amount', text: formatPrize(lvl) }),
      nextLvl ? el('div', { class: 'verdict-band', text: `¿Te plantas con lo ganado o arriesgas todo por ${formatPrize(nextLvl)}?` }) : null,
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--gold', text: '✋ Me Planto', onclick: () => this.cashOut() }),
        nextLvl ? el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--cyan', text: `▶ Seguir a ${nextLvl.name}`, onclick: () => this.continueNextLevel() }) : null,
      ]),
    ]);
  }

  buildFinaleScreen(s) {
    const title = s.finalReason === 'GANADOR'
      ? '¡Ganador de la Verdad!'
      : (s.finalReason === 'PLANTADO' ? '¡Se plantó a tiempo!' : 'Fin del Programa');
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
      el('h1', { class: 'broadcast-title', text: title }),
      el('div', { class: 'finale-grid' }, [
        el('div', { class: 'finale-tile' }, [
          el('div', { class: 'finale-tile-lbl', text: 'Participante' }),
          el('div', { class: 'finale-tile-val', text: s.contestant }),
        ]),
        el('div', { class: 'finale-tile' }, [
          el('div', { class: 'finale-tile-lbl', text: 'Premio Final' }),
          el('div', {
            class: 'finale-tile-val',
            style: 'color:var(--ev-gold);',
            text: s.finalPrizeExtra ? `${s.finalPrizeMoney} · ${s.finalPrizeExtra}` : s.finalPrizeMoney,
          }),
        ]),
        el('div', { class: 'finale-tile' }, [
          el('div', { class: 'finale-tile-lbl', text: 'Verdades / Botón Rojo' }),
          el('div', { class: 'finale-tile-val', text: `${truthCount} / ${redCount}` }),
        ]),
      ]),
      s.finalPenalty ? el('div', { class: 'verdict-band', style: 'color:var(--ev-gold);', text: `Castigo pendiente: ${s.finalPenalty}` }) : null,
      historyItems.length ? el('div', { class: 'history-list' }, historyItems) : null,
      el('div', { class: 'cta-row' }, [
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--red', text: '↺ Nueva Partida', onclick: () => this.store.resetMatch(true) }),
        el('button', { type: 'button', class: 'btn-broadcast btn-broadcast--dark', text: '⚙ Configurar', onclick: () => this.editor.open('tab-setup') }),
      ]),
    ]);
  }

  // ---- FLOATING DISCREET HOST DOCK (KEY H) ----
  renderFloatingDock() {
    const s = this.store.state;
    this.dockEl.hidden = !s.showInScreenHostPanel;
    if (!s.showInScreenHostPanel) return;

    const q = getCurrentQuestion(s);
    const truthLabel = q.truth === 'VERDAD'
      ? 'Auto: VERDAD (pulsa F en suspenso para forzar FALSA)'
      : (q.truth === 'FALSA' ? 'Auto: FALSA (pulsa V en suspenso para forzar VERDAD)'
        : 'Modo Manual (tú decides V / F)');

    this.dockEl.replaceChildren(
      el('div', { class: 'host-dock-header' }, [
        el('h2', { class: 'host-dock-title', text: 'Panel Conductor (H)' }),
        el('button', { type: 'button', class: 'h-btn', text: '✕', 'aria-label': 'Cerrar panel', onclick: () => this.toggleDock() }),
      ]),
      el('div', { class: 'secret-truth-pill', text: truthLabel }),
      el('div', { class: 'dock-section' }, [
        el('span', { class: 'dock-section-label', text: 'Acciones en Vivo' }),
        el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '▶ Descubrir Respuesta (Space)', onclick: () => this.discoverAnswer() }),
        el('div', { class: 'dock-grid' }, [
          el('button', { type: 'button', class: 'h-btn h-btn--green', text: 'Forzar VERDAD (V)', onclick: () => this.revealVerdict('VERDAD') }),
          el('button', { type: 'button', class: 'h-btn h-btn--red', text: 'Forzar FALSA (F)', onclick: () => this.revealVerdict('FALSA') }),
          el('button', { type: 'button', class: 'h-btn h-btn--gold', text: 'Botón Rojo (B)', onclick: () => this.pressRedButton() }),
          el('button', { type: 'button', class: 'h-btn', text: 'Escalera (L)', onclick: () => this.showLadder() }),
        ]),
      ]),
      el('div', { class: 'dock-section' }, [
        el('span', { class: 'dock-section-label', text: 'Voz Presentador & Audios' }),
        el('div', { class: 'dock-grid' }, [
          el('button', { type: 'button', class: 'h-btn', text: '🎤 Anunciar Nombre', onclick: () => this.announceContestant() }),
          el('button', { type: 'button', class: 'h-btn', text: '🔊 Leer Pregunta (Q)', onclick: () => this.readCurrentQuestion() }),
        ]),
        el('div', { class: 'dock-grid-3' }, [
          el('button', { type: 'button', class: 'h-btn', text: 'Intro', onclick: () => this.emitAudio('INTRO', { contestant: s.contestant }) }),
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
    const truthHint = q.truth === 'VERDAD'
      ? 'AUTO: VERDAD (pulsa F para forzar FALSA)'
      : (q.truth === 'FALSA' ? 'AUTO: FALSA (pulsa V para forzar VERDAD)'
        : 'POLÍGRAFO: MODO MANUAL');

    this.hostRoot.replaceChildren(
      el('div', { class: 'host-shell' }, [
        el('header', { class: 'host-header' }, [
          el('div', {}, [
            el('h1', { text: 'Consola de Producción · EVDLV' }),
            el('div', { style: 'font-size:0.84rem; color:var(--text-secondary);', text: `Participante: ${s.contestant} · En vivo: ${s.screen}` }),
          ]),
          el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, [
            el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '⚙ Configurar', onclick: () => this.editor.open() }),
            el('button', {
              type: 'button',
              class: 'h-btn',
              text: s.audio.muted ? '🔇 Silenciado' : '🔊 Audio TV Activo',
              onclick: () => this.toggleMute(),
            }),
            el('button', { type: 'button', class: 'h-btn h-btn--red', text: '↺ Reiniciar', onclick: () => this.store.resetMatch(true) }),
          ]),
        ]),
        el('div', { class: 'host-grid' }, [
          el('section', { class: 'host-card' }, [
            el('h2', { text: `Control en Vivo · ${info?.level?.name || 'Nivel'} · Pregunta ${s.currentQuestionIndex + 1} / ${getTotalQuestions(s)}` }),
            el('div', { class: 'host-q-preview', text: q.text }),
            el('div', { class: 'secret-truth-pill', text: `${truthHint} · Premio: ${formatPrize(info?.level)} · Castigo: ${info?.level?.penalty || '—'}` }),
            el('div', { class: 'dock-grid' }, [
              el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '1. Mostrar Escalera', onclick: () => this.showLadder() }),
              el('button', { type: 'button', class: 'h-btn h-btn--blue', text: '2. Mostrar Pregunta', onclick: () => this.showCurrentQuestion() }),
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: '▶ Descubrir Respuesta', onclick: () => this.discoverAnswer() }),
              el('button', { type: 'button', class: 'h-btn', text: '🔊 Leer Pregunta (Q)', onclick: () => this.readCurrentQuestion() }),
              el('button', { type: 'button', class: 'h-btn h-btn--green', text: '✓ Forzar VERDAD (V)', onclick: () => this.revealVerdict('VERDAD') }),
              el('button', { type: 'button', class: 'h-btn h-btn--red', text: '✕ Forzar FALSA (F)', onclick: () => this.revealVerdict('FALSA') }),
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: `🔴 Botón Rojo (${redLeft})`, onclick: () => this.pressRedButton() }),
              el('button', {
                type: 'button',
                class: 'h-btn',
                text: 'Avanzar →',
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
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: '✋ Me Planto', onclick: () => this.cashOut() }),
              el('button', { type: 'button', class: 'h-btn', text: 'Ir a Intro', onclick: () => this.store.update((st) => { st.screen = 'INTRO'; }) }),
            ]),
          ]),
          el('section', { class: 'host-card' }, [
            el('h2', { text: 'Soundboard Original TV' }),
            el('div', { class: 'dock-grid' }, [
              el('button', { type: 'button', class: 'h-btn', text: '🎬 Intro Original', onclick: () => this.emitAudio('INTRO', { contestant: s.contestant }) }),
              el('button', { type: 'button', class: 'h-btn', text: '🎤 Anunciar Nombre', onclick: () => this.announceContestant() }),
              el('button', { type: 'button', class: 'h-btn', text: '💓 La Respuesta Es...', onclick: () => this.emitAudio('SUSPENSE') }),
              el('button', { type: 'button', class: 'h-btn h-btn--green', text: 'Verdad Original', onclick: () => this.emitAudio('VERDAD') }),
              el('button', { type: 'button', class: 'h-btn h-btn--red', text: 'Falsa Original', onclick: () => this.emitAudio('FALSA') }),
              el('button', { type: 'button', class: 'h-btn h-btn--gold', text: 'Botón Rojo', onclick: () => this.emitAudio('BOTON_ROJO') }),
              el('button', { type: 'button', class: 'h-btn', text: '🏆 Nivel Superado', onclick: () => this.emitAudio('LEVEL_COMPLETE') }),
              el('button', { type: 'button', class: 'h-btn', text: '👏 Aplausos', onclick: () => this.emitAudio('APPLAUSE') }),
              el('button', { type: 'button', class: 'h-btn', text: '■ Parar Audio', onclick: () => this.emitAudio('STOP_ALL') }),
            ]),
            el('h2', { style: 'margin-top:8px;', text: 'Atajos de teclado' }),
            el('div', { class: 'shortcuts-list' }, [
              el('span', {}, [el('kbd', { text: 'Space' }), 'Avanzar / Descubrir']),
              el('span', {}, [el('kbd', { text: 'Q' }), 'Leer pregunta']),
              el('span', {}, [el('kbd', { text: 'V' }), 'Forzar VERDAD']),
              el('span', {}, [el('kbd', { text: 'F' }), 'Forzar FALSA']),
              el('span', {}, [el('kbd', { text: 'B' }), 'Botón Rojo']),
              el('span', {}, [el('kbd', { text: 'R' }), 'Suspenso']),
              el('span', {}, [el('kbd', { text: 'L' }), 'Escalera']),
              el('span', {}, [el('kbd', { text: 'T' }), 'TV Limpio']),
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
  document.getElementById('btn-home-bug')?.addEventListener('click', () => app.showLadder());
  document.getElementById('btn-mute')?.addEventListener('click', () => app.toggleMute());
  document.getElementById('btn-dock')?.addEventListener('click', () => app.toggleDock());
  document.getElementById('btn-editor')?.addEventListener('click', () => app.editor.open());
  document.getElementById('btn-fullscreen')?.addEventListener('click', () => app.toggleFullscreen());
  window.__EVDLV_APP__ = app;
});
