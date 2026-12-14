/**
 * @file The card with a webhook's details, on its page: whether it's on,
 * where it sends and what, and its signing secret, as rows with the buttons
 * that change them (decision 0083), and a notice above it when Adiutor turned
 * the webhook off by itself. Its text comes from `admin.settings.webhooks`
 * (the dialogs' through `ClientMessages`).
 */
import { useLocale, useTranslations } from 'next-intl';

import Alert from '@/components/ui/alert';
import Card from '@/components/ui/card';
import RelativeTime from '@/components/ui/relative-time';
import RowAction from '@/components/ui/row-action';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { formatDateTime } from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import type { WebhookEvent } from '@/lib/webhooks';
import type { WebhookView } from '@/server/webhooks';

import { setWebhookOnAction } from '../actions';
import { WebhookStateBadge } from '../webhook-badges';
import type { WebhookTypeChoice } from '../webhook-fields';
import EditWebhookDialog from './edit-webhook-dialog';
import RenewSecretDialog from './renew-secret-dialog';

/** Props for {@link WebhookDetailsCard}. */
interface WebhookDetailsCardProps {
  /** The webhook. */
  webhook: WebhookView;
  /** The request types, in order, for the names of its types and the edit dialog. */
  types: readonly WebhookTypeChoice[];
  /** The events the edit dialog offers, in order (`listWebhookEvents`). */
  events: readonly WebhookEvent[];
}

/**
 * Makes the `<when>` tag of a rich message a moment, relative to now.
 *
 * @param date - The moment.
 * @returns The renderer `t.rich` takes for the tag.
 */
function timeTag(date: Date) {
  return function TimeTag() {
    return <RelativeTime date={date} />;
  };
}

/**
 * Whether the webhook is on, with the button that changes it. Turning it on
 * needs a recent second step, so it asks for that first; turning it off asks
 * whether to, since what happens meanwhile is never sent.
 *
 * @param props - Component props.
 * @param props.webhook - The webhook.
 */
function StatusRow({ webhook }: { webhook: WebhookView }) {
  const t = useTranslations('admin.settings.webhooks');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  const turnedOffByHand = !webhook.on && (webhook.offReason ?? 'manual') === 'manual';
  // Off by hand, what went wrong before doesn't matter any more: turning it on starts afresh.
  const note = turnedOffByHand
    ? t('page.offNote', { reason: 'manual' })
    : webhook.failingSince && (
        <span className="text-danger">
          {t('page.failingSince', { time: formatDateTime(webhook.failingSince, locale, timeZone) })}
        </span>
      );
  return (
    <SettingRow
      name={t('page.status')}
      value={<WebhookStateBadge on={webhook.on} offReason={webhook.offReason} />}
      note={note}
    >
      {webhook.on ? (
        <RowAction
          action={setWebhookOnAction}
          fields={{ webhook: webhook.id, on: 'false' }}
          label={t('onOff.turnOff')}
          confirm={{
            title: t('onOff.turnOffTitle', { name: webhook.name }),
            description: t('onOff.turnOffDescription'),
          }}
        />
      ) : (
        <RowAction
          action={setWebhookOnAction}
          fields={{ webhook: webhook.id, on: 'true' }}
          label={t('onOff.turnOn')}
          confirmFirst
        />
      )}
    </SettingRow>
  );
}

/**
 * The details. Editing them (one dialog for the name, the address, the
 * format, the types and the events) and renewing the secret need a recent
 * second step, so they ask for it first.
 */
export default function WebhookDetailsCard({ webhook, types, events }: WebhookDetailsCardProps) {
  const t = useTranslations('admin.settings.webhooks');
  const locale = useLocale();
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  const typeNames = new Map(types.map(({ key, name }) => [key, name]));

  return (
    <>
      {!webhook.on && webhook.offReason && webhook.offReason !== 'manual' && (
        <Alert tone="warning">{t('page.offNote', { reason: webhook.offReason })}</Alert>
      )}
      <Card
        id="webhook"
        title={webhook.name}
        description={t('page.detailsDescription')}
        actions={
          <EditWebhookDialog
            id={webhook.id}
            webhook={{
              name: webhook.name,
              format: webhook.format,
              events: webhook.events,
              allTypes: webhook.allTypes,
              types: webhook.types,
            }}
            types={types}
            events={events}
          />
        }
        flush
      >
        <SettingList>
          <StatusRow webhook={webhook} />
          <SettingRow name={t('page.host')} value={webhook.host} />
          <SettingRow name={t('page.format')} value={t(`format.${webhook.format}`)} />
          <SettingRow
            name={t('page.types')}
            value={
              webhook.allTypes
                ? t('allTypes')
                : list.format(webhook.types.map((key) => typeNames.get(key) ?? key))
            }
          />
          <SettingRow
            name={t('page.events')}
            value={list.format(webhook.events.map((event) => t(`events.${event}`)))}
          />
          <SettingRow
            name={t('page.secret')}
            value={
              webhook.secretRenewedAt
                ? t.rich('page.secretRenewed', { when: timeTag(webhook.secretRenewedAt) })
                : t('page.secretNeverRenewed')
            }
          >
            <RenewSecretDialog id={webhook.id} />
          </SettingRow>
          <SettingRow name={t('page.added')} value={<RelativeTime date={webhook.createdAt} />} />
        </SettingList>
      </Card>
    </>
  );
}
