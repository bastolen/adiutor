/**
 * @file Blocks of code the editor reads and writes as the server does,
 * shared by the tests of the server's renderer and of the editor: a fence
 * may be indented, code holding a line of backticks stays one block, a block
 * ends where the server ends it, a tab in code in a list item or a quotation
 * stays, where one before it counts up to its next stop of four columns, and
 * a block's language is the one the server takes from its info string.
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
  [
    'tabs in fenced code in a list item',
    '- Run:\n  ```\n  \tpnpm\ttest\n  ```',
    '- Run:\n  ```\n  \tpnpm\ttest\n  ```',
    '\tpnpm\ttest',
  ],
  [
    'tabs in fenced code in a task',
    '- [ ] Run:\n  ```\n  \tpnpm\ttest\n  ```',
    '- [ ] Run:\n  ```\n  \tpnpm\ttest\n  ```',
    '\tpnpm\ttest',
  ],
  [
    'a tab in fenced code in a nested list item',
    '- - ```\n    \tpnpm test\n    ```',
    '-\n  -\n    ```\n    \tpnpm test\n    ```',
    '\tpnpm test',
  ],
  [
    'a tab after what looks like a marker in fenced code in a list item',
    '- ```\n  -\tpnpm test\n  ```',
    '-\n  ```\n  -\tpnpm test\n  ```',
    '-\tpnpm test',
  ],
  [
    'a tab after the indentation of code in a list item',
    '-     \tpnpm test',
    '-\n  ```\n  \tpnpm test\n  ```',
    '\tpnpm test',
  ],
  [
    'code indented by two tabs in a quote, the first taken in part with its mark',
    '>\t\tpnpm test',
    '> ```\n>   pnpm test\n> ```',
    '  pnpm test',
  ],
  [
    'code indented by a tab under an item in a quote',
    '> - Run:\n>\n>   \tpnpm test',
    '> - Run:\n>   ```\n>   pnpm test\n>   ```',
    'pnpm test',
  ],
  [
    'a closing fence followed by other marks of a fence',
    '```\na\n```~\nb\n```',
    '````\na\n```~\nb\n````',
    'a\n```~\nb',
  ],
  ['a closing fence followed by a tab', '```\na\n```\t\nb', '```\na\n```\n\nb', 'a'],
  ['a fence on a paragraph’s last line', 'Run:\n```', 'Run:\n\n```\n\n```', ''],
  ['a fence on a quotation’s last line', '> Run:\n~~~sh', '> Run:\n\n```sh\n\n```', ''],
  [
    'indented code with a tab after spaces',
    '    pnpm test\n  \t--run',
    '```\npnpm test\n--run\n```',
    'pnpm test\n--run',
  ],
  [
    'a tab in a list item’s code',
    '- Run:\n\n  ```go\n  func main() {\n  \tfmt.Println(1)\n  }\n  ```',
    '- Run:\n  ```go\n  func main() {\n  \tfmt.Println(1)\n  }\n  ```',
    'func main() {\n\tfmt.Println(1)\n}',
  ],
  [
    'a tab inside a line of a numbered item’s code',
    '1. Run:\n   ```\n   a\tb\n   ```',
    '1. Run:\n   ```\n   a\tb\n   ```',
    'a\tb',
  ],
  [
    'indented code in a list item with a tab two columns from its stop',
    '- Run:\n\n    \tpnpm test',
    '- Run:\n  ```\n    pnpm test\n  ```',
    '  pnpm test',
  ],
  [
    'a closing fence after a tab in a list item',
    '- ```\n  pnpm test\n  \t```',
    '-\n  ```\n  pnpm test\n  ```',
    'pnpm test',
  ],
  [
    'a tab after a quotation’s `>`',
    '> Run:\n>\n>\t  \tpnpm test',
    '> Run:\n>\n> ```\n> \tpnpm test\n> ```',
    '\tpnpm test',
  ],
];

/** One text: what's in it, the Markdown, what the editor writes back, and the language readers see it in. */
export type InfoStringCase = readonly [
  what: string,
  markdown: string,
  written: string,
  language: string | null,
];

/**
 * Blocks whose info string says more than a language: the language is its
 * first word, its references and escapes read, and the editor writes back
 * the whole info string.
 */
export const INFO_STRING_CASES: readonly InfoStringCase[] = [
  [
    'words after the language',
    '```js {1-3}\nconst a = 1;\n```',
    '```js {1-3}\nconst a = 1;\n```',
    'js',
  ],
  [
    'a character reference',
    '```c&plus;&plus;\nint a;\n```',
    '```c&plus;&plus;\nint a;\n```',
    'c++',
  ],
  ['a reference to a space', '```ts&#x20;js\nx\n```', '```ts&#x20;js\nx\n```', 'ts'],
  ['a no-break space', '```ts\u00a0x\nx\n```', '```ts\u00a0x\nx\n```', 'ts'],
  ['a reference to a space first', '```&#x20;ts\nx\n```', '```&#x20;ts\nx\n```', null],
  ['an escape', '```js\\{\nx\n```', '```js\\{\nx\n```', 'js{'],
  [
    'backticks after the language, in a tilde fence',
    '~~~sh `pnpm test`\npnpm test\n~~~',
    '~~~sh `pnpm test`\npnpm test\n~~~',
    'sh',
  ],
];

export default CODE_BLOCK_CASES;
