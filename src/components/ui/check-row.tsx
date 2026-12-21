/**
 * @file A row that says how one part of something is, such as the mail
 * server on the setup's server check: a `SettingRow` with a badge as its
 * value and what that means under it.
 */
import type { ReactNode } from 'react';

import Badge, { type BadgeTone } from './badge';
import SettingRow from './setting-row';

/** How a part can be: as it should, to look at, or not there yet. */
export type CheckRowStatus = 'fine' | 'attention' | 'notSetUp';

/** The badge's colour, per status. */
const TONES: Record<CheckRowStatus, BadgeTone> = {
  fine: 'success',
  attention: 'warning',
  notSetUp: 'neutral',
};

/** Props for {@link CheckRow}. */
interface CheckRowProps {
  /** What's checked, e.g. "Mail server". */
  name: string;
  /** How it is, for the badge's colour. */
  status: CheckRowStatus;
  /** How it is, in words, e.g. "Needs attention". */
  statusLabel: string;
  /** What that means and what to do, with a link to read more. */
  note: ReactNode;
  /** At most one button, e.g. to set it up. */
  children?: ReactNode;
}

/** One checked part, for a {@link SettingList}. */
export default function CheckRow({
  name,
  status,
  statusLabel,
  note,
  children = null,
}: CheckRowProps) {
  return (
    <SettingRow name={name} value={<Badge tone={TONES[status]}>{statusLabel}</Badge>} note={note}>
      {children}
    </SettingRow>
  );
}
