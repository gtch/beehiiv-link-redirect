import { defineCollection, z } from 'astro:content';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Papa from 'papaparse';

const emails = defineCollection({
  loader: () => {
    const csv = readFileSync(resolve('./src/emails/posts.csv'), 'utf-8');
    const { data } = Papa.parse<Record<string, string>>(csv, {
      header: true,
      skipEmptyLines: true,
    });
    return data.map((row) => ({ id: row.id, ...row }));
  },
  schema: z.object({
    id: z.string().uuid(),
    web_title: z.string(),
    status: z.string(),
    web_audiences: z.string(),
    content_tags: z.string(),
    url: z.string().url(),
    web_subtitle: z.string(),
    email_subject_line: z.string(),
    email_preview_text: z.string(),
    content_html: z.string(),
    thumbnail_url: z.string(),
    created_at: z.coerce.date(),
  }),
});

export const collections = { emails };
