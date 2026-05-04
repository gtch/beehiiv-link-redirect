import { defineCollection, z } from 'astro:content';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import Papa from 'papaparse';
import { decodeHTML } from 'entities';
import { REMOVE_BHLID, TRACKING_URL_PREFIX } from 'astro:env/server';

function extractLinks(html: string): string[] {
  const links: string[] = [];
  const hrefRegex = /href=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(html)) !== null) {
    let href = match[1];
    if (href.startsWith("mailto:")) continue;
    if (REMOVE_BHLID) {
      try {
        const u = new URL(href);
        if (u.searchParams.has('_bhlid')) {
          u.searchParams.delete('_bhlid');
          href = u.toString();
        }
      } catch {
        // not a valid absolute URL, leave unchanged
      }
    }
    links.push(href);
  }
  return links;
}

function decodeQuotedPrintable(text: string): string {
  const withoutSoftBreaks = text.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  let result = '';
  let i = 0;
  while (i < withoutSoftBreaks.length) {
    if (withoutSoftBreaks[i] === '=' && i + 2 < withoutSoftBreaks.length) {
      const hex = withoutSoftBreaks.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 3;
        continue;
      }
    }
    if (bytes.length > 0) {
      result += Buffer.from(bytes).toString('utf-8');
      bytes.length = 0;
    }
    result += withoutSoftBreaks[i];
    i++;
  }
  if (bytes.length > 0) result += Buffer.from(bytes).toString('utf-8');
  return result;
}

function parseHeaders(headerSection: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const unfolded = headerSection.replace(/\n[ \t]+/g, ' ');
  for (const line of unfolded.split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).toLowerCase();
      if (!headers[key]) headers[key] = line.slice(colon + 1).trim();
    }
  }
  return headers;
}


type HtmlLink = { href: string; text: string };
type MdLink = { url: string; text: string };

function extractHtmlLinksWithText(html: string): HtmlLink[] {
  const links: HtmlLink[] = [];
  const aTagRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)(?:<\/a>|(?=<a\b))/gi;
  let match: RegExpExecArray | null;
  while ((match = aTagRegex.exec(html)) !== null) {
    let href = match[1];
    if (REMOVE_BHLID) {
      try {
        const u = new URL(href);
        if (u.searchParams.has('_bhlid')) { u.searchParams.delete('_bhlid'); href = u.toString(); }
      } catch { /* not a valid absolute URL */ }
    }
    if (href.startsWith("mailto:")) continue;
    const text = normaliseLinkText(match[2].replace(/<[^>]+>/g, ''));
    links.push({ href, text });
  }
  return links;
}

function normaliseLinkText(text: string): string {
  return decodeHTML(text).replace(/\p{P}/gu, '').replace(/\s+/g, ' ').trim();
}

function extractMarkdownLinksWithText(text: string): MdLink[] {
  const links: MdLink[] = [];
  const mdLinkRegex = /(?<!!)\[([^\]]*)\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdLinkRegex.exec(text)) !== null) {
    const href = match[2];
    if (href.startsWith("mailto:")) continue;
    links.push({ text: normaliseLinkText(match[1]), url: href });
  }
  return links;
}

function alignLinks(htmlLinks: HtmlLink[], mdLinks: MdLink[], fallbackLinks?: string[]): [string, string | undefined][] {
  const tuples: [string, string | undefined][] = [];
  let mi = 0;
  for (const html of htmlLinks) {
    if (!html.href.startsWith(TRACKING_URL_PREFIX)) continue;
    if (mi < mdLinks.length && mdLinks[mi].text.trim() === html.text.trim()) {
      tuples.push([html.href, mdLinks[mi].url]);
      mi++;
    } else {
      let fallbackLink = fallbackLinks?.[tuples.length];
      tuples.push([html.href, fallbackLink]);
    }
  }
  // Filter out empty or subscriber-specific URLs because these can't be redirected
  return tuples.filter(tuple =>
    !(tuple[1] === undefined
      || tuple[1].includes("{{subscriber_id}}")
      || tuple[1].includes("%7B%7Bsubscriber_id%7D%7D")
      || tuple[1].includes("{{subscription_id}}")
      || tuple[1].includes("%7B%7Bsubscription_id%7D%7D")
    ));
}

