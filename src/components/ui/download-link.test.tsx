/**
 * @file Tests for the download link: a plain link that downloads, with a
 * hidden icon.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import DownloadLink from './download-link';

describe('DownloadLink', () => {
  it('links to the file as a download, named by its text alone', () => {
    render(<DownloadLink href="/admin/reports/hours/bundles">Download every bundle</DownloadLink>);

    const link = screen.getByRole('link', { name: 'Download every bundle' });
    expect(link).toHaveAttribute('href', '/admin/reports/hours/bundles');
    expect(link).toHaveAttribute('download');
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
