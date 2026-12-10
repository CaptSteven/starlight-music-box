import { MusicBoxSynth } from './audio/MusicBoxSynth';
import { composeFromXPost, DiscComposition } from './music/composer';
import { MusicBoxCanvas } from './scene/MusicBoxCanvas';
import { getThemeById, MUSIC_THEMES, MusicBoxTheme } from './themes';
import {
  DEMO_MUSIC_POST,
  extractXTargetFromLocation,
  fetchXPostForMusicBox,
  formatCompact,
  XPostMusicSource,
  XReplyNote,
} from './xApi';

const STORAGE_KEY_THEME = 'starlight_music_box_theme_v1';
const PUBLIC_BASE_URL = 'https://captsteven.github.io/starlight-music-box/';
const SAMPLE_REAL_X_POST = 'https://x.com/jack/status/20';

const TEMPO_PRESETS = [
  { mult: 0.72, label: '0.7×' },
  { mult: 1.0, label: '1.0×' },
  { mult: 1.42, label: '1.4×' },
] as const;

const params = new URLSearchParams(window.location.search);
const paramStyle = params.get('style');
const initialXTarget = extractXTargetFromLocation(window.location);

let currentTheme: MusicBoxTheme = getThemeById(paramStyle ?? localStorage.getItem(STORAGE_KEY_THEME));
let currentPost: XPostMusicSource = { ...DEMO_MUSIC_POST, comments: [...DEMO_MUSIC_POST.comments] };
let currentComp: DiscComposition = composeFromXPost(currentPost);
let isLiveXPost = false;
let tempoIndex = 1;
let panelOpen = false;
let pureMode = false;
let lyricTimerId: number | null = null;

// DOM refs
const stageEl = document.getElementById('stage')!;
const themeTagEl = document.getElementById('theme-tag')!;
const metaCodeEl = document.getElementById('meta-code')!;
const metaScaleEl = document.getElementById('meta-scale')!;
const metaSourceEl = document.getElementById('meta-source')!;
const gestureHintEl = document.getElementById('gesture-hint')!;
const soundPromptBtn = document.getElementById('sound-prompt') as HTMLButtonElement;

const lyricCardEl = document.getElementById('lyric-card')!;
const lyricTextEl = document.getElementById('lyric-text')!;
const lyricAuthorEl = document.getElementById('lyric-author')!;
const lyricLikesEl = document.getElementById('lyric-likes')!;

const swatchesEl = document.getElementById('theme-swatches')!;
const btnPanel = document.getElementById('btn-panel') as HTMLButtonElement;
const dockHandleEl = document.getElementById('dock-handle')!;
const dockCountEl = document.getElementById('dock-count')!;
const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const iconPlay = document.getElementById('icon-play')!;
const iconPause = document.getElementById('icon-pause')!;
const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
const iconVolOn = document.getElementById('icon-vol-on')!;
const iconVolOff = document.getElementById('icon-vol-off')!;
const btnTempo = document.getElementById('btn-tempo') as HTMLButtonElement;
const btnHideUi = document.getElementById('btn-hide-ui') as HTMLButtonElement;
const btnRestoreUi = document.getElementById('btn-restore-ui') as HTMLButtonElement;

const musicPanel = document.getElementById('music-panel')!;
const boundPostLabel = document.getElementById('bound-post-label')!;
const btnClosePanel = document.getElementById('btn-close-panel') as HTMLButtonElement;
const xForm = document.getElementById('x-form') as HTMLFormElement;
const xInput = document.getElementById('x-input') as HTMLInputElement;
const btnXSync = document.getElementById('btn-x-sync') as HTMLButtonElement;
const xStatus = document.getElementById('x-status')!;
const noteForm = document.getElementById('note-form') as HTMLFormElement;
const noteInput = document.getElementById('note-input') as HTMLInputElement;
const btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement;
const btnShareX = document.getElementById('btn-share-x') as HTMLButtonElement;
const btnTryLive = document.getElementById('btn-try-live') as HTMLButtonElement;

const valViewsEl = document.getElementById('val-views')!;
const valLikesEl = document.getElementById('val-likes')!;
const valRepostsEl = document.getElementById('val-reposts')!;
const valRepliesEl = document.getElementById('val-replies')!;

