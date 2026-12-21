/**
 * @file Loads how far the setup is for its list of steps, with its text
 * (`setup.navigation`, `setup.steps`) and, for the Admin, who they are, for the
 * app's own account menu (`navigation`), and which version runs.
 */
import { mustConfirmSession } from '@/lib/authz/mfa';
import ClientMessages from '@/lib/i18n/client-messages';
import { setupSteps } from '@/lib/setup';
import appContext from '@/server/app-context';
import { getGlobalPermissions, getOptionalActor } from '@/server/authz';
import { buildInfoFor } from '@/server/build-info';
import { loadPictures } from '@/server/people/pictures';
import { isWebSetupOpen, readSetupGuide, setupProgressOf } from '@/server/setup';

import SetupNavigation from './setup-navigation';

/**
 * Reads the session and renders the list of steps: for a staff Admin with
 * what's done, and on a fresh install with everything left. Anyone else gets
 * none, as their page is the 404 page. Render it inside a Suspense boundary.
 */
export default async function Navigation() {
  const actor = await getOptionalActor();
  // A session that still has to confirm its second step learns nothing here, as its page sends it
  // to do that.
  const isAdmin =
    actor !== null && !mustConfirmSession(actor) && getGlobalPermissions(actor).has('staff:manage');
  if (!isAdmin && !(await isWebSetupOpen(appContext.db))) {
    return null;
  }
  const progress = isAdmin
    ? setupProgressOf(actor, await readSetupGuide(appContext.db))
    : { accountMade: false, secured: false, guide: null };
  const pictures = isAdmin ? await loadPictures(appContext.db, [actor.id]) : null;
  return (
    <ClientMessages namespaces={['navigation', 'setup.navigation', 'setup.steps']}>
      <SetupNavigation
        steps={setupSteps(progress)}
        admin={
          isAdmin
            ? {
                name: actor.name,
                email: actor.email,
                picture: pictures?.get(actor.id) ?? null,
                signedInAs: actor.signedInAs !== null,
              }
            : null
        }
        build={buildInfoFor(actor)}
      />
    </ClientMessages>
  );
}
