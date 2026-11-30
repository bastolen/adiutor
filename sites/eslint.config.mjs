/**
 * @file ESLint configuration for the sites (sites/README.md).
 *
 * The app's style (`../eslint.config.mjs`) where it applies to two static sites: Airbnb's rules
 * with TypeScript, JSDoc comments on all code, imports in order, explained `eslint-disable`
 * comments, braces around every body and Prettier as an ESLint rule, plus Astro's rules and its
 * strict accessibility checks for `.astro` files. The sites have no React, Next.js or Tailwind
 * class checks of their own: `astro check` types the components and Prettier sorts the classes.
 * @see https://eslint-airbnb-extended.nishargshah.dev
 */
import js from '@eslint/js';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { defineConfig, globalIgnores } from 'eslint/config';
import { configs, plugins } from 'eslint-config-airbnb-extended';
import { rules as prettierConfigRules } from 'eslint-config-prettier';
import astro from 'eslint-plugin-astro';
import jsdoc from 'eslint-plugin-jsdoc';
import prettierPlugin from 'eslint-plugin-prettier';
import globals from 'globals';

/** Builds, Astro's generated types and Playwright's output: never linted. */
const ignoreConfig = globalIgnores(['**/dist/**', '**/.astro/**', 'checks/results/**']);

/** ESLint's recommended rules plus Airbnb's base JavaScript and TypeScript rules. */
const airbnbConfig = [
  { name: 'js/config', ...js.configs.recommended },
  plugins.stylistic,
  plugins.importX,
  ...configs.base.recommended,
  plugins.typescriptEslint,
  ...configs.base.typescript,
];

/**
 * Astro's recommended rules and its strict accessibility checks for `.astro` files. Type-aware
 * rules stay off in the scripts inside them, which TypeScript's project service can't see:
 * `astro check` types those.
 */
const astroConfig = [
  ...astro.configs.recommended,
  ...astro.configs['jsx-a11y-strict'],
  {
    /**
     * The frontmatter and scripts of `.astro` files are TypeScript: name the parser for them, the
     * one the scripts use, or Astro's parser falls back to plain JavaScript whenever ESLint is given
     * files one by one (as the pre-commit hook does) rather than the whole folder.
     */
    name: 'sites/astro-typescript',
    files: ['**/*.astro'],
    languageOptions: {
      parserOptions: {
        parser: plugins.typescriptEslint.languageOptions?.parser,
        extraFileExtensions: ['.astro'],
      },
    },
  },
  {
    name: 'sites/astro-a11y',
    files: ['**/*.astro'],
    rules: {
      /**
       * A region that scrolls sideways (a long command) must be reachable by keyboard, so it can
       * be scrolled without a mouse (axe's `scrollable-region-focusable`): `role="region"` with
       * a label and `tabindex="0"`.
       */
      'astro/jsx-a11y/no-noninteractive-tabindex': ['error', { roles: ['tabpanel', 'region'] }],
    },
  },
  {
    name: 'sites/astro-scripts',
    files: ['**/*.astro/*.ts', '**/*.astro/*.js'],
    languageOptions: { parserOptions: { projectService: false, project: false } },
  },
];

/**
 * Airbnb's `no-restricted-syntax` entries (without the level) except its ban on `for…of`, as in
 * the app.
 */
const airbnbRestrictedSyntaxWithoutForOf = configs.base.recommended
  .find((config) => config.rules?.['no-restricted-syntax'])
  .rules['no-restricted-syntax'].slice(1)
  .filter((entry) => (typeof entry === 'string' ? entry : entry.selector) !== 'ForOfStatement');

/** Script files, where Airbnb's rules apply. */
const SCRIPT_FILES = ['**/*.{js,cjs,mjs,ts,cts,mts}'];