// Initialize synth & celestial canvas
const synth = new MusicBoxSynth(currentTheme);
synth.setRepostShimmer(currentComp.reverbRichness);

function updateSoundIcons(): void {
  const audible = synth.isUnlocked() && !synth.isMuted();
  iconVolOn.toggleAttribute('hidden', !audible);
  iconVolOff.toggleAttribute('hidden', audible);
  btnSound.classList.toggle('is-active', audible);
  btnSound.setAttribute('aria-pressed', String(audible));
  soundPromptBtn.classList.toggle('is-hidden', synth.isUnlocked());
}

function updatePlayIcons(): void {
  const playing = boxCanvas.isPlaying();
  iconPlay.toggleAttribute('hidden', playing);
  iconPause.toggleAttribute('hidden', !playing);
  btnPlay.classList.toggle('is-active', playing);
  btnPlay.setAttribute('aria-pressed', String(playing));
}

async function ensureAudioUnlocked(withSweep = true): Promise<void> {
  if (synth.isUnlocked()) {
    updateSoundIcons();
    return;
  }
  const ok = await synth.unlock();
  updateSoundIcons();
  if (ok && withSweep) {
    synth.playWelcomeSweep();
  }
}

function showReplyLyric(reply: XReplyNote): void {
  if (lyricTimerId !== null) {
    window.clearTimeout(lyricTimerId);
  }
  lyricCardEl.classList.add('is-swapping');
  lyricTimerId = window.setTimeout(() => {
    lyricTextEl.textContent = `"${reply.text}"`;
    lyricAuthorEl.textContent = `${reply.authorName} · @${reply.handle}`;
    lyricLikesEl.textContent = reply.likes > 0 ? `♥ ${formatCompact(reply.likes)}` : '✧ Chime';
    lyricCardEl.classList.remove('is-swapping');
    lyricCardEl.classList.add('is-pulse');
    window.setTimeout(() => lyricCardEl.classList.remove('is-pulse'), 650);
  }, 150);
}

const boxCanvas = new MusicBoxCanvas(stageEl, synth, currentTheme, currentComp, {
  onReplyPlucked: (reply) => showReplyLyric(reply),
  onUserGesture: () => {
    gestureHintEl.classList.add('is-faded');
    if (!synth.isUnlocked()) {
      void ensureAudioUnlocked(false);
    }
    if (panelOpen) {
      setPanelOpen(false);
    }
  },
  onCenterClick: () => {
    if (!synth.isUnlocked()) {
      void ensureAudioUnlocked(true);
      boxCanvas.setPlaying(true);
    } else {
      boxCanvas.setPlaying(!boxCanvas.isPlaying());
    }
    updatePlayIcons();
  },
});

function applyTheme(theme: MusicBoxTheme): void {
  currentTheme = theme;
  localStorage.setItem(STORAGE_KEY_THEME, theme.id);
  document.documentElement.style.setProperty('--accent', theme.accent);
  document.documentElement.style.setProperty('--accent-soft', theme.accentSoft);
  themeTagEl.textContent = theme.name;
  metaScaleEl.textContent = theme.scaleLabel;

  synth.setTheme(theme);
  boxCanvas.setTheme(theme);

  for (const el of Array.from(swatchesEl.querySelectorAll<HTMLButtonElement>('.swatch-btn'))) {
    const active = el.dataset.themeId === theme.id;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-checked', String(active));
  }
}

function renderSwatches(): void {
  swatchesEl.innerHTML = '';
  for (const theme of MUSIC_THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn';
    btn.dataset.themeId = theme.id;
    btn.dataset.name = theme.name;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', `${theme.name} theme`);
    btn.setAttribute('aria-checked', String(theme.id === currentTheme.id));
    btn.style.background = `linear-gradient(135deg, ${theme.swatch[0]}, ${theme.swatch[1]})`;
    btn.style.setProperty('--swatch-glow', theme.accent);
    if (theme.id === currentTheme.id) btn.classList.add('is-active');
    btn.addEventListener('click', () => {
      void ensureAudioUnlocked(false);
      applyTheme(theme);
      // Play a tiny resonant chord preview in the new musical scale!
      if (synth.isUnlocked()) {
        synth.pluck(4, 0.5, false);
        window.setTimeout(() => synth.pluck(8, 0.55, false), 80);
        window.setTimeout(() => synth.pluck(12, 0.62, true), 160);
      }
    });
    swatchesEl.appendChild(btn);
  }
}

