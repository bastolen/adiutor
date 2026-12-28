/**
 * @file The content of the consent page (decision 0086): it checks the
 * app's request (`checkAuthorizeRequest`) and shows what fits. That's the app,
 * what it may do, who it acts as and where the person goes back to, with the
 * choice of how long it stays connected; why the request can't be answered;
 * or, for a fault the app made, a redirect back to the app with its error.
 */
import { AppWindow, Unplug } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Alert from '@/components/ui/alert';
import AuthHeading from '@/components/ui/auth-heading';
import Button from '@/components/ui/button';
import IconTile from '@/components/ui/icon-tile';
import type { SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { requestStaffName } from '@/server/branding';
import { type AuthorizeRefusal, checkAuthorizeRequest, denyApp } from '@/server/oauth';

import ConsentForm from './consent-form';
import { consentPath, paramFields, paramsFromQuery } from './consent-params';

/** Where people go on from a request the page can't answer. */
const HOME_PATH = '/dashboard';

/**
 * Where the app sends the person back to, as they'd recognise it: the
 * address's host, or the app's own scheme on a device.
 *
 * @param redirectUri - The redirect address.
 * @returns The host, e.g. `sync.adiutor.dev`, or the scheme, e.g. `dev.adiutor.sync`.
 */
function returnPlace(redirectUri: string): string {
  const url = new URL(redirectUri);
  return url.host === '' ? url.protocol.replace(/:$/, '') : url.host;
}

/**
 * Says why the page can't answer the request, with a way on.
 *
 * @param props - Component props.
 * @param props.reason - Why.
 * @param props.staff - The staff's name.
 */
async function Refused({ reason, staff }: { reason: AuthorizeRefusal; staff: string }) {
  const t = await getTranslations('auth.appConsent');
  return (
    <div className="flex flex-col gap-6">
      <IconTile icon={Unplug} size="lg" />
      <AuthHeading
        title={t(`refused.${reason}.title`)}
        description={t(`refused.${reason}.description`, { staff })}
      />
      <Button variant="secondary" fullWidth asChild>
        <Link href={HOME_PATH}>{t('goHome', { staff })}</Link>
      </Button>
    </div>
  );
}

/**
 * Checks the request and shows the step that fits.
 *
 * @param props - Component props.
 * @param props.searchParams - The query string: the app's authorization request.
 */
export default async function ConsentStep({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await getActor();
  const [query, t, staff] = await Promise.all([
    searchParams,
    getTranslations('auth.appConsent'),
    requestStaffName(),
  ]);
  const params = paramsFromQuery(query);
  const check = await checkAuthorizeRequest(appContext, actor, params);
  if (check.kind === 'error') {
    redirect(check.url);
  }
  if (check.kind === 'refused') {
    return <Refused reason={check.reason} staff={staff} />;
  }
  const { request } = check;
  const writes = request.scopes.includes('write');
  // A company's app says whose it is, and that it reaches that company alone.
  const company = request.app.company?.name;
  let may = writes ? t('mayWrite', { staff }) : t('mayRead', { staff });
  if (company !== undefined) {
    may = writes ? t('mayWriteCompany', { company }) : t('mayReadCompany', { company });
  }
  // Not allowing it changes nothing here: the link goes straight back to the app.
  const { url: denyUrl } = await denyApp(appContext, actor, params);

  return (
    <RecentConfirmationProvider
      required={actor.canConfirmSessions}
      returnTo={consentPath(params)}
      {...confirmationWindow(actor.mfaConfirmedUntil)}
    >
      <div className="flex flex-col gap-6">
        <IconTile icon={AppWindow} tone="primary" size="lg" />
        <AuthHeading
          title={t('heading', { app: request.app.name })}
          description={
            company === undefined
              ? t('description', { staff })
              : t('descriptionCompany', { company })
          }
        />
        <dl className="flex flex-col gap-4 text-sm">
          <div>
            <dt className="font-medium text-foreground">{t('signedInAsLabel')}</dt>
            <dd className="wrap-anywhere text-muted-foreground">
              {t('signedInAs', { name: actor.name, email: actor.email })}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">{t('mayLabel')}</dt>
            <dd className="wrap-anywhere text-muted-foreground">{may}</dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">{t('returnLabel')}</dt>
            <dd className="wrap-anywhere text-muted-foreground">
              {returnPlace(request.redirectUri)}
            </dd>
          </div>
        </dl>
        {actor.signedInAs && <Alert tone="info">{t('signedInAsUser')}</Alert>}
        <ConsentForm fields={paramFields(params)} denyUrl={denyUrl} mayAllow={!actor.signedInAs} />
      </div>
    </RecentConfirmationProvider>
  );
}
