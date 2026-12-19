/**
 * Motor de Audio Studio — El Valor de la Verdad
 * Precarga todos los SFX/camas musicales y voces Fish Audio desde ./assets/audio/,
 * con ducking automático, volúmenes independientes (Música/Voces/SFX),
 * soporte para audios personalizados locales y fallback Web Audio API si algún archivo falta.
 */

const AUDIO_MANIFEST = {
  // Beds (loops)
  bed1: { url: './assets/audio/bed-level-1.mp3', bus: 'music', loop: true },
  bed2: { url: './assets/audio/bed-level-2.mp3', bus: 'music', loop: true },
  bed3: { url: './assets/audio/bed-level-3.mp3', bus: 'music', loop: true },
  suspense: { url: './assets/audio/sfx-suspense-heartbeat.mp3', bus: 'music', loop: true },
  // SFX
  intro: { url: './assets/audio/sfx-intro.mp3', bus: 'sfx', loop: false },
  questionReveal: { url: './assets/audio/sfx-question-reveal.mp3', bus: 'sfx', loop: false },
  answerLock: { url: './assets/audio/sfx-answer-lock.mp3', bus: 'sfx', loop: false },
  verdadHit: { url: './assets/audio/sfx-verdad-hit.mp3', bus: 'sfx', loop: false },
  falsaHit: { url: './assets/audio/sfx-falso-hit.mp3', bus: 'sfx', loop: false },
  botonRojoHit: { url: './assets/audio/sfx-boton-rojo.mp3', bus: 'sfx', loop: false },
  levelWin: { url: './assets/audio/sfx-level-win.mp3', bus: 'sfx', loop: false },
  applause: { url: './assets/audio/sfx-applause.mp3', bus: 'sfx', loop: false },
  // Voices (Fish Audio)
  voiceIntro: { url: './assets/audio/voice-intro.mp3', bus: 'voice', loop: false },
  voiceRespuestaEs: { url: './assets/audio/voice-respuesta-es.mp3', bus: 'voice', loop: false },
  voiceVerdad: { url: './assets/audio/voice-verdad.mp3', bus: 'voice', loop: false },
  voiceFalsa: { url: './assets/audio/voice-falsa.mp3', bus: 'voice', loop: false },
  voiceBotonRojo: { url: './assets/audio/voice-boton-rojo.mp3', bus: 'voice', loop: false },
  voicePreguntaFinal: { url: './assets/audio/voice-pregunta-final.mp3', bus: 'voice', loop: false },
  voiceNivelSuperado: { url: './assets/audio/voice-nivel-superado.mp3', bus: 'voice', loop: false },
};

