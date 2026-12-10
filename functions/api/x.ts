// Cloudflare Pages Function: Edge-cached multi-source X post & replies proxy
// Route: GET /api/x?id=<tweetId>&user=<optionalScreenName>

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

interface NormalizedComment {
  id: string;
  authorName: string;
  handle: string;
  text: string;
  likes: number;
  createdTimestamp: number;
}

interface NormalizedPost {
  id: string;
  url: string;
  text: string;
  authorName: string;
  handle: string;
  views: number | null;
  likes: number;
  reposts: number;
  replies: number;
  comments: NormalizedComment[];
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanReplyText(raw: string, rootHandle?: string): string {
  let text = decodeHtml(raw || '');
  text = text.replace(/^(?:@[A-Za-z0-9_]+\s+)+/, '').trim();
  if (rootHandle) {
    text = text.replace(new RegExp(`^@${rootHandle}\\b\\s*`, 'i'), '').trim();
  }
  text = text.replace(/https?:\/\/t\.co\/[A-Za-z0-9]+/g, '').trim();
  return text.replace(/\s+/g, ' ').trim();
}

function parseReplies(raw: FxStatusObj[] | null | undefined, rootHandle?: string): NormalizedComment[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: NormalizedComment[] = [];

  for (const r of raw) {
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

async function fetchUpstreamPost(tweetId: string, screenName: string): Promise<NormalizedPost | null> {
  const canonicalUrl = `https://x.com/${screenName || 'i'}/status/${tweetId}`;
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'StarlightMusicBoxEdge/1.0 (+https://cloudflare.com)',
  };

  try {
    const res = await fetch(`https://api.fxtwitter.com/2/conversation/${encodeURIComponent(tweetId)}`, { headers });
    if (res.ok) {
      const data = (await res.json()) as FxResp;
      const st = data.status;
      if (st && st.id) {
        const rootHandle = st.author?.screen_name || screenName || 'x';
        let comments = parseReplies(data.replies, rootHandle);

        const nextCursor = data.cursor?.bottom;
        if (nextCursor && comments.length < 28) {
          try {
            const p2 = await fetch(
              `https://api.fxtwitter.com/2/conversation/${encodeURIComponent(tweetId)}?cursor=${encodeURIComponent(nextCursor)}`,
              { headers }
            );
            if (p2.ok) {
              const d2 = (await p2.json()) as FxResp;
              const seen = new Set(comments.map((c) => c.id));
              for (const item of parseReplies(d2.replies, rootHandle)) {
                if (!seen.has(item.id)) {
                  comments.push(item);
                  seen.add(item.id);
                }
              }
            }
          } catch {
            // Optional page 2
          }
        }

        comments = comments
          .sort((a, b) => b.likes - a.likes || b.text.length - a.text.length)
          .slice(0, 32);

        return {
          id: String(st.id),
          url: st.url || canonicalUrl,
          text: decodeHtml(st.text || '').replace(/\s+/g, ' ').trim(),
          authorName: st.author?.name || rootHandle,
          handle: rootHandle,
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

  const userSeg = screenName || 'i';
  try {
    const res = await fetch(
      `https://api.fxtwitter.com/${encodeURIComponent(userSeg)}/status/${encodeURIComponent(tweetId)}`,
      { headers }
    );
    if (res.ok) {
      const json = (await res.json()) as FxResp;
      const tw = json.tweet;
      if (tw && tw.id) {
        return {
          id: String(tw.id),
          url: tw.url || canonicalUrl,
          text: decodeHtml(tw.text || '').replace(/\s+/g, ' ').trim(),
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
  } catch {
    // Fall through
  }

  try {
    const res = await fetch(
      `https://api.vxtwitter.com/${encodeURIComponent(userSeg)}/status/${encodeURIComponent(tweetId)}`,
      { headers }
    );
    if (res.ok) {
      const vx = (await res.json()) as {
        tweetID?: string;
        tweetURL?: string;
        text?: string;
        user_name?: string;
        user_screen_name?: string;
        likes?: number;
        retweets?: number;
        replies?: number;
      };
      if (vx && vx.tweetID) {
        return {
          id: String(vx.tweetID),
          url: vx.tweetURL || canonicalUrl,
          text: decodeHtml(vx.text || '').replace(/\s+/g, ' ').trim(),
          authorName: vx.user_name || vx.user_screen_name || 'X User',
          handle: vx.user_screen_name || userSeg,
          views: null,
          likes: Number(vx.likes) || 0,
          reposts: Number(vx.retweets) || 0,
          replies: Number(vx.replies) || 0,
          comments: [],
        };
      }
    }
  } catch {
    // Fall through
  }

  return null;
}

export async function onRequestGet(context: {
  request: Request;
  waitUntil: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const url = new URL(context.request.url);
  const rawId = (url.searchParams.get('id') || '').trim();
  const rawUser = (url.searchParams.get('user') || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);

  if (!/^\d{1,22}$/.test(rawId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid tweet id' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const cacheKey = new Request(`${url.origin}/api/x?id=${rawId}`, { method: 'GET' });
  const cache = (caches as unknown as { default?: Cache }).default;
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const post = await fetchUpstreamPost(rawId, rawUser);
  if (!post) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Could not load this X post (private, deleted, or temporarily rate-limited).',
      }),
      {
        status: 404,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=20',
        },
      }
    );
  }

  const response = new Response(
    JSON.stringify({
      ok: true,
      cachedAt: Date.now(),
      post,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, s-maxage=90, max-age=60, stale-while-revalidate=300',
      },
    }
  );

  if (cache) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}
