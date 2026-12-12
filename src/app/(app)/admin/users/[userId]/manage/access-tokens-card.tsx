/**
 * @file The Access tokens card on the Manage tab of a user's page (decision
 * 0081): the user's tokens for the API that are still in use, each with a
 * Revoke button, for staff Admins on someone else's page. The user is told
 * by email when one is revoked. Text from `admin.user.tokens`.
 */
import { KeyRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import IconRow from '@/components/ui/icon-row';
import RowAction from '@/components/ui/row-action';
import formatDate from '@/lib/format';
import type { ApiTokenView } from '@/server/api';

import { revokeUserApiTokenAction } from '../actions';

/**
 * Lists the user's tokens in use, newest first.
 *
 * @param props - Component props.
 * @param props.userName - The user's name, for the confirmation.
 * @param props.tokens - Their tokens in use.
 * @param props.timeZone - The reader's time zone.
 */
export default function AccessTokensCard({
  userName,
  tokens,
  timeZone,
}: {
  userName: string;
  tokens: readonly ApiTokenView[];
  timeZone: string;
}) {
  const t = useTranslations('admin.user.tokens');
  const locale = useLocale();
  return (
    <Card id="user-access-tokens" title={t('title')} description={t('description')} flush>
      {tokens.length === 0 ? (
        <p className="border-t border-border px-6 py-4 text-sm text-muted-foreground">
          {t('none')}
        </p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {tokens.map((token) => (
            <IconRow
              key={token.id}
              icon={<KeyRound className="size-4" />}
              iconClassName="text-muted-foreground"
              title={token.name}
              truncateTitle
              control={
                <RowAction
                  action={revokeUserApiTokenAction}
                  fields={{ token: token.id }}
                  label={t('revoke')}
                  ariaLabel={t('revokeNamed', { name: token.name })}
                  variant="danger-subtle"
                  confirm={{
                    title: t('revokeTitle', { name: token.name }),
                    description: t('revokeDescription', { user: userName }),
                  }}
                  doneMessage={t('revoked', { name: token.name })}
                />
              }
            >
              <span className="font-mono">{token.start}…</span>
              {' · '}
              {t('expires', { date: formatDate(token.expiresAt, locale, timeZone) })}
              {' · '}
              {token.lastUsedAt
                ? t('lastUsed', { date: formatDate(token.lastUsedAt, locale, timeZone) })
                : t('neverUsed')}
              {token.scopes.includes('write') && (
                <>
                  {' · '}
                  {t('changes')}
                </>
              )}
            </IconRow>
          ))}
        </ul>
      )}
    </Card>
  );
}
