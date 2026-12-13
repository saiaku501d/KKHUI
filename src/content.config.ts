// System pages written as Markdown (src/content/pages/<name>.md → /<name>/): the edit guide, the list of what is
// collected automatically and the like. Editing the raw file is enough; `npm run dev` shows the change at once.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const pages = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/pages' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    /** Short hints next to the fields of the suggestion form, with the section of the page that says more. */
    fieldHints: z.record(z.string(), z.object({ hint: z.string(), anchor: z.string().optional() })).optional(),
    /** The same for the form of a developer. */
    developerFieldHints: z.record(z.string(), z.object({ hint: z.string(), anchor: z.string().optional() })).optional(),
  }),
});

export const collections = { pages };