function applyComposition(post: XPostMusicSource, resetAngle = false): void {
  currentPost = post;
  currentComp = composeFromXPost(post);
  synth.setRepostShimmer(currentComp.reverbRichness);
  boxCanvas.setComposition(currentComp, resetAngle);

  metaCodeEl.textContent = currentComp.signatureCode;
  valViewsEl.textContent =
    post.views !== null && post.views > 0 ? formatCompact(post.views) : 'Classic';
  valLikesEl.textContent = formatCompact(post.likes);
  valRepostsEl.textContent = formatCompact(post.reposts);
  valRepliesEl.textContent = formatCompact(post.replies);

  const chimeLabel = `${currentComp.replyPinCount} ${currentComp.replyPinCount === 1 ? 'chime' : 'chimes'}`;
  dockCountEl.textContent = chimeLabel;

  if (isLiveXPost) {
    dockHandleEl.textContent = `@${post.handle}`;
    const viewStr = post.views !== null ? `${formatCompact(post.views)} views · ` : '';
    metaSourceEl.textContent = `X @${post.handle} · ${viewStr}${formatCompact(post.likes)} likes · ${chimeLabel}`;
    boundPostLabel.textContent = `Playing @${post.handle}: "${post.text.slice(0, 44)}${post.text.length > 44 ? '…' : ''}"`;
  } else {
    dockHandleEl.textContent = 'Sync X Post';
    metaSourceEl.textContent = 'Append any X post URL · Every thread plays its own melody';
    boundPostLabel.textContent = 'Append any X link to the URL, or paste a post below';
  }

  if (post.comments.length > 0) {
    showReplyLyric(post.comments[0]);
  }
}

function setPanelOpen(open: boolean): void {
  panelOpen = open;
  musicPanel.hidden = !open;
  document.body.classList.toggle('panel-open', open);
  btnPanel.setAttribute('aria-expanded', String(open));
  if (open) {
    gestureHintEl.classList.add('is-faded');
  }
}

function setPureMode(enabled: boolean): void {
  pureMode = enabled;
  document.body.classList.toggle('is-pure', enabled);
  btnRestoreUi.hidden = !enabled;
  if (enabled) setPanelOpen(false);
}

function getShareableUrl(): string {
  const originBase =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? PUBLIC_BASE_URL
      : `${window.location.origin}${window.location.pathname}`;
  const cleanBase = originBase.endsWith('/') ? originBase : originBase.replace(/index\.html$/, '');

  const q = new URLSearchParams();
  if (isLiveXPost && currentPost.url) {
    q.set('x', currentPost.url);
  }
  if (currentTheme.id !== MUSIC_THEMES[0].id) {
    q.set('style', currentTheme.id);
  }
  const qs = q.toString();
  return qs ? `${cleanBase}?${qs}` : cleanBase;
}

async function syncXPost(rawInput: string): Promise<void> {
  xStatus.className = 'status-msg';
  xStatus.textContent = 'Engraving melody & replies from X…';
  btnXSync.disabled = true;

  try {
    const post = await fetchXPostForMusicBox(rawInput);
    isLiveXPost = true;
    xInput.value = post.url;
    applyComposition(post, true);

    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('x', post.url);
      nextUrl.hash = '';
      window.history.replaceState(null, '', nextUrl.toString());
    } catch {
      // ignore
    }

    xStatus.className = 'status-msg is-ok';
    xStatus.textContent = `Engraved @${post.handle} · ${currentComp.melodyCount} melody pins · ${currentComp.replyPinCount} reply chimes`;

    if (synth.isUnlocked()) {
      synth.playWelcomeSweep();
    }
  } catch (err) {
    xStatus.className = 'status-msg is-error';
    xStatus.textContent = err instanceof Error ? err.message : 'Failed to load this X post.';
  } finally {
    btnXSync.disabled = false;
  }
}

