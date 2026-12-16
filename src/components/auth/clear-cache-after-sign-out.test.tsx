/**
 * @file Tests for clearing the browser's cache after a sign-out (decision
 * 0087): the sign-in page sends the request once when its tab just signed
 * out, without waiting for it, and never otherwise; a failed request shows
 * nothing.
 */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CLEAR_CACHE_FLAG, CLEAR_CACHE_PATH } from '@/lib/sign-in/clear-cache';

import ClearCacheAfterSignOut, { markCacheToClear } from './clear-cache-after-sign-out';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  window.sessionStorage.clear();
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('ClearCacheAfterSignOut', () => {
  it('sends the request once after a sign-out, and takes the mark', () => {
    markCacheToClear();

    const { container, unmount } = render(<ClearCacheAfterSignOut />);
    unmount();
    render(<ClearCacheAfterSignOut />);

    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(CLEAR_CACHE_PATH, {
      method: 'POST',
      keepalive: true,
    });
    expect(window.sessionStorage.getItem(CLEAR_CACHE_FLAG)).toBeNull();
  });

  it('sends nothing on a sign-in page the tab reached otherwise', () => {
    render(<ClearCacheAfterSignOut />);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets a failed request pass without a word', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    markCacheToClear();

    const { container } = render(<ClearCacheAfterSignOut />);
    await Promise.resolve();

    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
