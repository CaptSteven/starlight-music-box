import { XPostMusicSource, XReplyNote } from '../xApi';

export type PinKind = 'chord' | 'melody' | 'reply';

export interface DiscPin {
  id: string;
  kind: PinKind;
  /** Angle on the disc in radians [0, 2*PI) */
  angle: number;
  /** Pitch track index 0 (outer bass) .. 15 (inner treble) */
  track: number;
  velocity: number;
  /** Present when kind === 'reply' */
  reply?: XReplyNote;
}

export interface DiscComposition {
  post: XPostMusicSource;
  pins: DiscPin[];
  starfieldDensity: number; // 0..1 driven by views
  melodyCount: number;
  chordCount: number;
  replyPinCount: number;
  reverbRichness: number; // 0..1 driven by reposts
  signatureCode: string; // e.g. "NO. 84A2 · D MAJ9"
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically composes a harmonious 360° Swiss music box disc from an X post:
 * - Views -> starlight sky & disc shimmer density
 * - Likes -> singing stepwise melody pins
 * - Reposts -> warm bass/chord accompaniment pins + stereo reverb bloom
 * - Replies -> radiant diamond hero pins that sing and illuminate each real comment
 */
export function composeFromXPost(post: XPostMusicSource): DiscComposition {
  const seed = hashString(`${post.id}:${post.handle}:${post.text}`);
  const rand = mulberry32(seed);

  const effectiveViews =
    post.views !== null && post.views > 0
      ? post.views
      : Math.max(200, post.likes * 18 + post.reposts * 40 + post.replies * 30);

  const starfieldDensity = Math.min(1, Math.max(0.18, Math.pow(effectiveViews / 50_000, 0.45)));
  const likeDensity = Math.min(1, Math.max(0.22, Math.pow(Math.max(1, post.likes) / 2_000, 0.48)));
  const repostRichness = Math.min(1, Math.max(0.15, Math.pow(Math.max(1, post.reposts) / 400, 0.48)));

  const STEPS = 32; // 8 musical measures of 4 eighth-note pulses around 360°
  const stepAngle = (Math.PI * 2) / STEPS;
  const pins: DiscPin[] = [];
  const occupied = new Set<string>();

  const addPin = (pin: DiscPin) => {
    const key = `${Math.round((pin.angle / stepAngle) * 2)}:${pin.track}`;
    if (occupied.has(key)) return false;
    occupied.add(key);
    pins.push(pin);
    return true;
  };

  // 1. Reposts -> Warm bass & arpeggiated chord foundation (outer tracks 0..5)
  const progressions = [
    [0, 3, 2, 1],
    [0, 2, 4, 3],
    [2, 0, 3, 1],
    [0, 4, 2, 3],
  ];
  const prog = progressions[seed % progressions.length];
  const chordBars = Math.max(4, Math.min(8, Math.round(4 + repostRichness * 4)));

  let chordCount = 0;
  for (let bar = 0; bar < 8; bar++) {
    const rootTrack = prog[Math.floor(bar / 2) % prog.length];
    const barStart = bar * 4;
    // Always lay down gentle downbeat roots on alternating or all bars based on reposts
    if (bar % 2 === 0 || chordBars >= 6) {
      if (
        addPin({
          id: `chord_root_${bar}`,
          kind: 'chord',
          angle: barStart * stepAngle,
          track: rootTrack,
          velocity: 0.68,
        })
      ) {
        chordCount++;
      }
    }
    // Broken arpeggio companion note on beat +2 when reposts grow
    if (repostRichness > 0.32 && (bar % 2 === 1 || repostRichness > 0.62)) {
      const fifthTrack = Math.min(5, rootTrack + 2);
      if (
        addPin({
          id: `chord_arp_${bar}`,
          kind: 'chord',
          angle: (barStart + 2) * stepAngle,
          track: fifthTrack,
          velocity: 0.52,
        })
      ) {
        chordCount++;
      }
    }
  }

  // 2. Likes -> Expressive stepwise melody line (tracks 6..13) with musical phrases & rests
  const targetMelodyPins = Math.round(12 + likeDensity * 18); // 12..30 singing notes
  // Create a 4-bar motif (16 steps) and subtly vary it in the second half (steps 16..31)
  let currentTrack = 7 + (seed % 5);
  const motifSteps: Array<{ step: number; track: number; vel: number }> = [];

  for (let step = 0; step < 16; step++) {
    const isStrong = step % 4 === 0;
    const isPhraseEnd = step === 7 || step === 15;
    // Leave breathing room on phrase ends so the music box feels poetic
    const playProb = isPhraseEnd ? 0.25 : isStrong ? 0.85 : 0.42 + likeDensity * 0.35;
    if (rand() < playProb) {
      const deltaRoll = rand();
      let delta = 0;
      if (deltaRoll < 0.34) delta = 1;
      else if (deltaRoll < 0.68) delta = -1;
      else if (deltaRoll < 0.84) delta = 2;
      else if (deltaRoll < 0.94) delta = -2;
      else delta = rand() < 0.5 ? 3 : -3;

      currentTrack = Math.max(6, Math.min(13, currentTrack + delta));
      motifSteps.push({
        step,
        track: currentTrack,
        vel: isStrong ? 0.78 : 0.56 + rand() * 0.18,
      });
    }
  }

  let melodyCount = 0;
  // First half (bars 1–4)
  for (const note of motifSteps) {
    if (melodyCount >= targetMelodyPins) break;
    if (
      addPin({
        id: `mel_a_${note.step}`,
        kind: 'melody',
        angle: note.step * stepAngle,
        track: note.track,
        velocity: note.vel,
      })
    ) {
      melodyCount++;
    }
  }

  // Second half (bars 5–8): poetic variation of the motif
  for (const note of motifSteps) {
    if (melodyCount >= targetMelodyPins) break;
    const variedTrack = Math.max(
      6,
      Math.min(14, note.track + (rand() < 0.35 ? (rand() < 0.5 ? 1 : -1) : 0))
    );
    if (
      addPin({
        id: `mel_b_${note.step}`,
        kind: 'melody',
        angle: (note.step + 16) * stepAngle,
        track: variedTrack,
        velocity: note.vel * 0.96,
      })
    ) {
      melodyCount++;
    }
  }

  // 3. Replies -> Radiant 4-point diamond Hero Pins (✦) carrying real reply text
  const replyList =
    post.comments.length > 0
      ? post.comments.slice(0, 16)
      : post.text
        ? [
            {
              id: post.id,
              authorName: post.authorName,
              handle: post.handle,
              text: post.text,
              likes: post.likes,
              createdTimestamp: 0,
            },
          ]
        : [];

  let replyPinCount = 0;
  const nReplies = replyList.length;
  for (let i = 0; i < nReplies; i++) {
    const reply = replyList[i];
    // Space real replies evenly around the 360° revolution so each comment gets its own spotlight!
    const angle = ((i + 0.5) / nReplies) * Math.PI * 2;
    const rHash = hashString(`${reply.id}:${reply.text}`);
    // Place reply diamond chimes on crisp luminous mid-high tracks (8..15)
    const track = 8 + (rHash % 8);
    const vel = Math.min(1, 0.78 + Math.min(0.22, Math.sqrt(Math.max(0, reply.likes)) * 0.025));

    pins.push({
      id: `reply_${reply.id}`,
      kind: 'reply',
      angle,
      track,
      velocity: vel,
      reply,
    });
    replyPinCount++;
  }

  // Sort pins cleanly by angle
  pins.sort((a, b) => a.angle - b.angle);

  const hexCode = (seed & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return {
    post,
    pins,
    starfieldDensity,
    melodyCount,
    chordCount,
    replyPinCount,
    reverbRichness: repostRichness,
    signatureCode: `DISC № ${hexCode}`,
  };
}
