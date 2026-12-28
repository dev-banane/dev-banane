import { marked, type RendererObject } from 'marked';
import { inlineIcon } from './icons';
import { readThrough } from './content-cache';

const RENDER_VERSION = 2;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const renderer: RendererObject = {
  heading({ tokens, depth }) {
    if (depth < 2 || depth > 4) return false;
    const inner = this.parser.parseInline(tokens);
    const id = slugifyTitle(inner.replace(/<[^>]+>/g, ''));
    return (
      `<h${depth} id="${id}" class="md-heading">` +
      `<a href="#${id}" class="md-anchor" aria-label="Link to this section">#</a>${inner}` +
      `</h${depth}>\n`
    );
  },
  code({ text, lang, escaped }) {
    const language = (lang ?? '').match(/^\S*/)?.[0] ?? '';
    const body = escaped ? text : escapeHtml(text);
    const langClass = language ? ` class="language-${escapeHtml(language)}"` : '';
    return (
      `<figure class="code-block">` +
      `<figcaption class="code-block__bar">` +
      `<span class="code-block__lang">${escapeHtml(language || 'text')}</span>` +
      `<button type="button" class="btn btn--sm code-block__copy">Copy</button>` +
      `</figcaption>` +
      `<pre><code${langClass}>${body}</code></pre>` +
      `</figure>\n`
    );
  },
};

marked.use({ gfm: true, breaks: true, renderer });

const MEDIA_BASE = (
  import.meta.env.PUBLIC_MEDIA_URL ?? 'https://media.devjakob.com'
).replace(/\/$/, '');
const POSTS_PATH = (
  import.meta.env.PUBLIC_POSTS_PATH ?? 'posts'
).replace(/^\/|\/$/g, '');

export type PostMeta = {
  slug: string;
  title: string;
  date: string;
  excerpt: string;
};

export type PostContent = {
  title?: string;
  date?: string;
  html: string;
};

type R2Bucket = {
  list(options?: { prefix?: string; cursor?: string }): Promise<{
    objects: { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
  get(
    key: string,
    options?: { range?: { offset: number; length: number } }
  ): Promise<{ text(): Promise<string> } | null>;
};

export function resolvePostMediaUrl(src: string): string {
  const trimmed = src.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) return trimmed;

  const path = trimmed.replace(/^\.\//, '').replace(/^\//, '');
  if (path.startsWith(`${POSTS_PATH}/`)) return `${MEDIA_BASE}/${path}`;
  return `${MEDIA_BASE}/${POSTS_PATH}/${path}`;
}

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  if (!match) return { meta: {}, body: raw };

  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const value = line
      .slice(colon + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    meta[key] = value;
  }

  return { meta, body: match[2] };
}

function preserveExtraBlankLines(body: string): string {
  return body.replace(/\n\n(\n+)/g, (_match, extra: string) => {
    const spacers = '<p class="md-gap" aria-hidden="true">&nbsp;</p>\n\n'.repeat(extra.length);
    return `\n\n${spacers}`;
  });
}

const FILE_EXTS: Record<string, string> = {
  pdf: 'PDF',
  zip: 'ZIP',
  gz: 'GZ',
  tar: 'TAR',
  docx: 'Word',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
  csv: 'CSV',
  mp4: 'MP4',
  mp3: 'MP3',
  dmg: 'DMG',
  exe: 'EXE',
  apk: 'APK',
};

function enhanceImages(html: string): string {
  return html.replace(/<img([^>]*)\ssrc="([^"]+)"([^>]*)>/gi, (_match, before, src, after) => {
    const resolved = resolvePostMediaUrl(src);
    const attrs = `${before} src="${resolved}"${after}`;
    if (/\bloading=/.test(attrs)) return `<img${attrs}>`;
    return `<img${attrs} loading="lazy" decoding="async">`;
  });
}

function enhanceFileLinks(html: string): string {
  return html.replace(/<a\s([^>]*)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi, (_match, before, href, after, label) => {
    const ext = href.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase() ?? '';
    if (!FILE_EXTS[ext]) return _match;

    const isExternal = /^https?:\/\//i.test(href);
    const extraAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';

    const icon = inlineIcon('download-01', { size: 14, className: 'file-card__dl' });
    return `<a ${before}href="${href}"${after} class="file-card"${extraAttrs}>` +
      `${label}${icon}` +
      `</a>`;
  });
}

