import type { GroundingLink } from '../types/shamia';

export interface RawSearchCandidate {
  title: string;
  snippet: string;
  url: string;
  source: 'wikipedia' | 'duckduckgo' | 'news' | 'reference';
}

export interface RankedSearchResult {
  index: number;
  title: string;
  snippet: string;
  url: string;
  source: RawSearchCandidate['source'];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  bull: '•',
  deg: '°',
  times: '×',
  divide: '÷',
  plusmn: '±',
  euro: '€',
  pound: '£',
  yen: '¥',
};

/**
 * Safely strips HTML/XML/script/style markup and decodes named, decimal, and
 * hexadecimal HTML entities using Unicode-safe String.fromCodePoint.
 * Order matters: tags are stripped first, then entities are decoded as plain text
 * so encoded tags like &lt;script&gt; remain inert text and are never executed.
 */
export function decodeAndSanitizeText(raw: string, preserveNewlines = false): string {
  if (!raw) return '';
  const stripped = raw
    .replace(/\r\n/g, '\n')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>/gi, ' ');

  const decoded = stripped.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi,
    (match, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith('#x')) {
        const cp = parseInt(lower.slice(2), 16);
        if (Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff) {
          return String.fromCodePoint(cp);
        }
        return match;
      }
      if (lower.startsWith('#')) {
        const cp = parseInt(lower.slice(1), 10);
        if (Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff) {
          return String.fromCodePoint(cp);
        }
        return match;
      }
      return NAMED_ENTITIES[lower] ?? match;
    }
  );

  if (preserveNewlines) {
    return decoded
      .replace(/[ \t]+/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return decoded.replace(/\s+/g, ' ').trim();
}

function normalizeTitleForDedupe(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SOURCE_PRIORITY: Record<RawSearchCandidate['source'], number> = {
  wikipedia: 3,
  duckduckgo: 2,
  reference: 2,
  news: 1,
};

export function rankAndDedupeSearchResults(
  candidates: RawSearchCandidate[],
  options?: { minBodyChars?: number; maxResults?: number }
): {
  results: RankedSearchResult[];
  citedSummary: string;
  links: GroundingLink[];
} {
  const minBodyChars = options?.minBodyChars ?? 40;
  const maxResults = options?.maxResults ?? 5;

  const cleaned = candidates
    .map((c) => ({
      title: decodeAndSanitizeText(c.title),
      snippet: decodeAndSanitizeText(c.snippet),
      url: c.url.trim(),
      source: c.source,
    }))
    .filter((c) => {
      if (!c.title || !c.url) return false;
      if (!/^https?:\/\//i.test(c.url)) return false;
      if (c.snippet.length < minBodyChars) return false;
      return true;
    })
    .sort((a, b) => SOURCE_PRIORITY[b.source] - SOURCE_PRIORITY[a.source]);

  const seenTitles = new Set<string>();
  const seenUrls = new Set<string>();
  const deduped: RankedSearchResult[] = [];

  for (const item of cleaned) {
    const normTitle = normalizeTitleForDedupe(item.title);
    const normUrl = item.url.replace(/\/+$/, '').toLowerCase();
    if (seenUrls.has(normUrl)) continue;
    if (normTitle && seenTitles.has(normTitle)) continue;
    seenUrls.add(normUrl);
    if (normTitle) seenTitles.add(normTitle);

    deduped.push({
      index: deduped.length + 1,
      title: item.title,
      snippet: item.snippet,
      url: item.url,
      source: item.source,
    });

    if (deduped.length >= maxResults) break;
  }

  const citedSummary = deduped
    .slice(0, 4)
    .map((r) => `${r.snippet} [${r.index}]`)
    .join('\n• ');

  const links: GroundingLink[] = deduped.map((r) => ({
    index: r.index,
    title: r.title,
    uri: r.url,
    source: r.source,
    snippet: r.snippet,
  }));

  return {
    results: deduped,
    citedSummary: citedSummary ? `• ${citedSummary}` : '',
    links,
  };
}