function parseEml(content: string, subjectToLinks?: Map<string, string[]>): { date: Date; subject: string; html_links: string[]; markdown_links: string[]; links: [string, string | undefined][] } {
  const text = content.replace(/\r\n/g, '\n');

  const headerEnd = text.indexOf('\n\n');
  const headers = parseHeaders(text.slice(0, headerEnd));
  const body = text.slice(headerEnd + 2);

  const date = new Date(headers['date'] ?? '');
  const subject = headers['subject'] ?? '';

  const boundaryMatch = (headers['content-type'] ?? '').match(
    /boundary=(?:"([^"]+)"|(\S+))/i
  );
  const boundary = boundaryMatch ? (boundaryMatch[1] ?? boundaryMatch[2]) : null;

  let htmlContent = '';
  let plainContent = '';
  if (boundary) {
    for (const part of body.split(`--${boundary}`)) {
      const partHeaderEnd = part.indexOf('\n\n');
      if (partHeaderEnd < 0) continue;
      const partHeaders = parseHeaders(part.slice(0, partHeaderEnd));
      const ct = partHeaders['content-type'] ?? '';
      const isQP = /quoted-printable/i.test(partHeaders['content-transfer-encoding'] ?? '');
      let partBody = part.slice(partHeaderEnd + 2);
      if (isQP) partBody = decodeQuotedPrintable(partBody);
      if (/text\/html/i.test(ct)) htmlContent = partBody;
      else if (/text\/plain/i.test(ct)) plainContent = partBody;
    }
  }

  const htmlLinksWithText = extractHtmlLinksWithText(htmlContent);
  const mdLinksWithText = extractMarkdownLinksWithText(plainContent);
  return {
    date,
    subject,
    html_links: htmlLinksWithText.map((l) => l.href),
    markdown_links: mdLinksWithText.map((l) => l.url),
    links: alignLinks(htmlLinksWithText, mdLinksWithText, subjectToLinks?.get(subject)),
  };
}

const emails = defineCollection({
  loader: () => {
    const csv = readFileSync(resolve('./src/emails/posts.csv'), 'utf-8');
    const { data } = Papa.parse<Record<string, string>>(csv, {
      header: true,
      skipEmptyLines: true,
    });
    return data.map((row) => ({ id: row.id, ...row, links: extractLinks(row.content_html) }));
  },
  schema: z.object({
    id: z.string().uuid(),
    web_title: z.string(),
    status: z.string(),
    web_audiences: z.string(),
    content_tags: z.string(),
    url: z.string().optional(),
    web_subtitle: z.string(),
    email_subject_line: z.string(),
    email_preview_text: z.string(),
    content_html: z.string(),
    thumbnail_url: z.string(),
    created_at: z.string().transform((s) => new Date(s.replace(' ', 'T') + 'Z')),
    links: z.array(z.string()),
  }),
});

const tracking = defineCollection({
  loader: () => {
    const csv = readFileSync(resolve('./src/emails/posts.csv'), 'utf-8');
    const { data } = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    const subjectToLinks = new Map<string, string[]>();
    const subjectToId = new Map<string, string>();
    for (const row of data) {
      subjectToLinks.set(row.email_subject_line, extractLinks(row.content_html));
      subjectToId.set(row.email_subject_line, row.id);
    }

    const dir = resolve('./src/emails/tracking-email');
    return readdirSync(dir)
      .filter((f) => f.endsWith('.eml'))
      .map((filename) => {
        const id = filename.replace(/\.eml$/, '');
        const { date, subject, html_links, markdown_links, links } = parseEml(
          readFileSync(resolve(dir, filename), 'utf-8'),
          subjectToLinks,
        );
        return { id, date, subject, html_links, markdown_links, links, email_id: subjectToId.get(subject) };
      });
  },
  schema: z.object({
    id: z.string(),
    date: z.coerce.date(),
    subject: z.string(),
    html_links: z.array(z.string()),
    markdown_links: z.array(z.string()),
    links: z.array(z.tuple([z.string(), z.string().optional()])),
    email_id: z.string().optional(),
  }),
});

function idFromTrackingUrl(url: string): string | undefined {
  try {
    const segments = new URL(url).pathname.split('/').filter(Boolean);
    return segments[2] ?? undefined;
  } catch { /* invalid URL */ }
}

const redirects = defineCollection({
  loader: () => {
    const csv = readFileSync(resolve('./src/emails/posts.csv'), 'utf-8');
    const { data } = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    const subjectToLinks = new Map<string, string[]>();
    const subjectToId = new Map<string, string>();
    for (const row of data) {
      subjectToLinks.set(row.email_subject_line, extractLinks(row.content_html));
      subjectToId.set(row.email_subject_line, row.id);
    }

    const dir = resolve('./src/emails/tracking-email');
    const items: Array<{ id: string; tracking_url: string; destination_url: string; email_id: string | undefined }> = [];
    for (const filename of readdirSync(dir).filter((f) => f.endsWith('.eml'))) {
      const { subject, links } = parseEml(readFileSync(resolve(dir, filename), 'utf-8'), subjectToLinks);
      const email_id = subjectToId.get(subject);
      for (const [tracking_url, destination_url] of links) {
        if (!destination_url) continue;
        const rawId = idFromTrackingUrl(tracking_url);
        if (rawId) {
          const id = rawId.slice(0, 255);
          items.push({ id, tracking_url, destination_url, email_id });
        }
      }
    }
    return items;
  },
  schema: z.object({
    id: z.string(),
    tracking_url: z.string(),
    destination_url: z.string(),
    email_id: z.string().optional(),
  }),
});

export const collections = { emails, tracking, redirects };