function wrapTables(html: string): string {
  return html
    .replace(/<table>/g, '<div class="md-table"><table>')
    .replace(/<\/table>/g, '</table></div>');
}

async function renderMarkdown(body: string): Promise<string> {
  const prepared = preserveExtraBlankLines(body.replace(/^\n+/, ''));
  const html = await marked.parse(prepared);
  return wrapTables(enhanceFileLinks(enhanceImages(html)));
}

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function postKey(filename: string): string {
  const name = filename.replace(/\.md$/i, '');
  return `${POSTS_PATH}/${name}.md`;
}

function postFilenameCandidates(
  slug: string,
  opts?: { title?: string }
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [slug, opts?.title ? slugifyTitle(opts.title) : '']) {
    const name = String(raw ?? '').trim().replace(/\.md$/i, '');
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

function sortPosts(posts: PostMeta[]): PostMeta[] {
  return [...posts].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

const EXCERPT_MAX = 160;

function excerptFromMarkdown(body: string): string {
  const block = body
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .find((part) => part && !/^(!\[|>|#|<|```|\||[-*+]\s|\d+\.\s|---)/.test(part));
  if (!block) return '';

  const text = block
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*`]|__/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let excerpt = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = excerpt ? `${excerpt} ${sentence}` : sentence;
    if (next.length > EXCERPT_MAX) break;
    excerpt = next;
  }
  if (excerpt) return excerpt;
  return `${text.slice(0, EXCERPT_MAX).replace(/[\s,;:.]+\S*$/, '')}…`;
}

function metaFromFrontmatter(slug: string, meta: Record<string, string>, body: string): PostMeta {
  return {
    slug,
    title: meta.title ?? slug,
    date: meta.date ?? '',
    excerpt: excerptFromMarkdown(body),
  };
}

async function postFromRaw(raw: string): Promise<PostContent> {
  const { meta, body } = parseFrontmatter(raw);
  const html = await renderMarkdown(body);
  return { title: meta.title, date: meta.date, html };
}

const FRONTMATTER_PROBE_BYTES = 2048;

function hasCompleteFrontmatter(raw: string): boolean {
  return /^---\r?\n[\s\S]*?\r?\n---\r?\n/.test(raw);
}

async function listPostKeys(bucket: R2Bucket, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;

  do {
    const listed = await bucket.list({ prefix, cursor });
    for (const obj of listed.objects) {
      if (!obj.key.endsWith('.md')) continue;
      const slug = obj.key.slice(prefix.length).replace(/\.md$/i, '');
      if (!slug || slug.includes('/')) continue;
      keys.push(obj.key);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return keys;
}

async function readPostMeta(
  bucket: R2Bucket,
  key: string,
  prefix: string
): Promise<PostMeta | null> {
  const slug = key.slice(prefix.length).replace(/\.md$/i, '');

  let object = await bucket.get(key, {
    range: { offset: 0, length: FRONTMATTER_PROBE_BYTES },
  });
  if (!object) return null;
  let raw = await object.text();

  if (!hasCompleteFrontmatter(raw)) {
    object = await bucket.get(key);
    if (!object) return null;
    raw = await object.text();
  }

  const { meta, body } = parseFrontmatter(raw);
  return metaFromFrontmatter(slug, meta, body);
}

export async function fetchPostList(bucket?: R2Bucket): Promise<PostMeta[]> {
  if (!bucket) return [];

  const prefix = `${POSTS_PATH}/`;

  const posts = await readThrough<PostMeta[]>('posts:list:r2', async () => {
    const keys = await listPostKeys(bucket, prefix);
    const metas = await Promise.all(keys.map((key) => readPostMeta(bucket, key, prefix)));
    return sortPosts(metas.filter((meta): meta is PostMeta => meta !== null));
  }).catch((err) => {
    console.error('[posts] R2 list failed:', err);
    return null;
  });

  return posts ?? [];
}

export async function fetchPost(
  slug: string,
  bucket?: R2Bucket,
  opts?: { title?: string }
): Promise<PostContent | null> {
  if (!bucket) return null;

  const candidates = postFilenameCandidates(slug, opts);
  if (!candidates.length) return null;

  return readThrough<PostContent>(`posts:item:r${RENDER_VERSION}:${candidates.join('|')}`, async () => {
    for (const name of candidates) {
      const object = await bucket.get(postKey(name));
      if (!object) continue;
      return postFromRaw(await object.text());
    }
    return null;
  });
}
