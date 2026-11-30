/**
 * @file Prettier configuration for the sites (sites/README.md).
 *
 * The app's options (`../prettier.config.mjs`), plus Astro's plugin for `.astro` files.
 * @see https://prettier.io/docs/options
 */

/**
 * Prettier options.
 *
 * @type {import('prettier').Config}
 */
const config = {
  /** The app's options: Airbnb's line length, quotes, commas and line endings. */
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  jsxSingleQuote: false,
  quoteProps: 'as-needed',
  trailingComma: 'all',
  bracketSpacing: true,
  bracketSameLine: false,
  arrowParens: 'always',
  endOfLine: 'lf',
  /** Astro's components. */
  plugins: ['prettier-plugin-astro'],
  overrides: [
    {
      /** `.astro` files go through Astro's parser. */
      files: '*.astro',
      options: { parser: 'astro' },
    },
  ],
};

export default config;
