/**
 * Motor de Audio Broadcast INFALIBLE — El Valor de la Verdad
 * - 100% audios ORIGINALES remasterizados del programa
 * - Prefetch de bytes a RAM desde el primer instante (sin requerir clic)
 * - await ensureDecoded(key) + resume() sincrónico en cada gesto → CERO silencio en el primer clic
 * - Tokens de concurrencia (cueToken / bedToken) → CERO race conditions o audios encimados
 */

const AUDIO_MANIFEST = {
  intro: { url: './assets/audio/evdlv-intro.mp3', bus: 'sfx', loop: false },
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
    this.readyListeners = new Set();
    this.config = {
      musicVolume: 0.72,
      sfxVolume: 0.95,
      voiceVolume: 1.0,
      muted: false,
      readQuestionsTTS: false,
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
    this.masterGain.gain.setTargetAtTime(this.config.muted ? 0 : 1, now, 0.03);
    this.buses.music?.gain.setTargetAtTime(this.config.musicVolume, now, 0.03);
    this.buses.sfx?.gain.setTargetAtTime(this.config.sfxVolume, now, 0.03);
    this.buses.voice?.gain.setTargetAtTime(this.config.voiceVolume, now, 0.03);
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
          this.suspenseFollowTimer = setTimeout(() => {
            if (token === this.cueToken) this.speakTTS(opts.questionText);
          }, 1200);
        }
        break;
      }
      case 'ANSWER_LOCK': {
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

  speakTTS(text) {
    if (!('speechSynthesis' in window) || this.config.muted) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'es-PE';
      u.rate = 0.92;
      u.pitch = 0.95;
      u.volume = Math.max(0, Math.min(1, this.config.voiceVolume));
      const voices = window.speechSynthesis.getVoices();
      const esVoice = voices.find((v) => /es[-_](PE|MX|419|US|AR|CO)/i.test(v.lang)) || voices.find((v) => v.lang.startsWith('es'));
      if (esVoice) u.voice = esVoice;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore speech errors
    }
  }

  stopTTS() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }
}

export { AUDIO_MANIFEST };
