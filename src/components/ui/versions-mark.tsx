/**
 * @file The mark that says something was changed ("Edited", "Changed"),
 * with when on hover: for readers who see the earlier versions a button
 * that opens them in a dialog, for everyone else a word. A request's edited
 * texts and changed time use it (`EditedMark`), and so do a company's
 * changed bundles of reserved hours.
 */
'use client';

import type { ReactNode } from 'react';

import cn from '@/lib/cn';

import Modal from './modal';
import { focusRing } from './styles';
import { useTransientState } from './use-transient-state';

/** Props for {@link VersionsMark}. */
interface VersionsMarkProps {
  /** The mark, e.g. "Edited". */
  mark: string;
  /** When it was last changed, in words, shown on hover, e.g. "Edited 3 Dec 2026, 14:05". */
  when: string;
  /** The dialog's title, e.g. "Earlier versions". */
  title: string;
  /** The dialog's description. */
  description: string;
  /** The earlier versions, rendered; without them, the mark is only a word. */
  versions?: ReactNode;
  /** The dialog's size (see `Modal`): `wide` for versions in Markdown. Defaults to `md`. */
  size?: 'md' | 'wide';
}

/**
 * The mark, with when on hover. With `versions`, it's a button that opens
 * them in a dialog; Escape and the close button return focus to it.
 *
 * @param props - Component props.
 * @param props.mark - The mark.
 * @param props.when - When it was last changed, in words.
 * @param props.title - The dialog's title.
 * @param props.description - The dialog's description.
 * @param props.versions - The earlier versions, rendered.
 * @param props.size - The dialog's size.
 */
export default function VersionsMark({
  mark,
  when,
  title,
  description,
  versions = null,
  size = 'md',
}: VersionsMarkProps) {
  const [open, setOpen] = useTransientState(false);
  if (!versions) {
    return <span title={when}>{mark}</span>;
  }
  return (
    <>
      <button
        type="button"
        title={when}
        onClick={() => setOpen(true)}
        className={cn(
          '-my-0.5 cursor-pointer rounded-sm py-0.5 underline decoration-dotted underline-offset-4 hover:text-foreground',
          focusRing,
        )}
      >
        {mark}
      </button>
      <Modal open={open} onOpenChange={setOpen} title={title} description={description} size={size}>
        {versions}
      </Modal>
    </>
  );
}
