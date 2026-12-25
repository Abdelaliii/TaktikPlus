export interface WikipediaClubExtract {
  title: string;
  url: string;
  extract: string;
}

const WIKIPEDIA_REST_SUMMARY_BASE = 'https://de.wikipedia.org/api/rest_v1/page/summary';
const WIKIPEDIA_API_BASE = 'https://de.wikipedia.org/w/api.php';
const WIKIPEDIA_USER_AGENT =
  'TaktikPuls/1.1 (https://taktikpuls.app; coaching@taktikpuls.app)';

const SOCCER_RELEVANCE_RE =
  /fußball|fussball|bundesliga|regionalliga|oberliga|verbandsliga|landesliga|bezirksliga|kreisliga|sportverein|sv |fc |sc |sg |tsg |vfl |vfb |tsv |spvgg|borussia|eintracht|fortuna|alemannia|rot-weiß|rot-weiss|kickers|stürmer|stadion|trainer|liga|verein/i;

function toWikiSlug(title: string): string {
  return encodeURIComponent(title.trim().replace(/\s+/g, '_'));
}

async function fetchRestSummary(
  pageTitle: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<WikipediaClubExtract | null> {
  const cleanTitle = pageTitle.trim();
  if (!cleanTitle) return null;

  const resp = await fetchImpl(`${WIKIPEDIA_REST_SUMMARY_BASE}/${toWikiSlug(cleanTitle)}`, {
    method: 'GET',
    headers: {
      'User-Agent': WIKIPEDIA_USER_AGENT,
      Accept: 'application/json',
    },
    signal,
  });

  if (!resp.ok) return null;
  const json = (await resp.json()) as {
    type?: string;
    title?: string;
    description?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  };

  if (json.type === 'disambiguation' || typeof json.title !== 'string') {
    return null;
  }

  const extract = typeof json.extract === 'string' ? json.extract.trim() : '';
  const description = typeof json.description === 'string' ? json.description.trim() : '';
  const combined = description && !extract.includes(description)
    ? `${description}. ${extract}`.trim()
    : extract;

  if (!combined) return null;

  const rawUrl =
    typeof json.content_urls?.desktop?.page === 'string' &&
    json.content_urls.desktop.page.startsWith('https://de.wikipedia.org/')
      ? json.content_urls.desktop.page
      : `https://de.wikipedia.org/wiki/${toWikiSlug(json.title)}`;

  return {
    title: `Wikipedia: ${json.title}`,
    url: rawUrl,
    extract: combined.slice(0, 1800),
  };
}

async function queryOpenSearchTitles(
  term: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<string[]> {
  const params = new URLSearchParams({
    action: 'opensearch',
    search: term,
    limit: '4',
    namespace: '0',
    format: 'json',
  });

  const resp = await fetchImpl(`${WIKIPEDIA_API_BASE}?${params.toString()}`, {
    method: 'GET',
    headers: {
      'User-Agent': WIKIPEDIA_USER_AGENT,
      Accept: 'application/json',
    },
    signal,
  });

  if (!resp.ok) return [];
  const json = (await resp.json()) as unknown;
  if (!Array.isArray(json) || !Array.isArray(json[1])) return [];

  return (json[1] as unknown[]).filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
}

/**
 * Queries German Wikipedia via the lightweight REST summary endpoint (with OpenSearch fallback),
 * using a Wikimedia-compliant User-Agent to avoid 429 rate-limit blocks on search endpoints.
 * Strictly pinned to https://de.wikipedia.org.
 */
export async function searchGermanWikipediaClub(
  clubQuery: string,
  leagueHint?: string,
  fetchImpl: typeof fetch = fetch
): Promise<WikipediaClubExtract[]> {
  const cleanQuery = clubQuery.trim().slice(0, 120);
  const cleanLeague = (leagueHint ?? '').trim().slice(0, 80);
  if (cleanQuery.length < 2) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const results: WikipediaClubExtract[] = [];
    const seenUrls = new Set<string>();

    const pushIfNew = (item: WikipediaClubExtract | null) => {
      if (!item || seenUrls.has(item.url)) return;
      seenUrls.add(item.url);
      results.push(item);
    };

    // 1. Direct REST summary lookup for exact club title (1 single fast call)
    const directHit = await fetchRestSummary(cleanQuery, fetchImpl, controller.signal);
    if (directHit && (SOCCER_RELEVANCE_RE.test(directHit.extract) || SOCCER_RELEVANCE_RE.test(directHit.title))) {
      pushIfNew(directHit);
    }

    // 2. If direct title missed or wasn't a club article, resolve via lightweight OpenSearch
    if (results.length === 0) {
      const candidates = await queryOpenSearchTitles(cleanQuery, fetchImpl, controller.signal);
      // Prefer club / soccer titles, skip women/basketball/handball unless requested
      const prefersWomen = /frauen|damen|juniorinnen/i.test(`${cleanQuery} ${cleanLeague}`);
      const ranked = [...candidates].sort((a, b) => {
        const score = (title: string) => {
          let s = 0;
          if (title.toLowerCase() === cleanQuery.toLowerCase()) s += 10;
          if (/fußball/i.test(title)) s += 5;
          if (!prefersWomen && /\(frauen|\(basketball|\(handball|\(eishockey|\(volleyball/i.test(title)) s -= 6;
          return s;
        };
        return score(b) - score(a);
      });

      for (const title of ranked.slice(0, 2)) {
        const hit = await fetchRestSummary(title, fetchImpl, controller.signal);
        if (hit && SOCCER_RELEVANCE_RE.test(`${hit.title} ${hit.extract}`)) {
          pushIfNew(hit);
          if (results.length >= 2) break;
        }
      }
    }

    // 3. Optional league context article via REST summary only when the club itself was found
    if (cleanLeague && results.length === 1) {
      const leagueHit = await fetchRestSummary(cleanLeague, fetchImpl, controller.signal);
      if (leagueHit && SOCCER_RELEVANCE_RE.test(`${leagueHit.title} ${leagueHit.extract}`)) {
        pushIfNew(leagueHit);
      }
    }

    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
