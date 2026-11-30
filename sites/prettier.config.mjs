/**
 * @file Prettier configuration for the sites (sites/README.md).
 *
 * The app's options (`../prettier.config.mjs`), plus Astro's plugin for `.astro` files and
 * Tailwind's class sorting with each site's own stylesheet, so classes sort the way the app's do.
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
  /** Astro's components, and Tailwind's class order (the Tailwind plugin must come last). */
  plugins: ['prettier-plugin-astro', 'prettier-plugin-tailwindcss'],
  /** The website's stylesheet: Tailwind with the app's theme, so its classes sort too. */
  tailwindStylesheet: './main/src/styles/global.css',
  overrides: [
    {
      /** `.astro` files go through Astro's parser. */
      files: '*.astro',
      options: { parser: 'astro' },
    },
    {
      /** The guide's classes sort against the guide's own stylesheet. */
      files: 'docs/**/*',
      options: { tailwindStylesheet: './docs/src/styles/global.css' },
    },
  ],
};

export default config;
