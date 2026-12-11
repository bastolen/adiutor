/**
 * @file The source of a request's saved replies (decision 0074), for the
 * Saved replies button of its reply and note fields: the list comes from the
 * server each time it opens, and Save as a reply keeps the text as one of the
 * staff member's own.
 */
'use client';

import { useMemo } from 'react';

import type { SavedRepliesSource } from '@/components/ui/markdown/saved-replies-dialog';

import { savedReplyChoicesAction, saveOwnReplyAction } from './saved-reply-actions';

/**
 * Builds the source of a request's saved replies.
 *
 * @param request - The request's number.
 * @param on - Whether the field offers saved replies (the staff who work on requests, not while
 *   signed in as someone).
 * @returns The source, or `undefined` when the field offers none.
 */
export default function useSavedReplies(
  request: number,
  on: boolean,
): SavedRepliesSource | undefined {
  return useMemo(
    () =>
      on
        ? {
            /**
             * Loads the replies, filled in for the request.
             *
             * @returns The replies, or `null` when they couldn't be loaded.
             */
            load: () => savedReplyChoicesAction(String(request)),
            /**
             * Keeps a text as one of the staff member's own replies.
             *
             * @param title - Its title.
             * @param body - Its text.
             * @returns Whether it was kept.
             */
            save: (title: string, body: string) => saveOwnReplyAction(title, body),
          }
        : undefined,
    [request, on],
  );
}