// Wire controls
soundPromptBtn.addEventListener('click', () => {
  void ensureAudioUnlocked(true);
});

btnPanel.addEventListener('click', () => setPanelOpen(!panelOpen));
btnClosePanel.addEventListener('click', () => setPanelOpen(false));

btnPlay.addEventListener('click', () => {
  if (!synth.isUnlocked()) {
    void ensureAudioUnlocked(true);
    boxCanvas.setPlaying(true);
  } else {
    boxCanvas.setPlaying(!boxCanvas.isPlaying());
  }
  updatePlayIcons();
});

btnSound.addEventListener('click', async () => {
  if (!synth.isUnlocked()) {
    synth.setMuted(false);
    await ensureAudioUnlocked(true);
  } else {
    synth.setMuted(!synth.isMuted());
    updateSoundIcons();
  }
});

btnTempo.addEventListener('click', () => {
  tempoIndex = (tempoIndex + 1) % TEMPO_PRESETS.length;
  const preset = TEMPO_PRESETS[tempoIndex];
  boxCanvas.setTempoMultiplier(preset.mult);
  btnTempo.textContent = preset.label;
});

btnHideUi.addEventListener('click', () => setPureMode(true));
btnRestoreUi.addEventListener('click', () => setPureMode(false));

xForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void ensureAudioUnlocked(false);
  void syncXPost(xInput.value);
});

noteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = noteInput.value.trim();
  if (!text) return;

  void ensureAudioUnlocked(false);
  const newNote: XReplyNote = {
    id: `pin_${Date.now()}`,
    authorName: 'Your Note',
    handle: 'you',
    text,
    likes: 1,
    createdTimestamp: Math.floor(Date.now() / 1000),
  };

  const updatedPost: XPostMusicSource = {
    ...currentPost,
    replies: currentPost.replies + 1,
    comments: [newNote, ...currentPost.comments].slice(0, 16),
  };
  applyComposition(updatedPost, false);

  const createdPin = currentComp.pins.find((p) => p.reply?.id === newNote.id);
  if (createdPin) {
    boxCanvas.pluckPinNow(createdPin);
  }

  noteInput.value = '';
  xStatus.className = 'status-msg is-ok';
  xStatus.textContent = `"${text.slice(0, 26)}" engraved onto the starlight disc ✧`;
});

btnCopyLink.addEventListener('click', async () => {
  const url = getShareableUrl();
  try {
    await navigator.clipboard.writeText(url);
    xStatus.className = 'status-msg is-ok';
    xStatus.textContent = `Copied: ${url}`;
  } catch {
    xStatus.className = 'status-msg is-ok';
    xStatus.textContent = url;
  }
});

btnShareX.addEventListener('click', () => {
  const url = getShareableUrl();
  const text = isLiveXPost
    ? `Turned @${currentPost.handle}'s X post into a celestial music box — every like is a note and every reply chimes on the brass comb ✦♪`
    : `Built a celestial music box for X — append any X post URL to hear its views, likes, reposts & replies played as a melody ✦♪`;
  window.open(
    `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
    '_blank',
    'noopener,noreferrer'
  );
});

btnTryLive.addEventListener('click', () => {
  void ensureAudioUnlocked(false);
  xInput.value = SAMPLE_REAL_X_POST;
  void syncXPost(SAMPLE_REAL_X_POST);
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (e.key === ' ') {
    e.preventDefault();
    btnPlay.click();
  } else if (e.key === 'm' || e.key === 'M') {
    btnSound.click();
  } else if (e.key === 'h' || e.key === 'H') {
    setPureMode(!pureMode);
  } else if (e.key === 'Escape' && panelOpen) {
    setPanelOpen(false);
  } else if (e.key >= '1' && e.key <= String(MUSIC_THEMES.length)) {
    applyTheme(MUSIC_THEMES[Number(e.key) - 1]);
  }
});

window.setTimeout(() => gestureHintEl.classList.add('is-faded'), 10000);

// Initial render
renderSwatches();
applyTheme(currentTheme);
applyComposition(currentPost, false);
updatePlayIcons();
updateSoundIcons();

if (initialXTarget) {
  xInput.value = initialXTarget.canonicalUrl;
  void syncXPost(initialXTarget.canonicalUrl);
}
