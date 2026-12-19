/**
 * Motor de Audio Broadcast INFALIBLE — El Valor de la Verdad
 * - 100% audios ORIGINALES remasterizados del programa
 * - Prefetch de bytes a RAM desde el primer instante (sin requerir clic)
 * - await ensureDecoded(key) + resume() sincrónico en cada gesto → CERO silencio en el primer clic
 * - Tokens de concurrencia (cueToken / bedToken) → CERO race conditions o audios encimados
 */

const AUDIO_MANIFEST = {
  intro: { url: './assets/audio/evdlv-intro.mp3', bus: 'music', loop: false },
  bed1: { url: './assets/audio/evdlv-bed-1.mp3', bus: 'music', loop: true },
  bed2: { url: './assets/audio/evdlv-bed-2.mp3', bus: 'music', loop: true },
  bed3: { url: './assets/audio/evdlv-bed-3.mp3', bus: 'music', loop: true },
  bed4: { url: './assets/audio/evdlv-bed-4.mp3', bus: 'music', loop: true },
  bed5: { url: './assets/audio/evdlv-bed-5.mp3', bus: 'music', loop: true },
  bed6: { url: './assets/audio/evdlv-bed-6.mp3', bus: 'music', loop: true },
  questionHit: { url: './assets/audio/evdlv-question-hit.mp3', bus: 'sfx', loop: false },
  answerLock: { url: './assets/audio/evdlv-answer-lock.mp3', bus: 'sfx', loop: false },
  laRespuestaEs: { url: './assets/audio/evdlv-la-respuesta-es.mp3', bus: 'voice', loop: false },
  suspenseLoop: { url: './assets/audio/evdlv-suspense-loop.mp3', bus: 'music', loop: true },
  verdad: { url: './assets/audio/evdlv-verdad.mp3', bus: 'voice', loop: false },
  verdadFinal: { url: './assets/audio/evdlv-verdad-final.mp3', bus: 'voice', loop: false },
  falsa: { url: './assets/audio/evdlv-falsa.mp3', bus: 'voice', loop: false },
  botonRojo: { url: './assets/audio/evdlv-boton-rojo.mp3', bus: 'sfx', loop: false },
  nivelSuperado: { url: './assets/audio/evdlv-nivel-superado.mp3', bus: 'sfx', loop: false },
  applause: { url: './assets/audio/evdlv-applause.mp3', bus: 'sfx', loop: false },
};

export const VOICE_LABELS = {
  intro: 'Intro Original ("Buenas noches...")',
  laRespuestaEs: 'Polígrafo ("La respuesta es...")',
  verdad: 'Veredicto Original ("Verdad.")',
  verdadFinal: 'Veredicto Pregunta Final ("Verdad.")',
  falsa: 'Veredicto Original ("Falsa.")',
  botonRojo: 'Botón Rojo Original',
  nivelSuperado: 'Nivel Superado + Aplausos',
  applause: 'Aplausos del Estudio',
};

export const DEFAULT_FISH_VOICE_ID = 'def180b161a3498db94025d5124fcb2a'; // Nestor G (Locutor TV)
const TTS_DB_NAME = 'evdlv_tts_cache_v1';
const TTS_STORE_NAME = 'clips';

