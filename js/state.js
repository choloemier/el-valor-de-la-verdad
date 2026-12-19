/**
 * Estado global serializable + persistencia localStorage +
 * sincronización en tiempo real entre Pantalla TV y Consola de Producción
 * vía BroadcastChannel('evdlv-studio-sync') + fallback storage event.
 */
import { clonePreset, DEFAULT_AUDIO_CONFIG } from './presets.js';

const STORAGE_KEY = 'evdlv_studio_state_v1';
const PROFILES_KEY = 'evdlv_studio_profiles_v1';
const CHANNEL_NAME = 'evdlv-studio-sync';

const VALID_SCREENS = [
  'INTRO',
  'LADDER',
  'QUESTION',
  'SUSPENSE',
  'VERDICT_TRUE',
  'VERDICT_FALSE',
  'RED_BUTTON',
  'LEVEL_COMPLETE',
  'FINALE',
];

function uid(prefix = 'q') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createInitialState(presetId = 'clasico2025') {
  const p = clonePreset(presetId);
  return {
    version: 4,
    updatedAt: Date.now(),
    presetId: p.id,
    contestant: 'Invitado Estrella',
    companions: 'Amigos en el set',
    screen: 'INTRO', // one of VALID_SCREENS
    levels: p.levels,
    questions: p.questions,
    spareQuestions: p.spareQuestions,
    redButtonsMax: p.redButtonsMax,
    redButtonsUsed: 0,
    audio: { ...DEFAULT_AUDIO_CONFIG },
    // Live round state
    currentQuestionIndex: 0, // linear index across levels
    isUsingSpare: false,
    activeSpareQuestion: null,
    activeAnswer: null, // 'SI' | 'NO' | null
    answersHistory: [], // { questionText, answer, verdict: 'VERDAD'|'FALSA'|'BOTON_ROJO', levelName, isSpare }
    highestCompletedLevelIndex: -1, // -1 none completed yet
    lastCompletedLevelIndex: -1,
    statusMessage: '',
    finalReason: '', // 'PLANTADO' | 'GANADOR' | 'FALSA'
    finalPrizeMoney: 'S/. 0',
    finalPrizeExtra: '',
    finalPenalty: '',
    calmMotion: false,
    // Ephemeral audio cue command for TV window sync
    lastAudioCue: null, // { id, cue, ts }
    // UI state (local preferred, not clobbering host)
    showInScreenHostPanel: false,
  };
}

export function getLevelMap(state) {
  const map = [];
  let cursor = 0;
  state.levels.forEach((lvl, lvlIdx) => {
    const count = Math.max(1, Number(lvl.count) || 1);
    map.push({
      levelIndex: lvlIdx,
      level: lvl,
      start: cursor,
      end: cursor + count - 1, // inclusive
      count,
    });
    cursor += count;
  });
  return map;
}

export function getTotalQuestions(state) {
  return state.levels.reduce((acc, l) => acc + Math.max(1, Number(l.count) || 1), 0);
}

export function getLevelInfoForQuestion(state, qIndex) {
  const map = getLevelMap(state);
  if (!map.length) return null;
  for (const entry of map) {
    if (qIndex >= entry.start && qIndex <= entry.end) {
      return {
        ...entry,
        posInLevel: qIndex - entry.start,
        isLastInLevel: qIndex === entry.end,
        isFinalQuestion: qIndex === map[map.length - 1].end,
      };
    }
  }
  const last = map[map.length - 1];
  return {
    ...last,
    posInLevel: last.count - 1,
    isLastInLevel: true,
    isFinalQuestion: true,
  };
}

export function getCurrentQuestion(state) {
  if (state.isUsingSpare && state.activeSpareQuestion) {
    return state.activeSpareQuestion;
  }
  const q = state.questions[state.currentQuestionIndex];
  if (q) return q;
  return {
    id: 'fallback',
    text: `Pregunta ${state.currentQuestionIndex + 1}: (Agrega tu texto en el Editor)`,
    truth: 'manual',
  };
}

export function formatPrize(level) {
  if (!level) return 'S/. 0';
  const money = (level.moneyPrize || '').trim();
  const extra = (level.extraPrize || '').trim();
  if (money && extra) return `${money} · ${extra}`;
  return money || extra || 'Sin premio';
}

export function getSecuredPrize(state) {
  if (state.highestCompletedLevelIndex < 0) {
    return { money: 'S/. 0', extra: '', combined: 'S/. 0' };
  }
  const lvl = state.levels[state.highestCompletedLevelIndex];
  if (!lvl) return { money: 'S/. 0', extra: '', combined: 'S/. 0' };
  return {
    money: (lvl.moneyPrize || 'S/. 0').trim(),
    extra: (lvl.extraPrize || '').trim(),
    combined: formatPrize(lvl),
  };
}

