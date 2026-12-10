import { MusicBoxTheme } from '../themes';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Pure Web Audio API Swiss heirloom music box + celesta synthesizer
 * with authentic cantilever-bar metallic overtones and procedural stereo starlight reverb.
 */
export class MusicBoxSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private pluckNoiseBuffer: AudioBuffer | null = null;

  private theme: MusicBoxTheme;
  private muted = false;
  private unlocked = false;
  private repostShimmer = 0.5;
  private energy = 0;

  constructor(initialTheme: MusicBoxTheme) {
    this.theme = initialTheme;
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx !== null && this.ctx.state === 'running';
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  public setTheme(theme: MusicBoxTheme): void {
    this.theme = theme;
    this.applyReverbBalance();
  }

  public setRepostShimmer(norm: number): void {
    this.repostShimmer = Math.max(0, Math.min(1, norm));
    this.applyReverbBalance();
  }

  public decayEnergy(dt: number): number {
    this.energy *= Math.exp(-dt * 4.2);
    return this.energy;
  }

  private applyReverbBalance(): void {
    if (!this.ctx || !this.wetGain || !this.dryGain) return;
    const wet = Math.min(0.62, this.theme.reverbWet + this.repostShimmer * 0.14);
    const now = this.ctx.currentTime;
    this.wetGain.gain.setTargetAtTime(wet, now, 0.12);
    this.dryGain.gain.setTargetAtTime(1.0 - wet * 0.35, now, 0.12);
  }

  public async unlock(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.22;

      const warmFilter = this.ctx.createBiquadFilter();
      warmFilter.type = 'lowpass';
      warmFilter.frequency.value = 8400;
      warmFilter.Q.value = 0.4;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;

      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.buildStarlightImpulse(this.ctx, 2.9, 2.7);

      this.dryGain.connect(warmFilter);
      this.wetGain.connect(this.convolver);
      this.convolver.connect(warmFilter);
      warmFilter.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.pluckNoiseBuffer = this.buildPluckTransient(this.ctx);
      this.applyReverbBalance();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  private buildStarlightImpulse(ctx: AudioContext, duration: number, decay: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay) * Math.min(1, i / (sampleRate * 0.018));
        const white = Math.random() * 2 - 1;
        // Softly darken reverb tail over time so chimes stay silky, never harsh
        const cutoff = 0.14 + 0.34 * (1 - t);
        lp += cutoff * (white - lp);
        data[i] = lp * env * 0.55;
      }
    }
    return impulse;
  }

  private buildPluckTransient(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.008);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.8);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    return buf;
  }

  /**
   * Plucks a single tuned tine (track 0 = outer bass .. track 15 = inner treble).
   */
  public pluck(trackIndex: number, velocity = 0.72, isHeroReply = false): void {
    const clampedTrack = Math.max(0, Math.min(this.theme.scaleMidi.length - 1, trackIndex));
    this.energy = Math.min(1, this.energy + velocity * (isHeroReply ? 0.34 : 0.18));

    if (!this.ctx || !this.dryGain || !this.wetGain || !this.unlocked || this.muted) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const midi = this.theme.scaleMidi[clampedTrack];
    const freq = midiToFreq(midi);
    const isLow = clampedTrack < 5;
    const vel = Math.max(0.15, Math.min(1, velocity)) * (isHeroReply ? 0.24 : 0.17);
    const baseDecay = (isLow ? 3.2 : 2.1 - (clampedTrack / 16) * 0.65) * this.theme.decayScale;

    // Gentle stereo spread across comb width
    const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    const noteOut = this.ctx.createGain();
    noteOut.gain.value = 1;

    if (panner) {
      panner.pan.value = ((clampedTrack / 15) * 2 - 1) * 0.38;
      noteOut.connect(panner);
      panner.connect(this.dryGain);
      panner.connect(this.wetGain);
    } else {
      noteOut.connect(this.dryGain);
      noteOut.connect(this.wetGain);
    }

    // 1. Fundamental tone (warm luminous tine resonance)
    const osc1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(vel, now + 0.0035);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + baseDecay);
    osc1.connect(g1);
    g1.connect(noteOut);
    osc1.start(now);
    osc1.stop(now + baseDecay + 0.05);

    // 2. Warm 2nd harmonic (bell / celesta body)
    const osc2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const g2Peak = vel * (isHeroReply ? 0.34 : 0.24);
    const g2Decay = baseDecay * 0.48;
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(g2Peak, now + 0.0025);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + g2Decay);
    osc2.connect(g2);
    g2.connect(noteOut);
    osc2.start(now);
    osc2.stop(now + g2Decay + 0.04);

    // 3. Authentic steel music-box cantilever bar overtone (~2.756x)
    if (freq * this.theme.overtoneRatio < 11000) {
      const osc3 = this.ctx.createOscillator();
      const g3 = this.ctx.createGain();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * this.theme.overtoneRatio, now);
      const g3Peak = vel * this.theme.overtoneGain * (isHeroReply ? 1.35 : 1.0);
      const g3Decay = 0.28 + (isHeroReply ? 0.14 : 0);
      g3.gain.setValueAtTime(0.0001, now);
      g3.gain.linearRampToValueAtTime(g3Peak, now + 0.0018);
      g3.gain.exponentialRampToValueAtTime(0.0001, now + g3Decay);
      osc3.connect(g3);
      g3.connect(noteOut);
      osc3.start(now);
      osc3.stop(now + g3Decay + 0.04);
    }

    // 4. Shimmering high octave halo for real X reply diamond pins
    if (isHeroReply && freq * 4 < 12000) {
      const osc4 = this.ctx.createOscillator();
      const g4 = this.ctx.createGain();
      osc4.type = 'sine';
      osc4.frequency.setValueAtTime(freq * 4, now);
      g4.gain.setValueAtTime(0.0001, now);
      g4.gain.linearRampToValueAtTime(vel * 0.09, now + 0.004);
      g4.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      osc4.connect(g4);
      g4.connect(noteOut);
      osc4.start(now);
      osc4.stop(now + 0.6);
    }

    // 5. Micro mechanical metal-tine pluck click
    if (this.pluckNoiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.pluckNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(7200, Math.max(1800, freq * 3.2));
      bp.Q.value = 2.8;
      const ng = this.ctx.createGain();
      ng.gain.value = vel * 0.16;
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(noteOut);
      noise.start(now);
    }
  }

  /** Delicate ascending welcome arpeggio when user first unlocks audio */
  public playWelcomeSweep(): void {
    if (!this.isUnlocked()) return;
    const notes = [4, 7, 9, 12];
    notes.forEach((track, idx) => {
      window.setTimeout(() => {
        this.pluck(track, 0.55, idx === notes.length - 1);
      }, idx * 95);
    });
  }
}
