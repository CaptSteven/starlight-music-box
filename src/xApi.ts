export interface XReplyNote {
  id: string;
  authorName: string;
  handle: string;
  text: string;
  likes: number;
  createdTimestamp: number;
}

export interface XPostMusicSource {
  id: string;
  url: string;
  text: string;
  authorName: string;
  handle: string;
  views: number | null;
  likes: number;
  reposts: number;
  replies: number;
  comments: XReplyNote[];
}

export interface ParsedXTarget {
  tweetId: string;
  screenName?: string;
  canonicalUrl: string;
}

export function parseXTarget(rawInput: string): ParsedXTarget | null {
  if (!rawInput) return null;
  let cleaned = rawInput.trim();
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // keep raw
  }

  const urlMatch = cleaned.match(
    /(?:(?:https?:\/{1,2})?(?:(?:www|mobile)\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/)?([A-Za-z0-9_]{1,32})\/status(?:es)?\/(\d{1,22})/i
  );
  if (urlMatch) {
    const screenName = urlMatch[1];
    const tweetId = urlMatch[2];
    return {
      tweetId,
      screenName: screenName.toLowerCase() === 'i' ? undefined : screenName,
      canonicalUrl: `https://x.com/${screenName}/status/${tweetId}`,
    };
  }

  const statusOnly = cleaned.match(/status(?:es)?\/(\d{1,22})/i);
  if (statusOnly) {
    return {
      tweetId: statusOnly[1],
      canonicalUrl: `https://x.com/i/status/${statusOnly[1]}`,
    };
  }

  if (/^\d{1,22}$/.test(cleaned)) {
    return {
      tweetId: cleaned,
      canonicalUrl: `https://x.com/i/status/${cleaned}`,
    };
  }

  return null;
}

