/**
 * @file Loads the signed-in user for the navigation, with its text
 * (`navigation`), whether they get the Projects section (`showsProjects`)
 * and My tasks (`showsMyTasks`) and, for a staff Admin, which version runs
 * (decision 0067),
 * and saves their browser's time zone the first time they're signed in
 * (`SaveBrowserTimeZone`).
 */
import ClientMessages from '@/lib/i18n/client-messages';
import appContext from '@/server/app-context';
import { getActor, getGlobalPermissions } from '@/server/authz';
import { buildInfoFor } from '@/server/build-info';
import { loadPictures } from '@/server/people/pictures';
import { showsProjects } from '@/server/projects';
import { showsMyTasks } from '@/server/tasks';

import AppNavigation from './app-navigation';
import SaveBrowserTimeZone from './save-browser-time-zone';
import { staffSectionKeys } from './staff-sections';

/**
 * Reads the session and renders the navigation for the user, with their
 * picture in the account menu, the version only for a staff Admin (nobody
 * else's browser gets it), and for an account without a time zone (not while
 * signed in as the user) the first visit's save of the browser's zone.
 * Render it inside a Suspense boundary.
 */
export default async function Navigation() {
  const actor = await getActor({ allowMissingMfa: true });
  const [pictures, projects, myTasks] = await Promise.all([
    loadPictures(appContext.db, [actor.id]),
    showsProjects(appContext, actor),
    showsMyTasks(appContext, actor),
  ]);
  return (
    <ClientMessages namespaces={['navigation']}>
      <AppNavigation
        name={actor.name}
        email={actor.email}
        sections={staffSectionKeys(getGlobalPermissions(actor))}
        projects={projects}
        myTasks={myTasks}
        signedInAs={actor.signedInAs !== null}
        picture={pictures.get(actor.id) ?? null}
        build={buildInfoFor(actor)}
      />
      {actor.timeZone === null && actor.signedInAs === null && <SaveBrowserTimeZone />}
    </ClientMessages>
  );
}
