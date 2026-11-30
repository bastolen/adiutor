/**
 * @file Stylelint configuration for the sites' CSS (sites/README.md).
 *
 * The app's rules (`../stylelint.config.mjs`): the standard CSS rules, Tailwind's at-rules and
 * functions, JSDoc-style block comments, and Prettier as a Stylelint rule.
 * @see https://stylelint.io/user-guide/configure
 */

/**
 * Tailwind CSS v4 at-rules that Stylelint does not know about.
 *
 * @see https://tailwindcss.com/docs/functions-and-directives
 */
const tailwindAtRules = [
  'theme',
  'utility',
  'variant',
  'custom-variant',
  'slot',
  'apply',
  'source',
  'plugin',
  'config',
  'reference',
];

/**
 * Stylelint options.
 *
 * @type {import('stylelint').Config}
 */
const config = {
  extends: ['stylelint-config-standard', 'stylelint-prettier/recommended'],
  /** Builds, Astro's generated files and dependencies: never linted. */
  ignoreFiles: ['**/dist/**', '**/.astro/**', '**/node_modules/**'],
  rules: {
    /** Allow Tailwind's at-rules. */
    'at-rule-no-unknown': [true, { ignoreAtRules: tailwindAtRules }],
    /** Allow Tailwind's `theme()` and `--spacing()` style functions. */
    'function-no-unknown': [true, { ignoreFunctions: ['theme', '--spacing', '--alpha'] }],
    /** Comments must be JSDoc style (`/** ... *\/`), as in the app. */
    'comment-pattern': [
      '^\\*',
      { message: 'Use JSDoc-style block comments: /** ... */ (comment-pattern)' },
    ],
    /** Tailwind's entry point is `@import 'tailwindcss'`, a string, not `url()`. */
    'import-notation': 'string',
    /** Tailwind theme tokens use names like `--text-xs--line-height`. */
    'custom-property-pattern': null,
    /** Off, as in the app: it flags rules that set different properties. */
    'no-descending-specificity': null,
  },
};

export default config;