/** The app's adjustments to Airbnb's rules that apply here too. */
const projectRulesConfig = [
  {
    name: 'sites/language',
    files: SCRIPT_FILES,
    rules: {
      /** `for…of` is allowed; `for…in`, labels and `with` stay banned. */
      'no-restricted-syntax': ['error', ...airbnbRestrictedSyntaxWithoutForOf],
      /** Default and named exports are both fine. */
      'import-x/prefer-default-export': 'off',
      /**
       * Astro's virtual modules (`astro:assets`, `astro:content`) and Vite's `?url` imports
       * aren't files on disk; TypeScript (`astro check`) checks every import instead.
       */
      'import-x/no-unresolved': 'off',
      'import-x/extensions': 'off',
      /** Astro, its integrations and the tools are devDependencies: the sites build to HTML. */
      'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
    },
  },
  {
    name: 'sites/typescript',
    files: ['**/*.{ts,mts,cts}'],
    rules: {
      /** No `any`: say what the value is, or use `unknown` and check it. */
      '@typescript-eslint/no-explicit-any': 'error',
      /** No `!`: check the value instead. */
      '@typescript-eslint/no-non-null-assertion': 'error',
      /** Every promise is awaited or handled, so a failure can't vanish. */
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    /** Astro components' imports, ordered like the scripts' (Airbnb's rules skip `.astro`). */
    ...plugins.importX,
    name: 'sites/imports-astro-plugin',
    files: ['**/*.astro'],
  },
  {
    name: 'sites/imports',
    files: [...SCRIPT_FILES, '**/*.astro'],
    rules: {
      /** Imports in fixed groups, A to Z within each, as in the app. */
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
          pathGroups: [{ pattern: '@adiutor-sites/**', group: 'internal' }],
          pathGroupsExcludedImportTypes: ['builtin'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },
  {
    name: 'sites/node',
    files: ['*.{js,mjs,cjs,ts}', 'scripts/**', 'checks/**', '*/astro.config.mjs'],
    /** Scripts, checks and configs run in Node. */
    languageOptions: { globals: globals.node },
  },
  {
    name: 'sites/scripts',
    files: ['scripts/**', 'checks/**'],
    rules: {
      /** Command-line scripts and checks report to the terminal. */
      'no-console': 'off',
    },
  },
];

/** All code is documented with JSDoc comments, as in the app. */
const jsdocConfig = [
  {
    ...jsdoc.configs['flat/recommended-typescript-error'],
    files: ['**/*.{ts,mts,cts}'],
  },
  {
    ...jsdoc.configs['flat/recommended-typescript-flavor-error'],
    files: ['**/*.{js,mjs,cjs}'],
  },
  {
    name: 'sites/jsdoc',
    files: ['**/*.{ts,mts,cts,js,mjs,cjs}'],
    rules: {
      /** One blank line between a comment's description and its tags. */
      'jsdoc/tag-lines': ['error', 'any', { startLines: 1 }],
      /** Every file starts with a `@file` block saying what it is for. */
      'jsdoc/require-file-overview': 'error',
      /** Functions, classes, methods and type declarations need a comment. */
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: false,
          require: {
            ArrowFunctionExpression: true,
            ClassDeclaration: true,
            FunctionDeclaration: true,
            FunctionExpression: true,
            MethodDefinition: true,
          },
          contexts: [
            'TSInterfaceDeclaration',
            'TSTypeAliasDeclaration',
            'TSEnumDeclaration',
            'ExportNamedDeclaration[declaration.type="VariableDeclaration"]',
          ],
        },
      ],
      /** Every comment says something. */
      'jsdoc/require-description': 'error',
    },
  },
];

/** Prettier as an ESLint rule, with the stylistic rules that would conflict turned off. */
const prettierConfig = [
  { name: 'prettier/plugin/config', plugins: { prettier: prettierPlugin } },
  { name: 'prettier/config', rules: { ...prettierConfigRules, 'prettier/prettier': 'error' } },
];

/** `eslint-disable` comments: each gives its reason, none is blanket, unused ones fail. */
const disableCommentsConfig = [
  comments.recommended,
  {
    name: 'sites/eslint-comments',
    linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
    rules: {
      '@eslint-community/eslint-comments/require-description': [
        'error',
        { ignore: ['eslint-enable'] },
      ],
      '@eslint-community/eslint-comments/disable-enable-pair': ['error', { allowWholeFile: true }],
    },
  },
];

/** Braces on every `if`, `else` and loop body, turned back on after Prettier's config. */
const bracesConfig = [{ name: 'sites/braces', rules: { curly: ['error', 'all'] } }];

export default defineConfig([
  ignoreConfig,
  ...airbnbConfig,
  ...astroConfig,
  ...projectRulesConfig,
  ...jsdocConfig,
  ...disableCommentsConfig,
  ...prettierConfig,
  ...bracesConfig,
]);