export class Store {
  constructor() {
    this.state = this.load();
    this.listeners = new Set();
    this.channel = null;
    this.instanceId = uid('tab');
    this.isHostMode = new URLSearchParams(window.location.search).get('mode') === 'host';

    if ('BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.addEventListener('message', (e) => {
        const msg = e.data;
        if (!msg || msg.sender === this.instanceId) return;
        if (msg.type === 'STATE_SYNC' && msg.state) {
          this.state = this.normalize(msg.state);
          this.emit('sync', msg.audioCue || null);
        }
        if (msg.type === 'AUDIO_CUE' && msg.cue) {
          this.emit('audio', msg.cue);
        }
      });
    }

    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed && parsed.updatedAt > this.state.updatedAt) {
            this.state = this.normalize(parsed);
            this.emit('sync', null);
          }
        } catch {
          // ignore malformed storage
        }
      }
    });
  }

  normalize(raw) {
    const fallback = createInitialState('clasico2025');
    if (!raw || typeof raw !== 'object') return fallback;
    const merged = {
      ...fallback,
      ...raw,
      audio: { ...DEFAULT_AUDIO_CONFIG, ...(raw.audio || {}) },
      levels: Array.isArray(raw.levels) && raw.levels.length ? raw.levels : fallback.levels,
      questions: Array.isArray(raw.questions) ? raw.questions : fallback.questions,
      spareQuestions: Array.isArray(raw.spareQuestions) ? raw.spareQuestions : fallback.spareQuestions,
      answersHistory: Array.isArray(raw.answersHistory) ? raw.answersHistory : [],
    };
    // Auto-migrate v1/v2 saved states so existing browsers get auto-VERDAD + presenter TTS right away
    if ((raw.version || 1) < 2) {
      merged.questions = merged.questions.map((q) => ({
        ...q,
        truth: q.truth === 'manual' ? 'VERDAD' : q.truth,
      }));
      merged.spareQuestions = merged.spareQuestions.map((q) => ({
        ...q,
        truth: q.truth === 'manual' ? 'VERDAD' : q.truth,
      }));
      if (Number(merged.audio.suspenseBeforeVerdictSec) === 3) {
        merged.audio.suspenseBeforeVerdictSec = 6.5;
      }
    }
    if ((raw.version || 1) < 3) {
      merged.audio.readQuestionsTTS = true;
      merged.audio.announceContestantTTS = true;
      merged.questions = merged.questions.map((q) => ({
        ...q,
        truth: (q.truth === 'SI' || q.truth === 'NO') ? 'VERDAD' : (q.truth || 'VERDAD'),
      }));
      merged.spareQuestions = merged.spareQuestions.map((q) => ({
        ...q,
        truth: (q.truth === 'SI' || q.truth === 'NO') ? 'VERDAD' : (q.truth || 'VERDAD'),
      }));
    }
    if ((raw.version || 1) < 4) {
      if (!merged.audio.fishVoiceId) {
        merged.audio.fishVoiceId = 'def180b161a3498db94025d5124fcb2a';
      }
      if (!merged.audio.fishModel) {
        merged.audio.fishModel = 's2-pro';
      }
      merged.version = 4;
    }
    if (!VALID_SCREENS.includes(merged.screen)) merged.screen = 'INTRO';
    return merged;
  }

  load() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return this.normalize(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
    return createInitialState('clasico2025');
  }

  save(broadcast = true, audioCue = null) {
    this.state.updatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // quota exceeded fallback
    }
    if (broadcast && this.channel) {
      this.channel.postMessage({
        type: 'STATE_SYNC',
        sender: this.instanceId,
        state: this.state,
        audioCue,
      });
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(kind = 'update', payload = null) {
    this.listeners.forEach((fn) => fn(this.state, kind, payload));
  }

  update(mutator, { broadcast = true, audioCue = null } = {}) {
    mutator(this.state);
    this.save(broadcast, audioCue);
    this.emit('update', audioCue);
  }

  triggerAudioCue(cue) {
    if (this.channel) {
      this.channel.postMessage({
        type: 'AUDIO_CUE',
        sender: this.instanceId,
        cue,
      });
    }
    this.emit('audio', cue);
  }

  resetMatch(keepSetup = true) {
    this.update((s) => {
      if (!keepSetup) {
        const fresh = createInitialState(s.presetId);
        Object.assign(s, fresh);
        return;
      }
      s.screen = 'INTRO';
      s.currentQuestionIndex = 0;
      s.redButtonsUsed = 0;
      s.isUsingSpare = false;
      s.activeSpareQuestion = null;
      s.activeAnswer = null;
      s.answersHistory = [];
      s.highestCompletedLevelIndex = -1;
      s.lastCompletedLevelIndex = -1;
      s.statusMessage = '';
      s.finalReason = '';
      s.finalPrizeMoney = 'S/. 0';
      s.finalPrizeExtra = '';
      s.finalPenalty = '';
    });
  }

  applyPreset(presetId) {
    const p = clonePreset(presetId);
    this.update((s) => {
      s.presetId = p.id;
      s.levels = p.levels;
      s.questions = p.questions;
      s.spareQuestions = p.spareQuestions;
      s.redButtonsMax = p.redButtonsMax;
      s.currentQuestionIndex = 0;
      s.redButtonsUsed = 0;
      s.isUsingSpare = false;
      s.activeSpareQuestion = null;
      s.activeAnswer = null;
      s.answersHistory = [];
      s.highestCompletedLevelIndex = -1;
      s.lastCompletedLevelIndex = -1;
      s.screen = 'INTRO';
    });
  }

  // Export/Import full editable configuration
  exportConfig() {
    const s = this.state;
    return JSON.stringify(
      {
        app: 'el-valor-de-la-verdad',
        version: 1,
        exportedAt: new Date().toISOString(),
        presetId: s.presetId,
        contestant: s.contestant,
        companions: s.companions,
        redButtonsMax: s.redButtonsMax,
        levels: s.levels,
        questions: s.questions,
        spareQuestions: s.spareQuestions,
        audio: s.audio,
      },
      null,
      2
    );
  }

  importConfig(jsonStr) {
    const data = JSON.parse(jsonStr);
    if (!data || !Array.isArray(data.levels) || !Array.isArray(data.questions)) {
      throw new Error('El archivo JSON no tiene el formato válido (faltan niveles o preguntas).');
    }
    this.update((s) => {
      if (data.presetId) s.presetId = data.presetId;
      if (typeof data.contestant === 'string') s.contestant = data.contestant;
      if (typeof data.companions === 'string') s.companions = data.companions;
      if (typeof data.redButtonsMax === 'number') s.redButtonsMax = Math.max(0, Math.min(5, data.redButtonsMax));
      s.levels = data.levels.map((l, i) => ({
        id: l.id ?? i + 1,
        name: String(l.name || `Nivel ${i + 1}`),
        count: Math.max(1, Number(l.count) || 1),
        moneyPrize: String(l.moneyPrize || ''),
        extraPrize: String(l.extraPrize || ''),
        penalty: String(l.penalty || ''),
        bedTier: Math.max(1, Math.min(3, Number(l.bedTier) || (i < 2 ? 1 : i < 4 ? 2 : 3))),
      }));
      s.questions = data.questions.map((q) => ({
        id: q.id || uid('q'),
        text: String(q.text || '').trim(),
        truth: ['VERDAD', 'FALSA', 'manual'].includes(q.truth) ? q.truth : 'VERDAD',
      })).filter((q) => q.text.length > 0);
      s.spareQuestions = Array.isArray(data.spareQuestions)
        ? data.spareQuestions.map((q) => ({
            id: q.id || uid('sp'),
            text: String(q.text || '').trim(),
            truth: ['VERDAD', 'FALSA', 'manual'].includes(q.truth) ? q.truth : 'VERDAD',
          })).filter((q) => q.text.length > 0)
        : [];
      if (data.audio && typeof data.audio === 'object') {
        s.audio = { ...DEFAULT_AUDIO_CONFIG, ...data.audio };
      }
      s.currentQuestionIndex = 0;
      s.redButtonsUsed = 0;
      s.isUsingSpare = false;
      s.activeSpareQuestion = null;
      s.activeAnswer = null;
      s.answersHistory = [];
      s.highestCompletedLevelIndex = -1;
      s.lastCompletedLevelIndex = -1;
      s.screen = 'INTRO';
    });
  }

  // Player profiles in localStorage
  getProfiles() {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  saveProfile(profileName) {
    const name = (profileName || this.state.contestant || 'Participante').trim();
    const profiles = this.getProfiles().filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    profiles.unshift({
      id: uid('prof'),
      name,
      savedAt: Date.now(),
      config: JSON.parse(this.exportConfig()),
    });
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles.slice(0, 20)));
    return profiles;
  }

  deleteProfile(id) {
    const profiles = this.getProfiles().filter((p) => p.id !== id);
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    return profiles;
  }

  loadProfile(id) {
    const prof = this.getProfiles().find((p) => p.id === id);
    if (!prof) return false;
    this.importConfig(JSON.stringify(prof.config));
    return true;
  }
}

export { uid, VALID_SCREENS };
