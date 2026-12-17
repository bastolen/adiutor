/**
 * @file Keeps every form from falling back to a `GET`. A form whose submit
 * only JavaScript handles (`onSubmit` with `preventDefault`) is still a plain
 * HTML form until the page has hydrated: submitted before then, the browser
 * sends it with the form's own method, which is `GET` unless it says
 * otherwise, and puts every field (an email address, a password, a code) in
 * the address, where the history, the logs and the `Referer` keep it. So each
 * `<form>` in `src/` either names a React action (`action={...}`, which React
 * renders as a `POST` or as an address that sends nothing) or says
 * `method="post"`. A `POST` before hydration only renders the page again.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import sourceFiles from '../tests/source-files';

/** The repository root, so paths in messages read like `src/app/...`. */
const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * Whether a form's attributes keep it from being sent with a `GET`: an
 * `action` of any kind, or `method="post"`. A spread (`{...props}`) proves
 * nothing, so it doesn't count.
 *
 * @param attributes - The form's attributes.
 * @returns Whether the form posts.
 */
function postsOrHasAction(attributes: ts.JsxAttributes): boolean {
  return attributes.properties.some((attribute) => {
    if (!ts.isJsxAttribute(attribute)) {
      return false;
    }
    const name = attribute.name.getText();
    if (name === 'action') {
      return true;
    }
    const value = attribute.initializer;
    return name === 'method' && value !== undefined && ts.isStringLiteral(value)
      ? value.text.toLowerCase() === 'post'
      : false;
  });
}

/**
 * Parses a TSX source.
 *
 * @param file - The file's path, for the parser's messages.
 * @param text - Its source.
 * @returns The parsed file.
 */
function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

/**
 * Finds the forms in a source that a submit before hydration would send with
 * a `GET`.
 *
 * @param source - The parsed source.
 * @returns The line (from 1) where each such form starts.
 */
function formsThatMayGet(source: ts.SourceFile): number[] {
  const found: number[] = [];
  /**
   * Notes a form that may get, then looks inside the node.
   *
   * @param node - The node.
   */
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText() === 'form' &&
      !postsOrHasAction(node.attributes)
    ) {
      found.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('forms', () => {
  it('finds a form that would send its fields in the address', () => {
    /**
     * Whether a piece of markup holds a form that may get.
     *
     * @param markup - The markup.
     * @returns Whether it does.
     */
    const mayGet = (markup: string) =>
      formsThatMayGet(parse('fixture.tsx', `const form = ${markup};`)).length > 0;

    expect(mayGet('<form onSubmit={submit}><input /></form>')).toBe(true);
    expect(mayGet('<form method="get" onSubmit={submit} />')).toBe(true);
    expect(mayGet('<form method={method} onSubmit={submit} />')).toBe(true);
    expect(mayGet('<form {...props} />')).toBe(true);
    expect(mayGet('<form method="post" onSubmit={submit} />')).toBe(false);
    expect(mayGet('<form method="POST" onSubmit={submit} />')).toBe(false);
    expect(mayGet('<form action={formAction} onSubmit={onSubmit} />')).toBe(false);
  });

  it('never fall back to a GET before the page has hydrated', () => {
    const files = sourceFiles(path.join(ROOT, 'src'), /\.tsx$/);
    expect(files.length).toBeGreaterThan(0);
    expect(
      files.flatMap((file) =>
        formsThatMayGet(parse(file, readFileSync(file, 'utf8'))).map(
          (line) => `${path.relative(ROOT, file)}:${line}`,
        ),
      ),
    ).toEqual([]);
  });
});
