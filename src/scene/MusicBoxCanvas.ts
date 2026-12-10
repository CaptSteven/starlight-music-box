import { MusicBoxSynth } from '../audio/MusicBoxSynth';
import { DiscComposition, DiscPin } from '../music/composer';
import { MusicBoxTheme } from '../themes';
import { XReplyNote } from '../xApi';

const NUM_TRACKS = 16;
const TWO_PI = Math.PI * 2;

interface SkyStar {
  x: number; // normalized 0..1
  y: number;
  r: number;
  phase: number;
  speed: number;
  depth: number;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  isHero: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
  isDiamond: boolean;
}

interface TineState {
  amp: number;
  phase: number;
  flash: number;
}

export interface MusicBoxCallbacks {
  onReplyPlucked?: (reply: XReplyNote, pin: DiscPin) => void;
  onUserGesture?: () => void;
  onCenterClick?: () => void;
}

function normAngle(a: number): number {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Draw a razor-crisp 4-point concave diamond star (✦) */
function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - outerR);
  ctx.quadraticCurveTo(x + innerR * 0.45, y - innerR * 0.45, x + outerR, y);
  ctx.quadraticCurveTo(x + innerR * 0.45, y + innerR * 0.45, x, y + outerR);
  ctx.quadraticCurveTo(x - innerR * 0.45, y + innerR * 0.45, x - outerR, y);
  ctx.quadraticCurveTo(x - innerR * 0.45, y - innerR * 0.45, x, y - outerR);
  ctx.closePath();
}

export class MusicBoxCanvas {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private synth: MusicBoxSynth;
  private theme: MusicBoxTheme;
  private composition: DiscComposition;
  private callbacks: MusicBoxCallbacks;

  private width = 1280;
  private height = 800;
  private dpr = 1;
  private cx = 640;
  private cy = 380;
  private discRadius = 260;

  // Rotation & playback physics
  private discAngle = 0; // radians, increases continuously as disc spins clockwise
  private playing = true;
  private tempoMultiplier = 1.0; // 0.65 (Slow) | 1.0 (Waltz) | 1.38 (Brisk)
  private baseAngularVel = TWO_PI / 18; // ~18s per full revolution at 1.0x
  private manualVelocity = 0;

  // Pointer drag / spin state
  private dragging = false;
  private pointerDownPos = { x: 0, y: 0 };
  private dragMoved = false;
  private lastPointerAngle = 0;
  private lastPointerTime = 0;
  private hoveredPinId: string | null = null;
  private activeReplyPinId: string | null = null;

  // Visual effects
  private skyStars: SkyStar[] = [];
  private tines: TineState[] = [];
  private ripples: Ripple[] = [];
  private sparks: Spark[] = [];
  private pinGlows = new Map<string, number>();

