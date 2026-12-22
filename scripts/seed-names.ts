/**
 * @file The names the development seed (`scripts/seed-dev.ts`) gives the
 * staff, the companies and the accounts, in its two flavours: the test data
 * ("Adiutor Tests", `adiutor.test`), and the data for the pictures in the
 * documentation (`pnpm db:seed --docs`: "Adiutor", `adiutor.dev`). It also
 * holds what a script needs to sign in as a seeded account (the shared
 * password, and the authenticator secrets and backup codes). It only holds
 * values: importing it runs nothing and needs no database or server code, so
 * the seed, its sample data and Playwright specs can all use it.
 */

/** A seeded company's names. */
export interface SeedCompanyNames {
  /** Its name, e.g. "Adiutor Tests Alpha". */
  name: string;
  /** Its URL name, e.g. `adiutor-tests-alpha`. */
  slug: string;
}

/** The names of one flavour of the seeded data. */
export interface SeedNames {
  /** The staff's name (the `staff.name` setting), e.g. "Adiutor Tests". */
  staff: string;
  /** The domain of every seeded address, without the `@`, e.g. `adiutor.test`. */
  domain: string;
  /** The folder in `.local/` that the sample attachments are kept in. */
  attachmentsFolder: string;
  /** The seeded companies. */
  companies: {
    /** Every company role. */
    alpha: SeedCompanyNames;
    /** An email-link-only Admin and an unverified Client. */
    beta: SeedCompanyNames;
    /** Deactivated. */
    gamma: SeedCompanyNames;
    /** Just added: no members yet. */
    delta: SeedCompanyNames;
    /** Deactivated, and its deletion is planned. */
    epsilon: SeedCompanyNames;
  };
}

/** The names of the test data, which is what the seed gives without `--docs`. */
export const TEST_SEED_NAMES: SeedNames = {
  staff: 'Adiutor Tests',
  domain: 'adiutor.test',
  attachmentsFolder: 'attachments',
  companies: {
    alpha: { name: 'Adiutor Tests Alpha', slug: 'adiutor-tests-alpha' },
    beta: { name: 'Adiutor Tests Beta', slug: 'adiutor-tests-beta' },
    gamma: { name: 'Adiutor Tests Gamma', slug: 'adiutor-tests-gamma' },
    delta: { name: 'Adiutor Tests Delta', slug: 'adiutor-tests-delta' },
    epsilon: { name: 'Adiutor Tests Epsilon', slug: 'adiutor-tests-epsilon' },
  },
};

/** The names of the data for the documentation's pictures (`pnpm db:seed --docs`). */
export const DOCS_SEED_NAMES: SeedNames = {
  staff: 'Adiutor',
  domain: 'adiutor.dev',
  attachmentsFolder: 'attachments-docs',
  companies: {
    alpha: { name: 'Adiutor Alpha', slug: 'adiutor-alpha' },
    beta: { name: 'Adiutor Beta', slug: 'adiutor-beta' },
    gamma: { name: 'Adiutor Gamma', slug: 'adiutor-gamma' },
    delta: { name: 'Adiutor Delta', slug: 'adiutor-delta' },
    epsilon: { name: 'Adiutor Epsilon', slug: 'adiutor-epsilon' },
  },
};

/**
 * The address of a seeded account.
 *
 * @param names - The flavour of the seeded data.
 * @param local - The part before the `@`, e.g. `alpha.client`.
 * @returns The address, e.g. `alpha.client@adiutor.test`.
 */
export function seedAddress(names: SeedNames, local: string): string {
  return `${local}@${names.domain}`;
}

/** Password of every seeded account that has one (a value for local development only). */
export const SEED_PASSWORD = 'adiutor-test-password';

/** Raw authenticator secret of the seeded `admin` (stored encrypted, as Better Auth does). */
export const ADMIN_TOTP_SECRET = 'adiutor-dev-admin-totp-secret-01';

/** Raw authenticator secret of the seeded `manager`. */
export const MANAGER_TOTP_SECRET = 'adiutor-dev-manager-totp-secret1';

/** Raw authenticator secret of the seeded `alpha.admin` (company Admins need MFA too). */
export const ALPHA_ADMIN_TOTP_SECRET = 'adiutor-dev-alpha-admin-totp-123';

/** Backup codes of the seeded `admin`; each works once. */
export const ADMIN_BACKUP_CODES = ['ADIUT-00001', 'ADIUT-00002', 'ADIUT-00003', 'ADIUT-00004'];