export const VOICE_LABELS = {
  voiceIntro: 'Voz Intro ("Buenas noches...")',
  voiceRespuestaEs: 'Voz Polígrafo ("La respuesta es...")',
  voiceVerdad: 'Voz Veredicto ("Verdad.")',
  voiceFalsa: 'Voz Veredicto ("Falsa.")',
  voiceBotonRojo: 'Voz Botón Rojo',
  voicePreguntaFinal: 'Voz Pregunta Final',
  voiceNivelSuperado: 'Voz Nivel Superado',
};

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.buses = {};
    this.buffers = new Map();
    this.loadedStatus = new Map(); // key -> 'ok' | 'missing' | 'custom'
    this.customUrls = new Map();
    this.currentBedKey = null;
    this.currentBedSource = null;
    this.currentBedGain = null;
    this.duckTimer = null;
    this.config = {
      musicVolume: 0.55,
      sfxVolume: 0.85,
      voiceVolume: 0.95,
      muted: false,
      readQuestionsTTS: false,
    };
    this.preloadPromise = null;
    this.unlocked = false;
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
    this.unlocked = true;
  }

  applyVolumes() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.config.muted ? 0 : 1, now, 0.04);
    this.buses.music?.gain.setTargetAtTime(this.config.musicVolume, now, 0.04);
    this.buses.sfx?.gain.setTargetAtTime(this.config.sfxVolume, now, 0.04);
    this.buses.voice?.gain.setTargetAtTime(this.config.voiceVolume, now, 0.04);
  }

  updateConfig(nextConfig) {
    this.config = { ...this.config, ...nextConfig };
    this.applyVolumes();
  }

  async preloadAll() {
    if (this.preloadPromise) return this.preloadPromise;
    this.ensureContext();
    const entries = Object.entries(AUDIO_MANIFEST);
    this.preloadPromise = Promise.all(entries.map(([key, meta]) => this.loadBuffer(key, meta.url)));
    return this.preloadPromise;
  }

  async loadBuffer(key, url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = await res.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arr);
      this.buffers.set(key, decoded);
      if (this.loadedStatus.get(key) !== 'custom') {
        this.loadedStatus.set(key, 'ok');
      }
      return true;
    } catch {
      this.loadedStatus.set(key, 'missing');
      return false;
    }
  }

  async setCustomAudioFile(key, file) {
    this.ensureContext();
    const arr = await file.arrayBuffer();
    const decoded = await this.ctx.decodeAudioData(arr);
    this.buffers.set(key, decoded);
    this.loadedStatus.set(key, 'custom');
    this.customUrls.set(key, file.name);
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

  playOneShot(key, { gain = 1.0, offset = 0, delay = 0 } = {}) {
    this.ensureContext();
    const meta = AUDIO_MANIFEST[key];
    const buf = this.buffers.get(key);
    if (!meta || !buf) {
      this.playProceduralFallback(key);
      return false;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.buses[meta.bus] || this.masterGain);
    src.start(this.ctx.currentTime + delay, offset);
    return true;
  }

  startBed(key, fadeInSec = 0.65) {
    this.ensureContext();
    if (this.currentBedKey === key && this.currentBedSource) return;
    this.stopBed(0.35);

    const buf = this.buffers.get(key);
    if (!buf) {
      this.currentBedKey = key;
      return;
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
  }

  stopBed(fadeOutSec = 0.4) {
    if (!this.currentBedSource || !this.currentBedGain || !this.ctx) {
      this.currentBedKey = null;
      return;
    }
    const src = this.currentBedSource;
    const g = this.currentBedGain;
    const now = this.ctx.currentTime;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
      src.stop(now + fadeOutSec + 0.05);
    } catch {
      // already stopped
    }
    this.currentBedSource = null;
    this.currentBedGain = null;
    this.currentBedKey = null;
  }

  duckMusic(level = 0.18, restoreAfterSec = 3.5) {
    if (!this.ctx || !this.buses.music) return;
    clearTimeout(this.duckTimer);
    const now = this.ctx.currentTime;
    this.buses.music.gain.setTargetAtTime(this.config.musicVolume * level, now, 0.08);
    if (restoreAfterSec > 0) {
      this.duckTimer = setTimeout(() => {
        if (!this.ctx || !this.buses.music) return;
        this.buses.music.gain.setTargetAtTime(this.config.musicVolume, this.ctx.currentTime, 0.35);
      }, restoreAfterSec * 1000);
    }
  }

  // High-level show cues matching authentic EVDLV timing
  playCue(cueName, opts = {}) {
    this.ensureContext();
    switch (cueName) {
      case 'INTRO': {
        this.stopBed(0.2);
        this.playOneShot('intro', { gain: 0.9 });
        this.playOneShot('voiceIntro', { gain: 1.0, delay: 0.75 });
        break;
      }
      case 'QUESTION': {
        const tier = Math.max(1, Math.min(3, Number(opts.bedTier) || 1));
        this.playOneShot('questionReveal', { gain: 0.9 });
        this.startBed(`bed${tier}`, 0.8);
        if (opts.isFinal) {
          this.duckMusic(0.28, 2.2);
          this.playOneShot('voicePreguntaFinal', { gain: 1.0, delay: 0.45 });
        }
        if (this.config.readQuestionsTTS && opts.questionText) {
          setTimeout(() => this.speakTTS(opts.questionText), opts.isFinal ? 1900 : 750);
        }
        break;
      }
      case 'ANSWER_LOCK': {
        this.playOneShot('answerLock', { gain: 0.9 });
        break;
      }
      case 'SUSPENSE': {
        this.stopTTS();
        this.startBed('suspense', 0.45);
        this.duckMusic(0.55, 2.2);
        this.playOneShot('voiceRespuestaEs', { gain: 1.05, delay: 0.2 });
        break;
      }
      case 'VERDAD': {
        this.stopTTS();
        this.stopBed(0.18);
        // Calibrated to voice-verdad.mp3 (0.737s) so chime chord + applause hit right on the final syllable
        const hasVoice = this.buffers.has('voiceVerdad');
        if (hasVoice) {
          this.playOneShot('voiceVerdad', { gain: 1.08, delay: 0.0 });
          this.playOneShot('verdadHit', { gain: 0.95, delay: 0.60 });
        } else {
          this.playOneShot('verdadHit', { gain: 1.0, delay: 0.0 });
          this.speakTTS('Verdad.');
        }
        break;
      }
      case 'FALSA': {
        this.stopTTS();
        this.stopBed(0.15);
        // Calibrated to voice-falsa.mp3 (0.771s) so low horn drop hits right on the final syllable
        const hasVoice = this.buffers.has('voiceFalsa');
        if (hasVoice) {
          this.playOneShot('voiceFalsa', { gain: 1.08, delay: 0.0 });
          this.playOneShot('falsaHit', { gain: 0.95, delay: 0.63 });
        } else {
          this.playOneShot('falsaHit', { gain: 1.0, delay: 0.0 });
          this.speakTTS('Falsa.');
        }
        break;
      }
      case 'BOTON_ROJO': {
        this.stopTTS();
        this.stopBed(0.15);
        this.playOneShot('botonRojoHit', { gain: 0.95 });
        this.playOneShot('voiceBotonRojo', { gain: 1.05, delay: 0.32 });
        break;
      }
      case 'LEVEL_COMPLETE': {
        this.stopBed(0.35);
        this.playOneShot('levelWin', { gain: 0.95 });
        this.playOneShot('voiceNivelSuperado', { gain: 1.0, delay: 0.35 });
        break;
      }
      case 'APPLAUSE': {
        this.playOneShot('applause', { gain: 0.9 });
        break;
      }
      case 'STOP_ALL': {
        this.stopTTS();
        this.stopBed(0.3);
        break;
      }
      default: {
        if (AUDIO_MANIFEST[cueName]) {
          this.playOneShot(cueName, { gain: 1.0 });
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

  playProceduralFallback(key) {
    if (!this.ctx || this.config.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.connect(g);
    g.connect(this.masterGain);
    if (key === 'verdadHit') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.18);
      g.gain.setValueAtTime(0.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.start(now);
      osc.stop(now + 0.7);
    } else if (key === 'falsaHit' || key === 'botonRojoHit') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.45);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.start(now);
      osc.stop(now + 0.6);
    }
  }
}

export { AUDIO_MANIFEST };
