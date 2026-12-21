/**
 * @file The rows settings are shown in (decision 0083): each names one
 * setting, shows what it's set to now and has the button that changes it,
 * usually a `SettingDialog` or, for a setting that's on or off, a
 * `RowAction`. A page of settings then reads as an overview, and only the
 * setting being changed shows its form.
 */
import type { ReactNode } from 'react';

import cn from '@/lib/cn';

import { readableWidth } from './styles';

/**
 * The divided list of a card's settings, edge to edge: give the `Card`
 * `flush`, so each row brings the card's 24px padding itself.
 *
 * @param props - Component props.
 * @param props.children - The rows, each a {@link SettingRow}.
 */
export function SettingList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-border border-t border-border">{children}</ul>;
}

/**
 * Props for {@link SettingRow}.
 */
interface SettingRowProps {
  /** The setting's name, e.g. "Default time zone". */
  name: string;
  /** A decorative icon before the name, e.g. a provider's logo. */
  icon?: ReactNode;
  /** What it's set to now: text, or a picture, swatches or a badge with their text. */
  value: ReactNode;
  /** A quieter line below the value, e.g. why it can't be changed here. */
  note?: ReactNode;
  /** The buttons that change it, each named for the setting; none for one that's only shown. */
  children?: ReactNode;
}

/**
 * One setting: its name, its value beside it and its buttons on the right.
 * On a phone the buttons stay beside the name and the value goes below them,
 * so a long value keeps the whole width. Beside each other, the name, the value
 * and the buttons share their first line when there's a note below the value,
 * and are centred otherwise. Long values (an address, a folder)
 * wrap anywhere.
 */
export default function SettingRow({
  name,
  icon = null,
  value,
  note = null,
  children = null,
}: SettingRowProps) {
  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-6 py-4 sm:grid-cols-[12rem_minmax(0,1fr)_auto]',
        note && 'sm:items-baseline',
      )}
    >
      <span className="col-start-1 row-start-1 flex items-center gap-2 text-sm font-medium text-foreground">
        {icon}
        <span>{name}</span>
      </span>
      <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 flex-col gap-1 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <div className="text-sm wrap-anywhere text-foreground">{value}</div>
        {note && (
          <div className={cn('text-xs wrap-anywhere text-muted-foreground', readableWidth)}>
            {note}
          </div>
        )}
      </div>
      {children && (
        <div className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-2 sm:col-start-3">
          {children}
        </div>
      )}
    </li>
  );
}