export function extractXTargetFromLocation(loc: Location = window.location): ParsedXTarget | null {
  const params = new URLSearchParams(loc.search);
  for (const key of ['x', 'url', 'tweet', 'post']) {
    const val = params.get(key);
    if (val) {
      const parsed = parseXTarget(val);
      if (parsed) return parsed;
    }
  }

  if (loc.search && loc.search.length > 1) {
    const parsed = parseXTarget(loc.search.slice(1));
    if (parsed) return parsed;
  }

  if (loc.hash && loc.hash.length > 1) {
    const parsed = parseXTarget(loc.hash.slice(1).replace(/^x=/i, ''));
    if (parsed) return parsed;
  }

  if (loc.pathname && /status(?:es)?\/\d+/i.test(loc.pathname)) {
    const parsed = parseXTarget(loc.pathname);
    if (parsed) return parsed;
  }

  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanReplyText(raw: string, rootHandle?: string): string {
  let text = decodeHtmlEntities(raw || '');
  text = text.replace(/^(?:@[A-Za-z0-9_]+\s+)+/, '').trim();
  if (rootHandle) {
    text = text.replace(new RegExp(`^@${rootHandle}\\b\\s*`, 'i'), '').trim();
  }
  text = text.replace(/https?:\/\/t\.co\/[A-Za-z0-9]+/g, '').trim();
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

interface FxStatusObj {
  id?: string;
  url?: string;
  text?: string;
  views?: number | null;
  likes?: number;
  reposts?: number;
  retweets?: number;
  replies?: number;
  created_timestamp?: number;
  author?: {
    name?: string;
    screen_name?: string;
  };
}

interface FxResp {
  status?: FxStatusObj | null;
  tweet?: FxStatusObj | null;
  replies?: FxStatusObj[] | null;
  cursor?: { bottom?: string | null } | null;
}

function parseReplies(rawReplies: FxStatusObj[] | null | undefined, rootHandle?: string): XReplyNote[] {
  if (!Array.isArray(rawReplies)) return [];
  const seen = new Set<string>();
  const out: XReplyNote[] = [];

  for (const r of rawReplies) {
    if (!r || typeof r !== 'object') continue;
    const id = String(r.id || '');
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);

    const text = cleanReplyText(r.text || '', rootHandle);
    if (!text) continue;

    out.push({
      id: id || `reply_${out.length}`,
      authorName: r.author?.name || r.author?.screen_name || 'X User',
      handle: r.author?.screen_name || 'user',
      text,
      likes: Number(r.likes) || 0,
      createdTimestamp: Number(r.created_timestamp) || 0,
    });
  }
  return out;
}

export async function fetchXPostForMusicBox(rawInput: string): Promise<XPostMusicSource> {
  const target = parseXTarget(rawInput);
  if (!target) {
    throw new Error('Please paste a valid X post URL (e.g. https://x.com/user/status/123456).');
  }

  // Preferred on Cloudflare Pages / custom domain: same-origin edge-cached proxy (/api/x)
  if (typeof window !== 'undefined' && !/github\.io$/i.test(window.location.hostname)) {
    try {
      const qs = new URLSearchParams({ id: target.tweetId });
      if (target.screenName) qs.set('user', target.screenName);
      const edgeRes = await fetch(`/api/x?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (edgeRes.ok) {
        const payload = (await edgeRes.json()) as { ok?: boolean; post?: XPostMusicSource };
        if (payload?.ok && payload.post?.id) {
          return payload.post;
        }
      }
    } catch {
      // Fall back to direct public API (e.g. local Vite dev)
    }
  }

  try {
    const convRes = await fetch(
      `https://api.fxtwitter.com/2/conversation/${encodeURIComponent(target.tweetId)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (convRes.ok) {
      const data = (await convRes.json()) as FxResp;
      const st = data.status;
      if (st && st.id) {
        const rootHandle = st.author?.screen_name || target.screenName;
        let comments = parseReplies(data.replies, rootHandle);

        const cursor = data.cursor?.bottom;
        if (cursor && comments.length < 28) {
          try {
            const p2 = await fetch(
              `https://api.fxtwitter.com/2/conversation/${encodeURIComponent(target.tweetId)}?cursor=${encodeURIComponent(cursor)}`,
              { headers: { Accept: 'application/json' } }
            );
            if (p2.ok) {
              const p2Data = (await p2.json()) as FxResp;
              const seen = new Set(comments.map((c) => c.id));
              for (const item of parseReplies(p2Data.replies, rootHandle)) {
                if (!seen.has(item.id)) {
                  comments.push(item);
                  seen.add(item.id);
                }
              }
            }
          } catch {
            // Optional second page
          }
        }

        comments = comments
          .sort((a, b) => b.likes - a.likes || b.text.length - a.text.length)
          .slice(0, 32);

        return {
          id: String(st.id),
          url: st.url || target.canonicalUrl,
          text: decodeHtmlEntities(st.text || '').replace(/\s+/g, ' ').trim(),
          authorName: st.author?.name || rootHandle || 'X User',
          handle: rootHandle || 'x',
          views: typeof st.views === 'number' && Number.isFinite(st.views) ? st.views : null,
          likes: Number(st.likes) || 0,
          reposts: Number(st.reposts ?? st.retweets) || 0,
          replies: Number(st.replies) || comments.length,
          comments,
        };
      }
    }
  } catch {
    // Fall through
  }

  const userSeg = target.screenName || 'i';
  const fallbackRes = await fetch(
    `https://api.fxtwitter.com/${encodeURIComponent(userSeg)}/status/${encodeURIComponent(target.tweetId)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (fallbackRes.ok) {
    const json = (await fallbackRes.json()) as FxResp;
    const tw = json.tweet;
    if (tw && tw.id) {
      return {
        id: String(tw.id),
        url: tw.url || target.canonicalUrl,
        text: decodeHtmlEntities(tw.text || '').replace(/\s+/g, ' ').trim(),
        authorName: tw.author?.name || tw.author?.screen_name || 'X User',
        handle: tw.author?.screen_name || userSeg,
        views: typeof tw.views === 'number' && Number.isFinite(tw.views) ? tw.views : null,
        likes: Number(tw.likes) || 0,
        reposts: Number(tw.retweets ?? tw.reposts) || 0,
        replies: Number(tw.replies) || 0,
        comments: [],
      };
    }
  }

  throw new Error('Could not load this X post (private, deleted, or temporarily rate-limited).');
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.floor(n).toLocaleString('en-US');
}

export const DEMO_MUSIC_POST: XPostMusicSource = {
  id: '2026122500001',
  url: '',
  text: 'Every X post carries a hidden melody — views paint the starlight, likes engrave the tune, reposts weave the chords, and replies sing as notes.',
  authorName: 'Starlight Box',
  handle: 'starlight_box',
  views: 84_200,
  likes: 3_480,
  reposts: 620,
  replies: 128,
  comments: [
    {
      id: 'demo-n1',
      authorName: 'Luna',
      handle: 'luna_keys',
      text: 'This sounds like a tiny Swiss music box floating in outer space ✨',
      likes: 214,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n2',
      authorName: 'Theo',
      handle: 'theo_sound',
      text: 'Spinning the disc backwards plays the replies in reverse — obsessed',
      likes: 162,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n3',
      authorName: 'Aoi',
      handle: 'aoi_nocturne',
      text: 'Sakura Lullaby mode at 2 AM hits completely different 🌸',
      likes: 138,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n4',
      authorName: 'Milo',
      handle: 'milo_builds',
      text: 'Every reply becoming its own chime on the brass comb is pure poetry',
      likes: 96,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n5',
      authorName: 'Clara',
      handle: 'clara_winter',
      text: 'Wishing peace, soft snow, and warm melodies to everyone listening ❄️',
      likes: 84,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n6',
      authorName: 'Sora',
      handle: 'sora_orbit',
      text: 'Drop your X link in the URL to hear what your thread sounds like ✦',
      likes: 67,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n7',
      authorName: 'Nora',
      handle: 'nora_chime',
      text: 'Tap any diamond pin on the starlight disc to pluck a reply note',
      likes: 53,
      createdTimestamp: 0,
    },
    {
      id: 'demo-n8',
      authorName: 'Kai',
      handle: 'kai_celesta',
      text: 'A tiny mechanical keepsake made of internet memories ♪',
      likes: 41,
      createdTimestamp: 0,
    },
  ],
};
