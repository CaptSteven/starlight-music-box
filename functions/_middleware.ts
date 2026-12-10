// Cloudflare Pages Middleware for Starlight Music Box:
// 1) Zero-404 support for path-appended X URLs (/https://x.com/user/status/123)
// 2) Dynamic Twitter Card / Open Graph titles & descriptions for shared X links

interface PagesContext {
  request: Request;
  next: () => Promise<Response>;
  env: { ASSETS?: { fetch: (req: Request) => Promise<Response> } };
}

const CRAWLER_UA_RE =
  /Twitterbot|facebookexternalhit|Discordbot|Slackbot|TelegramBot|LinkedInBot|WhatsApp|iMessage|Applebot/i;

function extractXMatch(url: URL): { screenName: string; tweetId: string; canonical: string } | null {
  const candidates = [
    url.searchParams.get('x') || '',
    url.searchParams.get('url') || '',
    url.searchParams.get('tweet') || '',
    url.searchParams.get('post') || '',
    url.search.length > 1 ? url.search.slice(1) : '',
    url.pathname,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep raw
    }
    const m = decoded.match(
      /(?:(?:https?:\/{1,2})?(?:(?:www|mobile)\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/)?([A-Za-z0-9_]{1,32})\/status(?:es)?\/(\d{1,22})/i
    );
    if (m) {
      return {
        screenName: m[1],
        tweetId: m[2],
        canonical: `https://x.com/${m[1]}/status/${m[2]}`,
      };
    }
  }
  return null;
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.floor(n));
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const path = url.pathname;

  if (
    path.startsWith('/api/') ||
    path.startsWith('/assets/') ||
    /\.(?:js|css|png|jpg|jpeg|svg|ico|webp|woff2?|json|txt|xml)$/i.test(path)
  ) {
    return context.next();
  }

  const xMatch = extractXMatch(url);
  const ua = context.request.headers.get('User-Agent') || '';
  const isPathAppended = path !== '/' && path !== '/index.html' && xMatch !== null;

  if (isPathAppended && !CRAWLER_UA_RE.test(ua)) {
    const dest = new URL('/', url.origin);
    dest.searchParams.set('x', xMatch.canonical);
    const style = url.searchParams.get('style');
    if (style) dest.searchParams.set('style', style);
    return Response.redirect(dest.toString(), 302);
  }

  let res: Response;
  if (isPathAppended && context.env?.ASSETS) {
    res = await context.env.ASSETS.fetch(new Request(`${url.origin}/index.html`));
  } else {
    res = await context.next();
  }

  const contentType = res.headers.get('Content-Type') || '';
  if (!contentType.includes('text/html')) {
    return res;
  }

  const posterUrl = `${url.origin}/poster.png`;
  let dynamicTitle = 'Starlight Music Box · Every X Post Has a Hidden Melody';
  let dynamicDesc =
    'Views paint the starlight, likes engrave the melody, reposts weave the chords, and every real reply chimes on the brass comb.';

  if (xMatch && CRAWLER_UA_RE.test(ua)) {
    try {
      const apiRes = await fetch(
        `${url.origin}/api/x?id=${encodeURIComponent(xMatch.tweetId)}&user=${encodeURIComponent(xMatch.screenName)}`
      );
      if (apiRes.ok) {
        const json = (await apiRes.json()) as {
          ok?: boolean;
          post?: {
            handle?: string;
            views?: number | null;
            likes?: number;
            reposts?: number;
            replies?: number;
          };
        };
        const p = json.post;
        if (json.ok && p) {
          const handle = p.handle || xMatch.screenName;
          const parts: string[] = [];
          if (typeof p.views === 'number' && p.views > 0) parts.push(`${fmtCompact(p.views)} views`);
          if (p.likes) parts.push(`${fmtCompact(p.likes)} likes`);
          if (p.reposts) parts.push(`${fmtCompact(p.reposts)} reposts`);
          if (p.replies) parts.push(`${fmtCompact(p.replies)} replies`);
          dynamicTitle = `@${handle}'s Starlight Music Box ♪`;
          dynamicDesc =
            parts.length > 0
              ? `${parts.join(' · ')} — tap to hear this X thread played live on a 16-tine celestial music box.`
              : dynamicDesc;
        }
      }
    } catch {
      // Keep default metadata
    }
  }

  const Rewriter = (globalThis as unknown as { HTMLRewriter?: new () => {
    on: (selector: string, handlers: { element?: (el: { setAttribute: (k: string, v: string) => void; setInnerContent: (s: string) => void }) => void }) => unknown;
    transform: (r: Response) => Response;
  } }).HTMLRewriter;

  if (!Rewriter) {
    return res;
  }

  const rewriter = new Rewriter();
  rewriter.on('title', {
    element(el) {
      el.setInnerContent(dynamicTitle);
    },
  });
  rewriter.on('meta[property="og:title"], meta[name="twitter:title"]', {
    element(el) {
      el.setAttribute('content', dynamicTitle);
    },
  });
  rewriter.on('meta[property="og:description"], meta[name="twitter:description"], meta[name="description"]', {
    element(el) {
      el.setAttribute('content', dynamicDesc);
    },
  });
  rewriter.on('meta[property="og:image"], meta[name="twitter:image"]', {
    element(el) {
      el.setAttribute('content', posterUrl);
    },
  });

  return rewriter.transform(res);
}
