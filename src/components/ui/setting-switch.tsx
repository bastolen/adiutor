/**
 * @file What the row of a setting that's on or off shows (decision 0083):
 * the badge that says which, and the button that turns it on or off.
 */
import { useTranslations } from 'next-intl';

import type { ActionResult } from '@/lib/action-result';

import Badge from './badge';
import RowAction from './row-action';

/**
 * "On" or "Off", as the value of a `SettingRow`.
 *
 * @param props - Component props.
 * @param props.on - Whether the setting is on.
 */
export function OnOffBadge({ on }: { on: boolean }) {
  const t = useTranslations('common.onOff');
  return <Badge tone={on ? 'success' : 'neutral'}>{on ? t('on') : t('off')}</Badge>;
}

/**
 * Props for {@link SettingSwitch}.
 */
interface SettingSwitchProps {
  /** The setting's name, as its row has it; the button is named with it for screen readers. */
  name: string;
  /** Whether it's on now. */
  on: boolean;
  /** The server action that sets it, given the field `enabled`: `yes` or `no`. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** The question asked before it's turned off, and what that does. */
  turnOff: { title: string; description: string };
  /** Disables the button, e.g. while something else has to be set up first. */
  disabled?: boolean;
}

/**
 * "Turn on" or "Turn off": turning off asks first, since people lose
 * something they use. It sends what the setting should become rather than
 * "the other one", so a page that's behind never turns it the wrong way.
 */
export default function SettingSwitch({
  name,
  on,
  action,
  turnOff,
  disabled = false,
}: SettingSwitchProps) {
  const t = useTranslations('common.onOff');
  return (
    <RowAction
      action={action}
      fields={{ enabled: on ? 'no' : 'yes' }}
      label={on ? t('turnOff') : t('turnOn')}
      ariaLabel={on ? t('turnOffNamed', { name }) : t('turnOnNamed', { name })}
      confirm={on ? turnOff : undefined}
      disabled={disabled}
    />
  );
}
