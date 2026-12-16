/**
 * @file What the OAuth routes' integration tests share: the test database's
 * context, which each test file puts in place of the app's.
 */
import { setupTestContext } from '../../../../../tests/integration/helpers';

/**
 * The test database context these tests share. Each test file imports this
 * module afresh (Vitest isolates test files), so each gets its own context.
 */
export const { ctx, db } = setupTestContext();
