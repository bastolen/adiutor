/**
 * @file The one fixed number of deleting something for good (decision 0100)
 * that the services, the pages and the emails share. Free of server code and
 * zod, so client components can import it.
 */

/**
 * How many days a planned deletion waits before the `planned-deletions` job
 * starts it: until then, any staff Admin can cancel it.
 */
export const DELETION_WAIT_DAYS = 14;
