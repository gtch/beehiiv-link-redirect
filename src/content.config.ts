import { defineCollection, z } from 'astro:content';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Papa from 'papaparse';
import { EMAIL_ID_START, REMOVE_BHLID } from 'astro:env/server';

const emails = defineCollection({
  loader: () => {
    const csv = readFileSync(resolve('./src/emails/posts.csv'), 'utf-8');
    const { data } = Papa.parse<Record<string, string>>(csv, {
      header: true,
      skipEmptyLines: true,
    });
    return data.map((row, index) => {
      const links: string[] = [];
      const hrefRegex = /href=["']([^"']+)["']/gi;
      let match: RegExpExecArray | null;
      while ((match = hrefRegex.exec(row.content_html)) !== null) {
        let href = match[1];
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
      const email_id = (EMAIL_ID_START - index).toString(36);
      return { id: row.id, ...row, links, email_id };
    });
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
    created_at: z.coerce.date(),
    links: z.array(z.string()),
    email_id: z.string(),
  }),
});

export const collections = { emails };