  private rafId = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    synth: MusicBoxSynth,
    initialTheme: MusicBoxTheme,
    initialComposition: DiscComposition,
    callbacks: MusicBoxCallbacks = {}
  ) {
    this.container = container;
    this.synth = synth;
    this.theme = initialTheme;
    this.composition = initialComposition;
    this.callbacks = callbacks;

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;

    for (let i = 0; i < NUM_TRACKS; i++) {
      this.tines.push({ amp: 0, phase: 0, flash: 0 });
    }

    this.initSkyStars();
    this.handleResize();

    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);

    this.lastTime = performance.now();
    this.animate();
  }

  private initSkyStars(): void {
    this.skyStars = [];
    let s = 481927;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 240; i++) {
      this.skyStars.push({
        x: rand(),
        y: rand(),
        r: 0.6 + Math.pow(rand(), 2.2) * 1.9,
        phase: rand() * TWO_PI,
        speed: 0.6 + rand() * 1.8,
        depth: 0.3 + rand() * 0.7,
      });
    }
  }

  private trackRadius(track: number): number {
    // Track 0 (outer bass) at 0.89 R -> Track 15 (inner treble) at 0.25 R
    const t = track / (NUM_TRACKS - 1);
    return this.discRadius * (0.89 - t * 0.64);
  }

  public setTheme(theme: MusicBoxTheme): void {
    this.theme = theme;
  }

  public setComposition(comp: DiscComposition, resetAngle = false): void {
    this.composition = comp;
    this.pinGlows.clear();
    if (resetAngle) {
      this.discAngle = 0;
    }
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public setTempoMultiplier(mult: number): void {
    this.tempoMultiplier = mult;
  }

  public pluckPinNow(pin: DiscPin): void {
    const worldAngle = pin.angle + this.discAngle;
    const r = this.trackRadius(pin.track);
    const px = this.cx + Math.cos(worldAngle) * r;
    const py = this.cy + Math.sin(worldAngle) * r;
    this.triggerPin(pin, px, py);
  }

  private handleResize = (): void => {
    this.width = this.container.clientWidth || window.innerWidth;
    this.height = this.container.clientHeight || window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    // Center disc cleanly with breathing space for top header, right comb, and bottom dock
    const isNarrow = this.width < 680;
    this.cx = isNarrow ? this.width * 0.48 : this.width * 0.485;
    this.cy = this.height * 0.475;
    const maxW = this.width * (isNarrow ? 0.39 : 0.35);
    const maxH = (this.height - 150) * 0.45;
    this.discRadius = Math.max(120, Math.min(310, Math.min(maxW, maxH)));
  };

  private findHitReplyPin(clientX: number, clientY: number): DiscPin | null {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    let closest: DiscPin | null = null;
    let bestDist = 20;
    for (const pin of this.composition.pins) {
      if (pin.kind !== 'reply') continue;
      const worldAngle = pin.angle + this.discAngle;
      const r = this.trackRadius(pin.track);
      const px = this.cx + Math.cos(worldAngle) * r;
      const py = this.cy + Math.sin(worldAngle) * r;
      const d = Math.hypot(mx - px, my - py);
      if (d < bestDist) {
        bestDist = d;
        closest = pin;
      }
    }
    return closest;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.callbacks.onUserGesture?.();
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const distFromCenter = Math.hypot(mx - this.cx, my - this.cy);

    this.pointerDownPos = { x: mx, y: my };
    this.dragMoved = false;

    if (distFromCenter <= this.discRadius * 1.08) {
      this.dragging = true;
      this.manualVelocity = 0;
      this.lastPointerAngle = Math.atan2(my - this.cy, mx - this.cx);
      this.lastPointerTime = performance.now();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (this.dragging) {
      if (Math.hypot(mx - this.pointerDownPos.x, my - this.pointerDownPos.y) > 5) {
        this.dragMoved = true;
      }
      const curAngle = Math.atan2(my - this.cy, mx - this.cx);
      let delta = curAngle - this.lastPointerAngle;
      while (delta > Math.PI) delta -= TWO_PI;
      while (delta < -Math.PI) delta += TWO_PI;

      const now = performance.now();
      const dt = Math.max(0.004, (now - this.lastPointerTime) / 1000);
      this.advanceDiscAngle(delta);
      this.manualVelocity = Math.max(-5.5, Math.min(5.5, delta / dt));
      this.lastPointerAngle = curAngle;
      this.lastPointerTime = now;
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    // Hover feedback on reply diamond pins & center hub
    const hitPin = this.findHitReplyPin(e.clientX, e.clientY);
    this.hoveredPinId = hitPin ? hitPin.id : null;
    const distFromCenter = Math.hypot(mx - this.cx, my - this.cy);
    if (hitPin || distFromCenter < this.discRadius * 0.2) {
      this.canvas.style.cursor = 'pointer';
    } else if (distFromCenter <= this.discRadius * 1.05) {
      this.canvas.style.cursor = 'grab';
    } else {
      this.canvas.style.cursor = 'default';
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;

    if (!this.dragMoved) {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const distFromCenter = Math.hypot(mx - this.cx, my - this.cy);

      const hitPin = this.findHitReplyPin(e.clientX, e.clientY);
      if (hitPin) {
        this.pluckPinNow(hitPin);
      } else if (distFromCenter < this.discRadius * 0.21) {
        this.callbacks.onCenterClick?.();
      }
    }
  };

  private triggerPin(pin: DiscPin, px: number, py: number): void {
    const isHero = pin.kind === 'reply';
    this.synth.pluck(pin.track, pin.velocity, isHero);

    // Excite corresponding metal comb tine
    const tine = this.tines[pin.track];
    if (tine) {
      tine.amp = Math.min(1.4, tine.amp + (isHero ? 1.15 : 0.78));
      tine.flash = 1.0;
    }

    this.pinGlows.set(pin.id, 1.0);

    // Luminous expanding ripple from strike point
    this.ripples.push({
      x: px,
      y: py,
      radius: isHero ? 6 : 4,
      maxRadius: isHero ? 66 : 36,
      alpha: isHero ? 0.9 : 0.52,
      color: isHero ? this.theme.replyPin : this.theme.rippleColor,
      isHero,
    });

    // Floating starlight spark burst
    const sparkCount = isHero ? 16 : 6;
    for (let i = 0; i < sparkCount; i++) {
      const angle = (Math.random() - 0.5) * Math.PI * 1.4 - Math.PI * 0.5;
      const speed = (isHero ? 36 : 22) + Math.random() * (isHero ? 68 : 34);
      this.sparks.push({
        x: px + (Math.random() - 0.5) * 4,
        y: py + (Math.random() - 0.5) * 4,
        vx: Math.cos(angle) * speed * 0.75 + (isHero ? 14 : 6),
        vy: Math.sin(angle) * speed - 12,
        size: isHero ? 2.2 + Math.random() * 2.8 : 1.3 + Math.random() * 1.6,
        alpha: 0.95,
        decay: 0.75 + Math.random() * 0.65,
        color: isHero ? this.theme.replyPin : pin.kind === 'chord' ? this.theme.chordPin : this.theme.melodyPin,
        isDiamond: isHero && i % 3 === 0,
      });
    }

    if (isHero && pin.reply) {
      this.activeReplyPinId = pin.id;
      this.callbacks.onReplyPlucked?.(pin.reply, pin);
    }
  }

  /**
   * Advances disc angle by `delta` (positive clockwise or negative counter-clockwise)
   * and triggers every pin that crosses the 3-o'clock comb bridge (`worldAngle === 0`)!
   */
  private advanceDiscAngle(delta: number): void {
    if (Math.abs(delta) < 1e-6) return;
    const prevAngle = this.discAngle;
    const nextAngle = prevAngle + delta;

    for (const pin of this.composition.pins) {
      const prevWorld = normAngle(pin.angle + prevAngle);
      const nextWorld = normAngle(pin.angle + nextAngle);

      // Detect wrap across 0 (3 o'clock comb line) in either direction
      const crossedForward = delta > 0 && prevWorld > Math.PI && nextWorld < Math.PI;
      const crossedBackward = delta < 0 && prevWorld < Math.PI && nextWorld > Math.PI;

      if (crossedForward || crossedBackward) {
        const r = this.trackRadius(pin.track);
        const strikeX = this.cx + r;
        const strikeY = this.cy;
        this.triggerPin(pin, strikeX, strikeY);
      }
    }

    this.discAngle = normAngle(nextAngle);
  }

  private drawBackdrop(energy: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    const bgGrad = ctx.createRadialGradient(this.cx, this.cy, 20, this.cx, this.cy, Math.max(w, h) * 0.75);
    bgGrad.addColorStop(0, this.theme.bgInner);
    bgGrad.addColorStop(1, this.theme.bgOuter);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle breathing nebula clouds
    const pulse = 1 + energy * 0.16;
    const neb1 = ctx.createRadialGradient(
      this.cx - this.discRadius * 0.55,
      this.cy - this.discRadius * 0.5,
      10,
      this.cx - this.discRadius * 0.55,
      this.cy - this.discRadius * 0.5,
      this.discRadius * 1.75 * pulse
    );
    neb1.addColorStop(0, this.theme.nebulaA);
    neb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(
      this.cx + this.discRadius * 0.7,
      this.cy + this.discRadius * 0.45,
      10,
      this.cx + this.discRadius * 0.7,
      this.cy + this.discRadius * 0.45,
      this.discRadius * 1.65 * pulse
    );
    neb2.addColorStop(0, this.theme.nebulaB);
    neb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, w, h);

    // Views-driven twinkling night starfield
    const visibleStars = Math.floor(this.skyStars.length * (0.28 + this.composition.starfieldDensity * 0.72));
    for (let i = 0; i < visibleStars; i++) {
      const st = this.skyStars[i];
      const sx = st.x * w;
      const sy = st.y * h;
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.elapsed * st.speed + st.phase));
      ctx.fillStyle = `rgba(236, 245, 255, ${(tw * 0.58 * st.depth).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, TWO_PI);
      ctx.fill();
    }
  }

  private drawDisc(energy: number): void {
    const ctx = this.ctx;
    const R = this.discRadius;

    ctx.save();
    ctx.translate(this.cx, this.cy);

    // Outer ambient luminous aura pulsing gently with audio energy
    const outerAura = ctx.createRadialGradient(0, 0, R * 0.86, 0, 0, R * (1.22 + energy * 0.1));
    outerAura.addColorStop(0, hexToRgba(this.theme.accent, 0.14 + energy * 0.12));
    outerAura.addColorStop(0.55, hexToRgba(this.theme.accent, 0.04));
    outerAura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outerAura;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.32, 0, TWO_PI);
    ctx.fill();

    // Main crystalline dark glass-brass music disc
    const discGrad = ctx.createRadialGradient(-R * 0.25, -R * 0.28, R * 0.08, 0, 0, R);
    discGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    discGrad.addColorStop(0.42, this.theme.discTint);
    discGrad.addColorStop(0.92, 'rgba(8, 10, 16, 0.78)');
    discGrad.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TWO_PI);
    ctx.fill();

    // Precision outer bezel ring
    ctx.strokeStyle = hexToRgba(this.theme.accent, 0.42);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TWO_PI);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(this.theme.accent, 0.16);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.955, 0, TWO_PI);
    ctx.stroke();

    // Rotating astrolabe dial ticks & constellation lines
    ctx.save();
    ctx.rotate(this.discAngle);

    // 64 finely engraved perimeter ticks
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TWO_PI;
      const major = i % 8 === 0;
      const r0 = R * (major ? 0.915 : 0.935);
      const r1 = R * 0.955;
      ctx.strokeStyle = hexToRgba(this.theme.accent, major ? 0.5 : 0.18);
      ctx.lineWidth = major ? 1.1 : 0.6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }

    // 16 concentric pitch grooves
    for (let t = 0; t < NUM_TRACKS; t++) {
      const tr = this.trackRadius(t);
      const tineFlash = this.tines[t].flash;
      ctx.strokeStyle =
        tineFlash > 0.02
          ? hexToRgba(this.theme.accent, 0.18 + tineFlash * 0.34)
          : this.theme.ringColor;
      ctx.lineWidth = tineFlash > 0.02 ? 0.75 + tineFlash * 0.8 : 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, tr, 0, TWO_PI);
      ctx.stroke();
    }

    // Delicate gossamer constellation lines connecting melody pins
    const melodyPins = this.composition.pins.filter((p) => p.kind === 'melody');
    if (melodyPins.length > 2) {
      ctx.strokeStyle = hexToRgba(this.theme.melodyPin, 0.12);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      melodyPins.forEach((p, idx) => {
        const r = this.trackRadius(p.track);
        const x = Math.cos(p.angle) * r;
        const y = Math.sin(p.angle) * r;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
    }

    // Draw all embedded pins (chords, melodies, and real X reply diamond chimes)
    ctx.globalCompositeOperation = 'lighter';
    for (const pin of this.composition.pins) {
      const r = this.trackRadius(pin.track);
      const px = Math.cos(pin.angle) * r;
      const py = Math.sin(pin.angle) * r;
      const glow = this.pinGlows.get(pin.id) ?? 0;
      const isHovered = this.hoveredPinId === pin.id;
      const isActiveReply = this.activeReplyPinId === pin.id;

      if (pin.kind === 'reply') {
        const baseSize = 6.2 + (isHovered || isActiveReply ? 2.4 : 0) + glow * 4.2;
        // Soft celestial aura
        const halo = ctx.createRadialGradient(px, py, 0.5, px, py, baseSize * 2.8);
        halo.addColorStop(0, hexToRgba(this.theme.replyPin, 0.65 + glow * 0.35));
        halo.addColorStop(0.45, hexToRgba(this.theme.accent, 0.28 + glow * 0.3));
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(px, py, baseSize * 2.8, 0, TWO_PI);
        ctx.fill();

        // Crisp 4-point diamond star pin (✦)
        ctx.fillStyle = '#ffffff';
        drawFourPointStar(ctx, px, py, baseSize, baseSize * 0.36);
        ctx.fill();

        if (isHovered || isActiveReply) {
          ctx.strokeStyle = hexToRgba(this.theme.accent, 0.72);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(px, py, baseSize * 1.55, 0, TWO_PI);
          ctx.stroke();
        }
      } else {
        const color = pin.kind === 'chord' ? this.theme.chordPin : this.theme.melodyPin;
        const rad = (pin.kind === 'chord' ? 2.4 : 2.9) + glow * 2.4;

        const halo = ctx.createRadialGradient(px, py, 0.2, px, py, rad * 3.2);
        halo.addColorStop(0, hexToRgba(color, 0.75 + glow * 0.25));
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(px, py, rad * 3.2, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = glow > 0.3 ? '#ffffff' : color;
        ctx.beginPath();
        ctx.arc(px, py, rad * 0.65, 0, TWO_PI);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore(); // end disc rotation

    // Central Astrolabe Spindle Medallion
    const hubR = R * 0.185;
    const hubGrad = ctx.createRadialGradient(-hubR * 0.25, -hubR * 0.25, 2, 0, 0, hubR);
    hubGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    hubGrad.addColorStop(0.5, 'rgba(18, 20, 28, 0.92)');
    hubGrad.addColorStop(1, 'rgba(8, 10, 14, 0.98)');
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = hexToRgba(this.theme.accent, 0.58 + energy * 0.3);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, TWO_PI);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(this.theme.accent, 0.25);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.76, 0, TWO_PI);
    ctx.stroke();

    // Subtle counter-rotating compass star inside hub
    ctx.save();
    ctx.rotate(-this.discAngle * 0.6);
    ctx.fillStyle = hexToRgba(this.theme.accent, 0.2 + energy * 0.22);
    drawFourPointStar(ctx, 0, 0, hubR * 0.62, hubR * 0.16);
    ctx.fill();
    ctx.restore();

    // Crisp Play / Pause glyph inside center spindle
    ctx.fillStyle = this.theme.combHighlight;
    if (!this.playing || !this.synth.isUnlocked()) {
      const s = hubR * 0.26;
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 0.85);
      ctx.lineTo(s * 0.95, 0);
      ctx.lineTo(-s * 0.55, s * 0.85);
      ctx.closePath();
      ctx.fill();
    } else {
      const s = hubR * 0.24;
      ctx.fillRect(-s * 0.72, -s * 0.78, s * 0.44, s * 1.56);
      ctx.fillRect(s * 0.28, -s * 0.78, s * 0.44, s * 1.56);
    }

    ctx.restore();
  }

  private drawComb(): void {
    const ctx = this.ctx;
    const R = this.discRadius;

    ctx.save();
    ctx.translate(this.cx, this.cy);

    // Subtle luminous pluck-line scanner beam along 3-o'clock axis (r = 0.22R .. 0.94R)
    const beamGrad = ctx.createLinearGradient(R * 0.21, 0, R * 0.96, 0);
    beamGrad.addColorStop(0, hexToRgba(this.theme.accent, 0.08));
    beamGrad.addColorStop(0.5, hexToRgba(this.theme.accent, 0.42));
    beamGrad.addColorStop(1, hexToRgba(this.theme.accent, 0.22));
    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(R * 0.21, 0);
    ctx.lineTo(R * 0.96, 0);
    ctx.stroke();

    // Sculpted metallic comb bridge bar sitting just below the 3-o'clock pluck line
    const combTop = 10;
    const combHeight = 14;
    const xInner = this.trackRadius(NUM_TRACKS - 1) - 8;
    const xOuter = this.trackRadius(0) + 14;

    const barGrad = ctx.createLinearGradient(xInner, combTop, xOuter, combTop + combHeight);
    barGrad.addColorStop(0, hexToRgba(this.theme.combMetal, 0.42));
    barGrad.addColorStop(0.5, hexToRgba(this.theme.combHighlight, 0.58));
    barGrad.addColorStop(1, hexToRgba(this.theme.combMetal, 0.46));

    // Rounded metallic bridge base
    ctx.fillStyle = 'rgba(10, 12, 18, 0.82)';
    ctx.strokeStyle = barGrad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(xInner, combTop, xOuter - xInner, combHeight, 5);
    ctx.fill();
    ctx.stroke();

    // Two tiny brass mounting screws on the comb bridge
    for (const sx of [xInner + 9, xOuter - 9]) {
      ctx.fillStyle = hexToRgba(this.theme.combHighlight, 0.6);
      ctx.beginPath();
      ctx.arc(sx, combTop + combHeight * 0.5, 2.1, 0, TWO_PI);
      ctx.fill();
    }

    // 16 physically vibrating metal tines rising cleanly up to y = 0 at each pitch track!
    for (let t = 0; t < NUM_TRACKS; t++) {
      const tx = this.trackRadius(t);
      const st = this.tines[t];
      const sway = Math.sin(st.phase) * st.amp * 3.8;
      const tipY = -2;
      const baseY = combTop + 1;

      // Glow when struck
      if (st.flash > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const tipGlow = ctx.createRadialGradient(tx + sway, tipY, 0.5, tx + sway, tipY, 16);
        tipGlow.addColorStop(0, hexToRgba('#ffffff', st.flash * 0.9));
        tipGlow.addColorStop(0.5, hexToRgba(this.theme.accent, st.flash * 0.5));
        tipGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = tipGlow;
        ctx.beginPath();
        ctx.arc(tx + sway, tipY, 16, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
      }

      // Tapered vibrating metal tine
      ctx.strokeStyle =
        st.flash > 0.25 ? this.theme.combHighlight : hexToRgba(this.theme.combMetal, 0.72 + st.flash * 0.28);
      ctx.lineWidth = 2.1 - (t / NUM_TRACKS) * 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, baseY);
      ctx.quadraticCurveTo(tx + sway * 0.35, (baseY + tipY) * 0.5, tx + sway, tipY);
      ctx.stroke();

      // Tiny gleaming tine tip bead
      ctx.fillStyle = st.flash > 0.15 ? '#ffffff' : hexToRgba(this.theme.combHighlight, 0.75);
      ctx.beginPath();
      ctx.arc(tx + sway, tipY, 1.4 + st.flash * 1.1, 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawEffects(dt: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Expanding sound wave ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.radius += (rp.maxRadius - rp.radius) * Math.min(1, dt * (rp.isHero ? 3.8 : 5.2)) + dt * 16;
      rp.alpha -= dt * (rp.isHero ? 0.82 : 1.35);
      if (rp.alpha <= 0.01) {
        this.ripples.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = hexToRgba(rp.color, rp.alpha);
      ctx.lineWidth = rp.isHero ? 1.5 : 1.0;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.radius, 0, TWO_PI);
      ctx.stroke();
    }

    // Rising starlight sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= Math.exp(-dt * 1.4);
      sp.vy -= 8 * dt; // gentle upward float
      sp.alpha -= sp.decay * dt;
      if (sp.alpha <= 0.01) {
        this.sparks.splice(i, 1);
        continue;
      }
      ctx.fillStyle = hexToRgba(sp.color, sp.alpha);
      if (sp.isDiamond) {
        drawFourPointStar(ctx, sp.x, sp.y, sp.size * 1.8, sp.size * 0.55);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size, 0, TWO_PI);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    // Advance disc rotation (auto-spin + manual inertial spin)
    if (!this.dragging) {
      let omega = 0;
      if (Math.abs(this.manualVelocity) > 0.01) {
        omega += this.manualVelocity;
        this.manualVelocity *= Math.exp(-dt * 3.4);
      }
      if (this.playing) {
        omega += this.baseAngularVel * this.tempoMultiplier;
      }
      if (Math.abs(omega) > 1e-5) {
        this.advanceDiscAngle(omega * dt);
      }
    }

    // Update vibrating tine spring physics
    for (let i = 0; i < NUM_TRACKS; i++) {
      const st = this.tines[i];
      if (st.amp > 0.002) {
        st.phase += dt * (44 + i * 2.2);
        st.amp *= Math.exp(-dt * 3.6);
      } else {
        st.amp = 0;
      }
      st.flash *= Math.exp(-dt * 4.5);
    }

    // Decay pin glows
    for (const [id, val] of this.pinGlows.entries()) {
      const next = val * Math.exp(-dt * 2.6);
      if (next < 0.01) this.pinGlows.delete(id);
      else this.pinGlows.set(id, next);
    }

    const energy = this.synth.decayEnergy(dt);

    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBackdrop(energy);
    this.drawDisc(energy);
    this.drawComb();
    this.drawEffects(dt);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.remove();
  }
}
