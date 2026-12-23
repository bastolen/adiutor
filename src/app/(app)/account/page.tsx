/**
 * @file The Profile tab of the account, served at `/account`: one card of
 * rows (decision 0083) with the user's name and picture (a connected
 * account's, or initials), their email address (with verification) and a
 * summary of sign-in security. Language, time zone and emails are on the
 * Preferences tab; password, passkeys, two-step verification and connected
 * accounts on the Security tab; devices and recent activity on the Activity
 * tab. The verification link comes back to the card (`#profile`), which says
 * whether it worked; links from before, to `#email`, still arrive there. A
 * staff member signed in as the user sees it read-only, with a note.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { type ReactNode, Suspense } from 'react';

import { securityLink } from '@/components/auth/security-links';
import Alert from '@/components/ui/alert';
import Avatar from '@/components/ui/avatar';
import Badge from '@/components/ui/badge';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import { personalDataShown } from '@/lib/authz/impersonation';
import displayName from '@/lib/display-name';
import ClientMessages from '@/lib/i18n/client-messages';
import { isPictureProvider, PROVIDER_LABELS, providerList } from '@/lib/sign-in/oauth-providers';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ownPictureChoices } from '@/server/people/pictures';

import accountMessage, { type AccountParams } from './account-messages';
import { FORMER_PROFILE_SECTIONS, PROFILE_SECTION } from './account-sections';
import { sendVerificationAction } from './actions';
import NameDialog from './name-dialog';
import PictureDialog from './picture-dialog';
import SignedInAsNote from './signed-in-as-note';

/**
 * Page metadata: "Account", in the request's language.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('title') };
}

/**
 * Loads the user and shows their settings.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters; set after verifying the email.
 */
async function AccountSettings({ searchParams }: { searchParams: Promise<AccountParams> }) {
  const actor = await getActor({ allowMissingMfa: true });
  const [params, picture, t, tAuth, tActions, locale] = await Promise.all([
    searchParams,
    ownPictureChoices(appContext, actor),
    getTranslations('account'),
    getTranslations('auth'),
    getTranslations('common.actions'),
    getLocale(),
  ]);
  const message = accountMessage(t, tAuth, params);
  const shownOption = picture.choices.find(({ providerId }) => providerId === picture.shown);
  const pictureLabel = shownOption
    ? t('profile.pictureProvider', {
        provider: PROVIDER_LABELS[shownOption.providerId],
        hasAccount: shownOption.accountName ? 'yes' : 'no',
        account: shownOption.accountName ?? '',
      })
    : t('profile.pictureInitials');
  let pictureNote: ReactNode;
  const pictureProviders = actor.availableProviders.filter(isPictureProvider);
  if (picture.choices.length === 0) {
    // Nothing to connect while no provider with pictures is on.
    pictureNote =
      pictureProviders.length > 0 &&
      t.rich('profile.pictureConnect', {
        providers: providerList(pictureProviders, locale),
        link: securityLink,
      });
  } else if (picture.source === null) {
    pictureNote = t('profile.pictureDefault', {
      shown: picture.shown === 'initials' ? 'initials' : 'picture',
    });
  }
  const securityName = t('profile.securityTitle');

  return (
    <>
      {/* A staff member signed in as the user sees the page read-only. */}
      {actor.signedInAs && <SignedInAsNote actor={actor} shown={personalDataShown(actor)} />}
      <Card
        // The verification link comes back here, saying whether it worked.
        id={PROFILE_SECTION}
        formerIds={FORMER_PROFILE_SECTIONS}
        title={t('profile.title')}
        description={t('profile.description')}
        flush
      >
        {message && (
          <div className="px-6 pb-6">
            <Alert tone={message.tone} focusOnShow>
              {message.text}
            </Alert>
          </div>
        )}
        <SettingList>
          <SettingRow
            name={t('profile.nameTitle')}
            value={actor.name === '' ? t('profile.notSet') : actor.name}
          >
            <ClientMessages namespaces={['account']}>
              <NameDialog name={actor.name} />
            </ClientMessages>
          </SettingRow>
          <SettingRow
            name={t('profile.pictureTitle')}
            value={
              <span className="flex items-center gap-3">
                <Avatar
                  name={displayName(actor)}
                  size="sm"
                  src={shownOption ? shownOption.picture : null}
                />
                <span>{pictureLabel}</span>
              </span>
            }
            note={pictureNote}
          >
            {picture.choices.length > 0 && (
              <ClientMessages namespaces={['account']}>
                <PictureDialog
                  name={displayName(actor)}
                  options={picture.choices}
                  shown={picture.shown}
                />
              </ClientMessages>
            )}
          </SettingRow>
          <SettingRow
            name={t('profile.emailTitle')}
            value={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{actor.email}</span>
                {actor.emailVerified ? (
                  <Badge tone="success">{t('profile.verified')}</Badge>
                ) : (
                  <Badge tone="warning">{t('profile.notVerified')}</Badge>
                )}
              </span>
            }
            note={actor.emailVerified ? undefined : t('profile.emailUnverified')}
          >
            {!actor.emailVerified && (
              <RowAction action={sendVerificationAction} label={t('profile.sendVerification')} />
            )}
          </SettingRow>
          <SettingRow
            name={securityName}
            value={
              actor.mfaEnabled ? (
                <Badge tone="success">{t('profile.protected')}</Badge>
              ) : (
                <Badge tone="warning">{t('profile.noSecondStep')}</Badge>
              )
            }
            note={
              actor.mfaEnabled ? t('profile.securityProtected') : t('profile.securityUnprotected')
            }
          >
            <Button asChild variant={actor.mfaEnabled ? 'secondary' : 'primary'} size="sm">
              <Link
                href="/account/security"
                aria-label={
                  actor.mfaEnabled
                    ? t('profile.manageNamed', { name: securityName })
                    : tActions('setUpNamed', { name: securityName })
                }
              >
                {actor.mfaEnabled ? t('profile.manage') : t('profile.setUp')}
              </Link>
            </Button>
          </SettingRow>
        </SettingList>
      </Card>
    </>
  );
}

/**
 * The Profile tab of the account.
 */
export default function AccountPage({ searchParams }: PageProps<'/account'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <AccountSettings searchParams={searchParams} />
    </Suspense>
  );
}
