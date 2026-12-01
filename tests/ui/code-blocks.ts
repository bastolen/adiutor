/**
 * @file Blocks of code the editor reads and writes as the server does,
 * shared by the tests of the server's renderer and of the editor: a fence
 * may be indented, and code holding a line of backticks stays one block.
 */

/** One text: what's in it, the Markdown, what the editor writes back, and the code a reader sees. */
export type CodeBlockCase = readonly [
  what: string,
  markdown: string,
  written: string,
  code: string,
];

/** Blocks of code, with how the editor writes them and the code that's shown. */
const CODE_BLOCK_CASES: readonly CodeBlockCase[] = [
  [
    'a fence indented by three spaces',
    'Run this:\n\n   ```\n   pnpm test\n   ```',
    'Run this:\n\n```\npnpm test\n```',
    'pnpm test',
  ],
  [
    'a tilde fence indented by two spaces',
    '  ~~~sh\n  pnpm test\n    --run\n  ~~~',
    '```sh\npnpm test\n  --run\n```',
    'pnpm test\n  --run',
  ],
  [
    'a fence indented in a quote',
    '>   ```\n>   pnpm test\n>   ```',
    '> ```\n> pnpm test\n> ```',
    'pnpm test',
  ],
  [
    'code holding a line of three backticks',
    '````md\nUse:\n```\npnpm test\n```\n````',
    '````md\nUse:\n```\npnpm test\n```\n````',
    'Use:\n```\npnpm test\n```',
  ],
  [
    'a fence indented past its list item’s words',
    '- Run:\n\n     ```\n     pnpm test\n    --run\n     ```',
    '- Run:\n  ```\n  pnpm test\n  --run\n  ```',
    'pnpm test\n--run',
  ],
  ['a language with a backtick', '~~~a`b\nx\n~~~', '~~~a`b\nx\n~~~', 'x'],
];

export default CODE_BLOCK_CASES;
