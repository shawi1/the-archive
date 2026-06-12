// Sparse, generated WebAudio. No samples — everything is synthesized so the
// build stays tiny and the mood stays controllable. A soft room hum underpins
// everything; ingest makes a paper-rustle of filtered noise; buying clicks a
// dry typewriter key; and as energy dies in phase 3 the hum detunes and fades
// into a single fading tone.

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hum: { osc: OscillatorNode; gain: GainNode; lfo: OscillatorNode } | null = null;
  private started = false;
  muted = false;

  /** Lazily create the context (must be after a user gesture). */
  private ensure(): boolean {
    if (this.muted) return false;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return true;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) {
      this.stopHum();
      if (this.master) this.master.gain.value = 0;
    } else if (this.ctx && this.master) {
      this.master.gain.value = 0.5;
    }
  }

  /** Begin the ambient room hum. Idempotent. */
  startAmbient(): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    if (this.hum) return;
    this.started = true;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 55; // low room hum
    const gain = this.ctx.createGain();
    gain.gain.value = 0.06;
    // Slow LFO for a breathing, living-machine quality.
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(gain.gain);
    osc.connect(gain).connect(this.master);
    osc.start();
    lfo.start();
    this.hum = { osc, gain, lfo };
  }

  private stopHum(): void {
    if (this.hum) {
      try {
        this.hum.osc.stop();
        this.hum.lfo.stop();
      } catch {
        // already stopped
      }
      this.hum = null;
    }
  }

  /** Phase-3: shift the hum toward a thinner, detuned, fading tone as energy
   *  approaches zero. `energyFrac` in 0..1. */
  setDecay(energyFrac: number): void {
    if (!this.hum || !this.ctx) return;
    const f = Math.max(0, Math.min(1, energyFrac));
    // Pitch sags as power dies; volume thins to a near-silent thread.
    this.hum.osc.frequency.setTargetAtTime(40 + 15 * f, this.ctx.currentTime, 1.5);
    this.hum.gain.gain.setTargetAtTime(0.02 + 0.05 * f, this.ctx.currentTime, 1.5);
  }

  /** Soft paper rustle — band-limited noise burst. Called on ingest. */
  rustle(): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.12;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      // Decaying noise — like a turned page.
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.08;
    src.connect(bp).connect(g).connect(this.master);
    src.start();
  }

  /** Dry typewriter key — for purchases. */
  key(): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.09);
    // A tiny noise tick layered for the mechanical clack.
    const nb = ctx.createBuffer(1, ctx.sampleRate * 0.02, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    const ns = ctx.createBufferSource();
    ns.buffer = nb;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    ns.connect(ng).connect(this.master);
    ns.start(t);
  }

  /** A soft chime for milestones / achievements. */
  chime(): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = ctx.createGain();
      const start = t + i * 0.06;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.07, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
      osc.connect(g).connect(this.master!);
      osc.start(start);
      osc.stop(start + 1);
    });
  }

  /** The final fading tone as the lights go out completely. */
  lightsOut(): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    this.stopHum();
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.linearRampToValueAtTime(110, t + 6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 7);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 7.2);
  }

  isStarted(): boolean {
    return this.started;
  }
}

export const audio = new Audio();
