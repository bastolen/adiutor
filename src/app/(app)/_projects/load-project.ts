/**
 * @file Loads a project for its pages (decision 0088): once per request,
 * however many parts of the page ask (the layout's title, its header, the
 * page itself). Someone who may not see the project gets the 404 page and
 * its title, so whether it exists isn't revealed, and so does everyone
 * while projects are off.
 */
import 'server-only';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import type { ProjectPermission } from '@/lib/authz/projects';
import notFoundMetadata from '@/lib/not-found-metadata';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { getProject, type ProjectView } from '@/server/projects';

/** A project as its pages show it, with who reads it. */
export interface LoadedProject {
  /** The project, as the reader may see it. */
  project: ProjectView;
  /** What the reader may do there. */
  permissions: ReadonlySet<ProjectPermission>;
  /** Who reads it. */
  actor: Actor;
}

/**
 * Reads a project for the actor, once per request for the same actor and
 * key (`getActor` gives the same actor throughout a request).
 */
const loadProject = cache((actor: Actor, key: string) => getProject(appContext, actor, key));

/**
 * Loads a project the user may see, or `null` when it doesn't exist, isn't
 * visible to them or projects are off. For page metadata, which must not end
 * in the 404 page itself (Next then renders the page without a title); pages
 * use {@link requireProject}.
 *
 * @param key - The project's key, as the address names it.
 * @returns The project, what the reader may do there and the reader, or `null`.
 */
export async function findProject(key: string): Promise<LoadedProject | null> {
  const actor = await getActor();
  try {
    const project = await loadProject(actor, key);
    return { project, permissions: new Set(project.permissions), actor };
  } catch (error) {
    if (error instanceof ServiceError) {
      return null;
    }
    throw error;
  }
}

/**
 * Whether the reader holds at least one of the permissions, or there are
 * none to hold.
 *
 * @param permissions - What the reader may do there.
 * @param anyOf - The permissions of which one is enough; none for a page everyone who reads it opens.
 * @returns Whether they may open the page.
 */
function holdsAny(
  permissions: ReadonlySet<ProjectPermission>,
  anyOf: readonly ProjectPermission[],
): boolean {
  return anyOf.length === 0 || anyOf.some((permission) => permissions.has(permission));
}

/**
 * Loads a project for a page, showing the 404 page when it doesn't exist,
 * isn't visible to the user, projects are off or the reader holds none of
 * the permissions the page needs. A page that needs one gives its title the
 * same check with {@link projectPageMetadata}.
 *
 * @param key - The project's key, as the address names it.
 * @param anyOf - The permissions of which the page needs one; none for a page every reader opens.
 * @returns The project, what the reader may do there and the reader.
 */
export async function requireProject(
  key: string,
  anyOf: readonly ProjectPermission[] = [],
): Promise<LoadedProject> {
  const loaded = await findProject(key);
  if (!loaded || !holdsAny(loaded.permissions, anyOf)) {
    notFound();
  }
  return loaded;
}

/**
 * The title of a project's page, after the same check as the page: its
 * title for the readers who may open it, and the 404 page's for everyone
 * else, also when the project is gone or hidden.
 *
 * @param title - Builds the page's metadata from the project, e.g. its title in the reader's language.
 * @param anyOf - The permissions of which the page needs one; none for a page every reader opens.
 * @returns The `generateMetadata` function.
 */
export function projectPageMetadata(
  title: (project: ProjectView) => Promise<Metadata>,
  anyOf: readonly ProjectPermission[] = [],
): (props: { params: Promise<{ key: string }> }) => Promise<Metadata> {
  return async ({ params }) => {
    const { key } = await params;
    const loaded = await findProject(key);
    if (!loaded || !holdsAny(loaded.permissions, anyOf)) {
      return notFoundMetadata();
    }
    return title(loaded.project);
  };
}
