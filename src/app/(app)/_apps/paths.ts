/**
 * @file Where apps are managed: the staff's own on Settings' Integrations
 * tab, a company's on its Apps tab (decision 0106), each app on a page of its
 * own below.
 */

/** The Apps card's anchor; the two pages can be kept in the browser at once, so each has its own. */
export const APPS_CARD = { staff: 'oauth-apps', company: 'company-apps' } as const;

/**
 * The page that lists the apps.
 *
 * @param company - The company's URL name, or `null` for the staff's own apps.
 * @returns Its path.
 */
export function appListPath(company: string | null): string {
  return company === null
    ? '/admin/settings/integrations'
    : `/companies/${encodeURIComponent(company)}/apps`;
}

/**
 * The card that lists the apps, on its page.
 *
 * @param company - The company's URL name, or `null` for the staff's own apps.
 * @param query - The page's query, with its `?`, for a toast on arrival.
 * @returns The path with the card's anchor.
 */
export function appCardPath(company: string | null, query = ''): string {
  return `${appListPath(company)}${query}#${company === null ? APPS_CARD.staff : APPS_CARD.company}`;
}

/**
 * An app's page.
 *
 * @param company - The company's URL name, or `null` for an app of the staff's.
 * @param appId - The app's ID.
 * @returns Its path.
 */
export function appPath(company: string | null, appId: string): string {
  const id = encodeURIComponent(appId);
  return company === null ? `/admin/settings/apps/${id}` : `${appListPath(company)}/${id}`;
}
