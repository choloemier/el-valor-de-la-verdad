/**
 * Monitor de onda de polígrafo / ECG en tiempo real en Canvas.
 * Reproduce la firma visual de El Valor de la Verdad 2025:
 * onda eléctrica CIAN/AZUL en la mitad izquierda y ROJO CARMESÍ en la mitad derecha,
 * cambiando dinámicamente a verde en VERDAD o rojo alerta en FALSA/BOTÓN ROJO.
 */

const MODE_PRESETS = {
  idle: { speed: 1.0, amp: 0.42, spikeRate: 0.015, jitter: 0.03, colorMode: 'duotone' },
  question: { speed: 1.35, amp: 0.56, spikeRate: 0.025, jitter: 0.06, colorMode: 'duotone' },
  suspense: { speed: 2.35, amp: 0.88, spikeRate: 0.065, jitter: 0.16, colorMode: 'suspense' },
  true: { speed: 1.1, amp: 0.52, spikeRate: 0.022, jitter: 0.02, colorMode: 'green' },
  false: { speed: 2.2, amp: 0.92, spikeRate: 0.075, jitter: 0.22, colorMode: 'red' },
  red_button: { speed: 2.5, amp: 0.86, spikeRate: 0.08, jitter: 0.25, colorMode: 'red' },
  win: { speed: 1.2, amp: 0.65, spikeRate: 0.03, jitter: 0.03, colorMode: 'gold' },
};

export class PolygraphCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'idle';
    this.paused = false;
    this.rafId = null;
    this.phase = 0;
    this.samples = [];
    this.width = 0;
    this.height = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.onResize = this.resize.bind(this);
    window.addEventListener('resize', this.onResize);
    this.resize();
    this.seedSamples();
    if (!this.reducedMotion) {
      this.start();
    } else {
      this.drawFrame();
    }
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(300, Math.floor(rect.width || window.innerWidth));
    this.height = Math.max(120, Math.floor(rect.height || 260));
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.samples.length === 0) this.seedSamples();
  }

  seedSamples() {
    const count = 260;
    this.samples = new Array(count).fill(0).map((_, i) => this.computeHeartbeatSample(i * 0.065));
  }

  setMode(mode) {
    this.mode = MODE_PRESETS[mode] ? mode : 'idle';
    if (this.reducedMotion || this.paused) {
      this.drawFrame();
    }
  }

  setPaused(paused) {
    this.paused = !!paused;
    if (this.paused) {
      this.stop();
      this.drawFrame();
    } else if (!this.reducedMotion) {
      this.start();
    }
  }

  computeHeartbeatSample(x) {
    // Realistic ECG P-Q-R-S-T waveform cycle
    const cfg = MODE_PRESETS[this.mode] || MODE_PRESETS.idle;
    const cycle = x % 4.0;
    let y = 0;
    // P wave
    if (cycle > 0.3 && cycle < 0.7) {
      y += Math.sin(((cycle - 0.3) / 0.4) * Math.PI) * 0.14;
    }
    // Q dip
    else if (cycle >= 0.85 && cycle < 1.0) {
      y -= Math.sin(((cycle - 0.85) / 0.15) * Math.PI) * 0.24;
    }
    // R sharp spike
    else if (cycle >= 1.0 && cycle < 1.24) {
      y += Math.sin(((cycle - 1.0) / 0.24) * Math.PI) * 1.05;
    }
    // S dip
    else if (cycle >= 1.24 && cycle < 1.44) {
      y -= Math.sin(((cycle - 1.24) / 0.2) * Math.PI) * 0.46;
    }
    // T wave
    else if (cycle >= 1.85 && cycle < 2.45) {
      y += Math.sin(((cycle - 1.85) / 0.6) * Math.PI) * 0.22;
    }
    // Secondary stress ripple in suspense/false
    if (this.mode === 'suspense' || this.mode === 'false' || this.mode === 'red_button') {
      y += Math.sin(x * 11.7) * 0.14 + Math.cos(x * 23.1) * 0.08;
    }
    const noise = (Math.random() - 0.5) * cfg.jitter * 2;
    return (y + noise) * cfg.amp;
  }

  start() {
    if (this.rafId) return;
    const loop = () => {
      this.step();
      this.drawFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  step() {
    const cfg = MODE_PRESETS[this.mode] || MODE_PRESETS.idle;
    this.phase += 0.055 * cfg.speed;
    this.samples.push(this.computeHeartbeatSample(this.phase));
    if (this.samples.length > 260) {
      this.samples.shift();
    }
  }

  drawFrame() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const midY = h * 0.5;
    const ampScale = h * 0.36;
    const cfg = MODE_PRESETS[this.mode] || MODE_PRESETS.idle;

    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal baseline
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Build gradient matching mode
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    if (cfg.colorMode === 'duotone') {
      grad.addColorStop(0.0, 'rgba(0, 175, 255, 0.2)');
      grad.addColorStop(0.28, '#28d0ff');
      grad.addColorStop(0.49, '#88e8ff');
      grad.addColorStop(0.51, '#ff737d');
      grad.addColorStop(0.75, '#ff1e2d');
      grad.addColorStop(1.0, 'rgba(229, 9, 20, 0.2)');
    } else if (cfg.colorMode === 'suspense') {
      grad.addColorStop(0.0, 'rgba(0, 153, 255, 0.3)');
      grad.addColorStop(0.35, '#00b4ff');
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(0.65, '#ff2e3d');
      grad.addColorStop(1.0, 'rgba(255, 46, 61, 0.3)');
    } else if (cfg.colorMode === 'green') {
      grad.addColorStop(0.0, 'rgba(0, 230, 118, 0.15)');
      grad.addColorStop(0.5, '#3dff9e');
      grad.addColorStop(1.0, 'rgba(0, 230, 118, 0.15)');
    } else if (cfg.colorMode === 'gold') {
      grad.addColorStop(0.0, 'rgba(255, 209, 102, 0.18)');
      grad.addColorStop(0.5, '#ffe18c');
      grad.addColorStop(1.0, 'rgba(255, 209, 102, 0.18)');
    } else {
      grad.addColorStop(0.0, 'rgba(255, 30, 45, 0.18)');
      grad.addColorStop(0.5, '#ff4d5a');
      grad.addColorStop(1.0, 'rgba(255, 30, 45, 0.18)');
    }

    // Soft glow pass
    ctx.beginPath();
    const len = this.samples.length;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * w;
      const y = midY - this.samples[i] * ampScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = grad;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.28;
    ctx.stroke();

    // Crisp core line
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.95;
    ctx.stroke();

    // Leading bright dot on right edge (or center for static)
    const lastX = w * 0.985;
    const lastIdx = Math.max(0, Math.floor((len - 1) * 0.985));
    const lastY = midY - this.samples[lastIdx] * ampScale;
    ctx.globalAlpha = 1;
    ctx.fillStyle = cfg.colorMode === 'green' ? '#8cffc2' : (cfg.colorMode === 'gold' ? '#fff0bd' : '#ff9ca3');
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.onResize);
  }
}
