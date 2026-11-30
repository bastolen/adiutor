/**
 * @file lint-staged configuration for the sites, run by the repository's pre-commit hook.
 *
 * lint-staged uses the closest configuration to each staged file and runs its tasks from that
 * file's folder, so files under `sites/` get these tasks, with the sites' own ESLint, Stylelint
 * and Prettier, instead of the app's (`../lint-staged.config.mjs`).
 * @see https://github.com/lint-staged/lint-staged#how-to-use-lint-staged-in-a-multi-package-monorepo
 */

/**
 * Commands to run per file type. Each receives the staged file paths.
 *
 * @type {import('lint-staged').Configuration}
 */
const config = {
  /** ESLint fixes and formats (Prettier runs inside it), then fails on errors it can't fix. */
  '*.{js,mjs,cjs,ts,mts,cts,astro}': 'eslint --fix --max-warnings=0 --no-warn-ignored',
  /** Stylelint fixes and formats (Prettier runs inside it). */
  '*.css': 'stylelint --fix --allow-empty-input --max-warnings=0',
  /** Everything else Prettier understands: Markdown, MDX, JSON, YAML. */
  '*.{json,jsonc,json5,md,mdx,yml,yaml}': 'prettier --write --ignore-unknown',
};

export default config;
