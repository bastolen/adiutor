/**
 * @file Tests for the start of a project's description in its Settings row.
 */
import { describe, expect, it } from 'vitest';

import descriptionPreview, { PREVIEW_LENGTH } from './description-preview';

describe('descriptionPreview', () => {
  it('shows the words without their Markdown, blocks apart', () => {
    expect(
      descriptionPreview(
        '## Goals\n\nRebuild the **site** in two phases.\n\n- Design\n- Build with `pnpm`',
        'markdown',
      ),
    ).toBe('Goals Rebuild the site in two phases. Design Build with pnpm');
  });

  it('never shows an address, only a link’s text and an image’s description', () => {
    expect(
      descriptionPreview(
        'See [the plan](https://adiutor.dev/plan) and ![the logo](logo.png).',
        'markdown',
      ),
    ).toBe('See the plan and the logo.');
  });

  it('is empty for an empty description', () => {
    expect(descriptionPreview('', 'markdown')).toBe('');
    expect(descriptionPreview('  \n\n ', 'markdown')).toBe('');
  });

  it('cuts a long description at a word, with "…"', () => {
    const preview = descriptionPreview('word '.repeat(100), 'markdown');
    expect(preview.length).toBeLessThanOrEqual(PREVIEW_LENGTH + 1);
    expect(preview).toMatch(/word…$/);
  });

  it('takes a plain text as it was written, without reading Markdown in it', () => {
    expect(descriptionPreview('Keep **these**\n  stars', 'plain')).toBe('Keep **these** stars');
  });
});
