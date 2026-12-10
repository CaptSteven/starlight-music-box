export interface MusicBoxTheme {
  id: string;
  name: string;
  scaleLabel: string;
  swatch: [string, string];
  accent: string;
  accentSoft: string;
  /** 16 MIDI note numbers from outer bass (index 0) to inner treble (index 15) */
  scaleMidi: number[];
  /** Timbre tuning for Web Audio synthesis */
  overtoneRatio: number;
  overtoneGain: number;
  reverbWet: number;
  decayScale: number;
  /** Visual palette */
  bgInner: string;
  bgOuter: string;
  nebulaA: string;
  nebulaB: string;
  discTint: string;
  ringColor: string;
  combMetal: string;
  combHighlight: string;
  melodyPin: string;
  chordPin: string;
  replyPin: string;
  rippleColor: string;
}

export const MUSIC_THEMES: MusicBoxTheme[] = [
  {
    id: 'celestial-gold',
    name: 'Celestial Gold',
    scaleLabel: 'D Major9 · Heirloom Box',
    swatch: ['#ffe09a', '#d89b46'],
    accent: '#ffd88a',
    accentSoft: 'rgba(255, 216, 138, 0.28)',
    // Warm D Major Pentatonic + add9 (D3..A6) — guaranteed nostalgic Studio Ghibli charm
    scaleMidi: [50, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88],
    overtoneRatio: 2.756,
    overtoneGain: 0.14,
    reverbWet: 0.40,
    decayScale: 1.0,
    bgInner: '#100d0b',
    bgOuter: '#040406',
    nebulaA: 'rgba(255, 196, 108, 0.11)',
    nebulaB: 'rgba(130, 150, 255, 0.07)',
    discTint: 'rgba(28, 22, 16, 0.56)',
    ringColor: 'rgba(255, 214, 140, 0.22)',
    combMetal: '#d9b578',
    combHighlight: '#fff4d4',
    melodyPin: '#ffd98a',
    chordPin: '#f2a46f',
    replyPin: '#fff5d8',
    rippleColor: '#ffd98a',
  },
  {
    id: 'aurora-prism',
    name: 'Aurora Prism',
    scaleLabel: 'F Lydian · Dream Chimes',
    swatch: ['#7ef5c5', '#b98eff'],
    accent: '#7ef5c5',
    accentSoft: 'rgba(126, 245, 197, 0.26)',
    // Ethereal F Lydian (F3..G6) — floating, radiant, wondrous
    scaleMidi: [53, 57, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 84],
    overtoneRatio: 2.82,
    overtoneGain: 0.12,
    reverbWet: 0.46,
    decayScale: 1.12,
    bgInner: '#091117',
    bgOuter: '#030508',
    nebulaA: 'rgba(42, 238, 156, 0.11)',
    nebulaB: 'rgba(168, 122, 255, 0.09)',
    discTint: 'rgba(14, 24, 30, 0.56)',
    ringColor: 'rgba(130, 244, 206, 0.22)',
    combMetal: '#95d9cb',
    combHighlight: '#e8fff9',
    melodyPin: '#7ef5c5',
    chordPin: '#a994ff',
    replyPin: '#e6ffff',
    rippleColor: '#7ef5c5',
  },
  {
    id: 'frost-celesta',
    name: 'Frost Celesta',
    scaleLabel: 'C Major9 · Winter Bells',
    swatch: ['#9be7ff', '#6b94ff'],
    accent: '#9be7ff',
    accentSoft: 'rgba(155, 231, 255, 0.28)',
    // Crisp C Major9 Crystal (C3..G6)
    scaleMidi: [48, 55, 59, 60, 62, 64, 67, 69, 71, 72, 74, 76, 79, 81, 83, 86],
    overtoneRatio: 3.0,
    overtoneGain: 0.17,
    reverbWet: 0.48,
    decayScale: 1.18,
    bgInner: '#08101c',
    bgOuter: '#030509',
    nebulaA: 'rgba(92, 210, 255, 0.12)',
    nebulaB: 'rgba(110, 128, 255, 0.09)',
    discTint: 'rgba(13, 22, 36, 0.58)',
    ringColor: 'rgba(155, 228, 255, 0.22)',
    combMetal: '#9fc8eb',
    combHighlight: '#f2fbff',
    melodyPin: '#9ce7ff',
    chordPin: '#8ea8ff',
    replyPin: '#ffffff',
    rippleColor: '#9ce7ff',
  },
  {
    id: 'sakura-lullaby',
    name: 'Sakura Lullaby',
    scaleLabel: 'Hirajoshi · Twilight Koto',
    swatch: ['#ff9ed2', '#d2a8ff'],
    accent: '#ffa4d6',
    accentSoft: 'rgba(255, 164, 214, 0.28)',
    // Poetic Japanese Hirajoshi pentatonic (A3, B3, C4, E4, F4...) — hauntingly beautiful!
    scaleMidi: [45, 52, 57, 59, 60, 64, 65, 69, 71, 72, 76, 77, 81, 83, 84, 88],
    overtoneRatio: 2.68,
    overtoneGain: 0.11,
    reverbWet: 0.44,
    decayScale: 1.15,
    bgInner: '#140b15',
    bgOuter: '#050308',
    nebulaA: 'rgba(255, 130, 198, 0.11)',
    nebulaB: 'rgba(176, 126, 255, 0.09)',
    discTint: 'rgba(28, 16, 28, 0.56)',
    ringColor: 'rgba(255, 174, 218, 0.22)',
    combMetal: '#d9a4c2',
    combHighlight: '#fff0f8',
    melodyPin: '#ff9ed4',
    chordPin: '#cfa2ff',
    replyPin: '#fff2f9',
    rippleColor: '#ffa6d8',
  },
  {
    id: 'midnight-lofi',
    name: 'Midnight Pulse',
    scaleLabel: 'A Minor9 · Cosmic Synth',
    swatch: ['#3cf2ff', '#ff4bc6'],
    accent: '#4cf2ff',
    accentSoft: 'rgba(76, 242, 255, 0.28)',
    // Dreamy A Minor9 / Dorian (A2..E6)
    scaleMidi: [45, 52, 55, 57, 59, 60, 62, 64, 67, 69, 71, 72, 74, 76, 79, 83],
    overtoneRatio: 2.0,
    overtoneGain: 0.18,
    reverbWet: 0.45,
    decayScale: 1.05,
    bgInner: '#0a0818',
    bgOuter: '#030309',
    nebulaA: 'rgba(54, 238, 255, 0.10)',
    nebulaB: 'rgba(255, 66, 196, 0.10)',
    discTint: 'rgba(16, 14, 34, 0.60)',
    ringColor: 'rgba(92, 236, 255, 0.22)',
    combMetal: '#8cb8e8',
    combHighlight: '#e8ffff',
    melodyPin: '#4cf2ff',
    chordPin: '#ff66d4',
    replyPin: '#f0ffff',
    rippleColor: '#4cf2ff',
  },
];

export function getThemeById(id: string | null | undefined): MusicBoxTheme {
  return MUSIC_THEMES.find((t) => t.id === id) ?? MUSIC_THEMES[0];
}