function openTtsDb() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    try {
      const req = indexedDB.open(TTS_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TTS_STORE_NAME)) {
          db.createObjectStore(TTS_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key) {
  const db = await openTtsDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TTS_STORE_NAME, 'readonly');
      const req = tx.objectStore(TTS_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key, arrayBuf) {
  const db = await openTtsDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TTS_STORE_NAME, 'readwrite');
      tx.objectStore(TTS_STORE_NAME).put(arrayBuf, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbClear() {
  const db = await openTtsDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TTS_STORE_NAME, 'readwrite');
      tx.objectStore(TTS_STORE_NAME).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.buses = {};
    this.rawBytesPromises = new Map(); // key -> Promise<ArrayBuffer>
    this.buffers = new Map();          // key -> AudioBuffer
    this.decodePromises = new Map();   // key -> Promise<AudioBuffer|null>
    this.loadedStatus = new Map();     // key -> 'pending' | 'ok' | 'custom' | 'missing'
    this.customUrls = new Map();
    this.currentBedKey = null;
    this.currentBedSource = null;
    this.currentBedGain = null;
    this.activeOneShots = new Set();
    this.cueToken = 0;
    this.bedToken = 0;
    this.suspenseFollowTimer = null;
    this.ttsAudioEl = null;
    this.ttsBufferSource = null;
    this.ttsMemCache = new Map(); // cacheKey -> AudioBuffer
    this.ttsTimer = null;
    this.isDucking = false;
    this.onError = null;
    this.readyListeners = new Set();
    this.config = {
      musicVolume: 0.72,
      sfxVolume: 0.95,
      voiceVolume: 1.0,
      muted: false,
      readQuestionsTTS: true,
      announceContestantTTS: true,
      presenterVoiceName: '',
      presenterPitch: 0.82,
      presenterRate: 0.90,
      fishApiKey: '',
      fishVoiceId: DEFAULT_FISH_VOICE_ID,
      fishModel: 's2-pro',
    };
    // Prefetch all original MP3 bytes immediately (doesn't require user gesture!)
    this.prefetchAllBytes();
  }

  onStatusChange(fn) {
    this.readyListeners.add(fn);
    return () => this.readyListeners.delete(fn);
  }

  notifyStatus() {
    const snap = this.getReadyProgress();
    this.readyListeners.forEach((fn) => fn(snap));
  }

  getReadyProgress() {
    const total = Object.keys(AUDIO_MANIFEST).length;
    let ready = 0;
    for (const key of Object.keys(AUDIO_MANIFEST)) {
      const st = this.loadedStatus.get(key);
      if (st === 'ok' || st === 'custom') ready += 1;
    }
    return { ready, total, done: ready === total };
  }

  prefetchAllBytes() {
    for (const [key, meta] of Object.entries(AUDIO_MANIFEST)) {
      if (!this.rawBytesPromises.has(key)) {
        const p = fetch(meta.url)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          })
          .catch(() => null);
        this.rawBytesPromises.set(key, p);
      }
    }
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
      for (const bus of ['music', 'sfx', 'voice']) {
        const g = this.ctx.createGain();
        g.connect(this.masterGain);
        this.buses[bus] = g;
      }
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  applyVolumes() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const musicTarget = this.isDucking ? this.config.musicVolume * 0.22 : this.config.musicVolume;
    this.masterGain.gain.setTargetAtTime(this.config.muted ? 0 : 1, now, 0.03);
    this.buses.music?.gain.setTargetAtTime(musicTarget, now, 0.08);
    this.buses.sfx?.gain.setTargetAtTime(this.config.sfxVolume, now, 0.03);
    this.buses.voice?.gain.setTargetAtTime(this.config.voiceVolume, now, 0.03);
  }

  duckMusic(level = 0.22) {
    this.isDucking = true;
    if (!this.ctx || !this.buses.music) return;
    this.buses.music.gain.setTargetAtTime(this.config.musicVolume * level, this.ctx.currentTime, 0.08);
  }

  restoreMusic() {
    this.isDucking = false;
    if (!this.ctx || !this.buses.music) return;
    this.buses.music.gain.setTargetAtTime(this.config.musicVolume, this.ctx.currentTime, 0.28);
  }

  updateConfig(nextConfig) {
    this.config = { ...this.config, ...nextConfig };
    this.applyVolumes();
  }

  async ensureDecoded(key) {
    if (this.buffers.has(key)) return this.buffers.get(key);
    if (this.decodePromises.has(key)) return this.decodePromises.get(key);

    this.ensureContext();
    const meta = AUDIO_MANIFEST[key];
    if (!meta) return null;

    const p = (async () => {
      try {
        let raw = this.rawBytesPromises.has(key)
          ? await this.rawBytesPromises.get(key)
          : null;
        if (!raw) {
          const res = await fetch(meta.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          raw = await res.arrayBuffer();
        }
        // Always slice so ArrayBuffer is never detached across concurrent decodes
        const decoded = await this.ctx.decodeAudioData(raw.slice(0));
        this.buffers.set(key, decoded);
        if (this.loadedStatus.get(key) !== 'custom') {
          this.loadedStatus.set(key, 'ok');
        }
        this.notifyStatus();
        return decoded;
      } catch (err) {
        console.warn(`[Audio] Failed to decode ${key}:`, err);
        this.loadedStatus.set(key, 'missing');
        this.notifyStatus();
        return null;
      } finally {
        this.decodePromises.delete(key);
      }
    })();

    this.decodePromises.set(key, p);
    return p;
  }

  async preloadAll() {
    this.ensureContext();
    this.prefetchAllBytes();
    const keys = Object.keys(AUDIO_MANIFEST);
    await Promise.all(keys.map((k) => this.ensureDecoded(k)));
    this.notifyStatus();
    return this.getReadyProgress();
  }

  async setCustomAudioFile(key, file) {
    this.ensureContext();
    const arr = await file.arrayBuffer();
    const decoded = await this.ctx.decodeAudioData(arr);
    this.buffers.set(key, decoded);
    this.loadedStatus.set(key, 'custom');
    this.customUrls.set(key, file.name);
    this.notifyStatus();
    return true;
  }

  getStatusSnapshot() {
    const out = {};
    for (const key of Object.keys(AUDIO_MANIFEST)) {
      out[key] = {
        status: this.loadedStatus.get(key) || 'pending',
        customName: this.customUrls.get(key) || null,
      };
    }
    return out;
  }

  stopAllOneShots() {
    clearTimeout(this.suspenseFollowTimer);
    for (const src of this.activeOneShots) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeOneShots.clear();
  }

  async playOneShot(key, { gain = 1.0, offset = 0, delay = 0, expectedToken = null } = {}) {
    this.ensureContext();
    const meta = AUDIO_MANIFEST[key];
    if (!meta) return false;
    const buf = await this.ensureDecoded(key);
    if (!buf) return false;
    if (expectedToken !== null && expectedToken !== this.cueToken) return false;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.buses[meta.bus] || this.masterGain);
    this.activeOneShots.add(src);
    src.onended = () => this.activeOneShots.delete(src);
    src.start(this.ctx.currentTime + delay, offset);
    return buf;
  }

  async startBed(key, fadeInSec = 0.55) {
    this.ensureContext();
    if (this.currentBedKey === key && this.currentBedSource) return true;
    const myToken = ++this.bedToken;
    this.stopBed(0.28, false);

    const buf = await this.ensureDecoded(key);
    if (!buf || myToken !== this.bedToken) return false;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    const now = this.ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(1.0, now + fadeInSec);
    src.connect(g);
    g.connect(this.buses.music);
    src.start(now);

    this.currentBedKey = key;
    this.currentBedSource = src;
    this.currentBedGain = g;
    return true;
  }

  stopBed(fadeOutSec = 0.28, bumpToken = true) {
    if (bumpToken) this.bedToken += 1;
    if (!this.currentBedSource || !this.currentBedGain || !this.ctx) {
      this.currentBedKey = null;
      return;
    }
    const src = this.currentBedSource;
    const g = this.currentBedGain;
    const now = this.ctx.currentTime;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
      g.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
      src.stop(now + fadeOutSec + 0.04);
    } catch {
      // already stopped
    }
    this.currentBedSource = null;
    this.currentBedGain = null;
    this.currentBedKey = null;
  }

  async playCue(cueName, opts = {}) {
    this.ensureContext();
    const token = ++this.cueToken;
    clearTimeout(this.suspenseFollowTimer);

    switch (cueName) {
      case 'INTRO': {
        this.stopTTS();
        this.stopBed(0.15);
        this.stopAllOneShots();
        await this.playOneShot('intro', { gain: 1.0, expectedToken: token });
        if (this.config.announceContestantTTS && opts.contestant && token === this.cueToken) {
          const name = String(opts.contestant).trim();
          if (name) {
            this.ttsTimer = setTimeout(() => {
              if (token === this.cueToken) {
                this.speakPresenter(`Esta noche, en el sillón rojo... ${name}.`);
              }
            }, 6300);
          }
        }
        break;
      }
      case 'ANNOUNCE_PLAYER': {
        const name = String(opts.contestant || '').trim();
        if (name) {
          this.speakPresenter(`Esta noche, en el sillón rojo... ${name}.`);
        }
        break;
      }
      case 'QUESTION': {
        this.stopTTS();
        this.stopAllOneShots();
        const levelNum = Math.max(1, Math.min(6, Number(opts.bedTier) || 1));
        const bedKey = `bed${levelNum}`;
        this.playOneShot('questionHit', { gain: 0.9, expectedToken: token });
        await this.startBed(bedKey, 0.75);
        if (this.config.readQuestionsTTS && opts.questionText && token === this.cueToken) {
          const line = this.buildQuestionSpeech(opts);
          this.ttsTimer = setTimeout(() => {
            if (token === this.cueToken) this.speakPresenter(line);
          }, 950);
        }
        break;
      }
      case 'READ_QUESTION': {
        if (opts.questionText) {
          this.speakPresenter(this.buildQuestionSpeech(opts));
        }
        break;
      }
      case 'ANSWER_LOCK': {
        this.stopTTS();
        await this.playOneShot('answerLock', { gain: 0.9, expectedToken: token });
        break;
      }
      case 'SUSPENSE': {
        this.stopTTS();
        this.stopBed(0.18);
        this.stopAllOneShots();
        // Authentic show flow: original "La respuesta es..." -> seamless original suspense loop
        const buf = await this.playOneShot('laRespuestaEs', { gain: 1.08, expectedToken: token });
        if (token !== this.cueToken) return;
        const startLoopAfterMs = buf ? Math.max(600, (buf.duration - 0.5) * 1000) : 1400;
        this.suspenseFollowTimer = setTimeout(() => {
          if (token === this.cueToken) {
            this.startBed('suspenseLoop', 0.35);
          }
        }, startLoopAfterMs);
        break;
      }
      case 'VERDAD': {
        this.stopTTS();
        this.stopBed(0.12);
        this.stopAllOneShots();
        const key = opts.isFinal ? 'verdadFinal' : 'verdad';
        await this.playOneShot(key, { gain: 1.08, expectedToken: token });
        break;
      }
      case 'FALSA': {
        this.stopTTS();
        this.stopBed(0.12);
        this.stopAllOneShots();
        await this.playOneShot('falsa', { gain: 1.08, expectedToken: token });
        break;
      }
      case 'BOTON_ROJO': {
        this.stopTTS();
        this.stopBed(0.1);
        this.stopAllOneShots();
        await this.playOneShot('botonRojo', { gain: 1.05, expectedToken: token });
        break;
      }
      case 'LEVEL_COMPLETE': {
        this.stopTTS();
        this.stopBed(0.2);
        this.stopAllOneShots();
        await this.playOneShot('nivelSuperado', { gain: 1.0, expectedToken: token });
        break;
      }
      case 'APPLAUSE': {
        await this.playOneShot('applause', { gain: 0.95, expectedToken: token });
        break;
      }
      case 'STOP_ALL': {
        this.stopTTS();
        this.stopBed(0.25);
        this.stopAllOneShots();
        break;
      }
      default: {
        if (AUDIO_MANIFEST[cueName]) {
          await this.playOneShot(cueName, { gain: 1.0, expectedToken: token });
        }
      }
    }
  }

  buildQuestionSpeech(opts) {
    const qText = String(opts.questionText || '').trim();
    const who = String(opts.contestant || '').trim();
    const whoPart = who ? `${who}... ` : '';
    if (opts.isSpare) {
      return `Pregunta de repuesto. ${whoPart}${qText}`;
    }
    if (opts.isFinal) {
      const prize = opts.prizeText ? `, por ${opts.prizeText}` : '';
      return `Pregunta final${prize}. ${whoPart}${qText}`;
    }
    if (opts.questionNum) {
      return `Pregunta número ${opts.questionNum}. ${whoPart}${qText}`;
    }
    return `${whoPart}${qText}`;
  }

  getSpanishVoices() {
    if (!('speechSynthesis' in window)) return [];
    const all = window.speechSynthesis.getVoices() || [];
    return all.filter((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
  }

  pickPresenterVoice() {
    const voices = this.getSpanishVoices();
    if (!voices.length) return null;
    if (this.config.presenterVoiceName) {
      const exact = voices.find((v) => v.name === this.config.presenterVoiceName);
      if (exact) return exact;
    }
    const maleHint = /(raul|jorge|alonso|emilio|pablo|diego|carlos|antonio|juan|dario|gerardo|andres|tomas|mateo|fernando|rodrigo|miguel|alvaro|enrique|male|hombre)/i;
    const latamHint = /es[-_](PE|MX|419|US|AR|CO|CL|VE|EC)/i;
    return (
      voices.find((v) => latamHint.test(v.lang) && maleHint.test(v.name)) ||
      voices.find((v) => maleHint.test(v.name)) ||
      voices.find((v) => latamHint.test(v.lang)) ||
      voices[0]
    );
  }

  hasFishConfigured() {
    return !!(this.config.fishApiKey && this.config.fishApiKey.trim() && (this.config.fishVoiceId || DEFAULT_FISH_VOICE_ID).trim());
  }

  hasMaleBrowserVoice() {
    const maleHint = /(raul|jorge|alonso|emilio|pablo|diego|carlos|antonio|juan|dario|gerardo|andres|tomas|mateo|fernando|rodrigo|miguel|alvaro|enrique|male|hombre)/i;
    return this.getSpanishVoices().some((v) => maleHint.test(v.name));
  }

  async fetchFishAudioMP3(text) {
    const apiKey = (this.config.fishApiKey || '').trim();
    const voiceId = (this.config.fishVoiceId || DEFAULT_FISH_VOICE_ID).trim();
    const clean = String(text || '').trim();
    const cacheKey = `${voiceId}::${clean}`;

    // 1. Check RAM cache
    if (this.ttsMemCache.has(cacheKey)) {
      return { buffer: this.ttsMemCache.get(cacheKey), cached: true };
    }

    // 2. Check persistent IndexedDB cache
    this.ensureContext();
    const savedBytes = await idbGet(cacheKey);
    if (savedBytes) {
      const buf = await this.ctx.decodeAudioData(savedBytes.slice(0));
      this.ttsMemCache.set(cacheKey, buf);
      return { buffer: buf, cached: true };
    }

    // 3. Call Fish Audio REST API directly (CORS verified)
    const primaryModel = (this.config.fishModel || 's2-pro').trim();
    const modelsToTry = primaryModel === 's1' ? ['s1'] : [primaryModel, 's1'];
    let lastErr = null;

    for (const model of modelsToTry) {
      const ctrl = new AbortController();
      const tId = setTimeout(() => ctrl.abort(), 12000);
      try {
        const res = await fetch('https://api.fish.audio/v1/tts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            model,
          },
          body: JSON.stringify({
            text: clean,
            reference_id: voiceId,
            format: 'mp3',
          }),
          signal: ctrl.signal,
        });
        clearTimeout(tId);
        if (res.status === 400 || res.status === 422) {
          lastErr = new Error(`Modelo ${model} rechazado (HTTP ${res.status})`);
          continue;
        }
        if (res.status === 401 || res.status === 403) {
          throw new Error('API Key de Fish Audio inválida o sin permisos.');
        }
        if (res.status === 402) {
          throw new Error('Tu cuenta de Fish Audio no tiene créditos suficientes.');
        }
        if (!res.ok) {
          throw new Error(`Fish Audio respondió HTTP ${res.status}.`);
        }
        const rawBytes = await res.arrayBuffer();
        await idbPut(cacheKey, rawBytes.slice(0));
        const decoded = await this.ctx.decodeAudioData(rawBytes.slice(0));
        this.ttsMemCache.set(cacheKey, decoded);
        return { buffer: decoded, cached: false };
      } catch (err) {
        clearTimeout(tId);
        lastErr = err;
        if (err.message && /inválida|créditos/i.test(err.message)) throw err;
      }
    }
    throw lastErr || new Error('No se pudo conectar con Fish Audio.');
  }

  async pregenerateLines(lines, onProgress = null) {
    if (!this.hasFishConfigured()) {
      throw new Error('Primero pega tu API Key de Fish Audio.');
    }
    this.ensureContext();
    const unique = [...new Set(lines.map((l) => String(l || '').trim()).filter(Boolean))];
    let done = 0;
    let newlyGenerated = 0;
    for (const line of unique) {
      const res = await this.fetchFishAudioMP3(line);
      done += 1;
      if (!res.cached) newlyGenerated += 1;
      onProgress?.({ done, total: unique.length, newlyGenerated, line });
    }
    return { total: unique.length, newlyGenerated };
  }

  async clearTtsCache() {
    this.ttsMemCache.clear();
    return idbClear();
  }

  async speakPresenter(text, { onEnd = null } = {}) {
    const clean = String(text || '').trim();
    if (!clean || this.config.muted) return;
    this.stopTTS();
    this.duckMusic(0.22);

    if (this.hasFishConfigured()) {
      try {
        const { buffer } = await this.fetchFishAudioMP3(clean);
        this.ensureContext();
        if (this.ctx.state === 'suspended') {
          await this.ctx.resume().catch(() => {});
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(this.buses.voice || this.masterGain);
        this.ttsBufferSource = src;
        src.onended = () => {
          if (this.ttsBufferSource === src) this.ttsBufferSource = null;
          this.restoreMusic();
          onEnd?.();
        };
        src.start(this.ctx.currentTime);
        return;
      } catch (err) {
        console.warn('[Presenter TTS] Fish Audio error:', err);
        this.onError?.(`Fish Audio: ${err.message || 'error de conexión'} (usando voz local)`);
      }
    }

    this.speakTTS(clean, { onEnd });
  }

  speakTTS(text, { onEnd = null } = {}) {
    if (!('speechSynthesis' in window) || this.config.muted) {
      this.restoreMusic();
      onEnd?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.pickPresenterVoice();
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else {
        u.lang = 'es-PE';
      }
      u.rate = Math.max(0.65, Math.min(1.25, Number(this.config.presenterRate) || 0.9));
      u.pitch = Math.max(0.5, Math.min(1.3, Number(this.config.presenterPitch) || 0.82));
      u.volume = Math.max(0, Math.min(1, this.config.voiceVolume));
      const finish = () => {
        this.restoreMusic();
        onEnd?.();
      };
      u.onend = finish;
      u.onerror = finish;
      window.speechSynthesis.speak(u);
    } catch {
      this.restoreMusic();
      onEnd?.();
    }
  }

  stopTTS() {
    clearTimeout(this.ttsTimer);
    if (this.ttsBufferSource) {
      try {
        this.ttsBufferSource.stop();
      } catch {
        // ignore
      }
      this.ttsBufferSource = null;
    }
    if (this.ttsAudioEl) {
      try {
        this.ttsAudioEl.pause();
        this.ttsAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.ttsAudioEl = null;
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.restoreMusic();
  }
}

export { AUDIO_MANIFEST };
