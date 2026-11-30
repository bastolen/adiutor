/**
 * @file The guide's content: every page under `src/content/docs/`, in Markdown or MDX, with
 * Starlight's front matter (title, description, sidebar order).
 * @see https://starlight.astro.build/guides/pages/
 */
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';

/** The guide's pages. */
export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
