/**
 * @file Tests for the frames of a stack as the error log stores them (`stack-frames.ts`).
 */
import { describe, expect, it } from 'vitest';

import { CUT_MARK } from './cut-text';
import {
  type CodePosition,
  formatStackFrames,
  framePosition,
  type StackFrameOptions,
  stackFrameLines,
} from './stack-frames';

const ROOT = '/app';

/**
 * A stack as V8 writes it.
 *
 * @param header - Its first line(s): the name and message.
 * @param frames - Its frames, without `at`.
 * @returns The stack.
 */
function stackOf(header: string, frames: string[]): string {
  return [header, ...frames.map((frame) => `    at ${frame}`)].join('\n');
}

/**
 * The frames of a stack as they're stored.
 *
 * @param stack - The stack.
 * @param message - The error's message.
 * @param options - Anything other than the app at `/app` with room for 4,000 characters.
 * @returns The stored frames.
 */
function stored(
  stack: unknown,
  message: unknown,
  options: Partial<StackFrameOptions> = {},
): string | null {
  const lines = stackFrameLines(stack, message);
  return lines && formatStackFrames(lines, { root: ROOT, length: 4000, ...options });
}

describe('stackFrameLines and formatStackFrames', () => {
  it('keep the frames, without the message, with paths relative to the app', () => {
    const stack = stackOf('TypeError: x is undefined', [
      'loadTasks (file:///app/src/server/tasks/list.ts:42:7)',
      'async Page (turbopack:///[project]/src/app/(app)/tasks/page.tsx:18:3)',
      'process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      'new Board (/app/src/lib/board.ts:3:9)',
      'async Promise.all (index 1)',
      '/app/src/server/jobs/tick.ts:7:1',
      '/srv/elsewhere/x.js:1:1',
    ]);

    expect(stored(stack, 'x is undefined')).toBe(
      [
        'at loadTasks (src/server/tasks/list.ts:42:7)',
        'at async Page (src/app/(app)/tasks/page.tsx:18:3)',
        'at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
        'at new Board (src/lib/board.ts:3:9)',
        'at async Promise.all (index 1)',
        'at src/server/jobs/tick.ts:7:1',
        'at /srv/elsewhere/x.js:1:1',
      ].join('\n'),
    );
  });

  it('never take a line of the message for a frame', () => {
    const message = 'Failed query: select $1\nparams: \n    at jane@adiutor.test';
    const stack = stackOf(`Error: ${message}`, ['run (/app/src/server/db.ts:9:1)']);

    expect(stored(stack, message)).toBe('at run (src/server/db.ts:9:1)');
  });

  it('never keep a name that could come from a value, or a line of another shape', () => {
    const stack = stackOf('Error: failed', [
      'Object.fn [as bob@adiutor.test] (/app/src/a.ts:1:2)',
      'Object.jane@adiutor.test (/app/src/a.ts:3:4)',
      'Object.<anonymous> (/app/src/a.ts:5:6)',
      'fn (eval at run (/app/src/a.ts:7:8), <anonymous>:1:1)',
      'something else entirely',
      // A computed name that looks like a frame, or holds parentheses or a `]`, stays a name.
      'Object.x (/srv/jane@adiutor.test:1:2) y (/app/src/a.ts:9:1)',
      'Object.Jane Doe (Acme) (/app/src/a.ts:10:1)',
      'Object.fn [as a]b] (/app/src/a.ts:11:1)',
      'Object.get value [as value] (/app/src/a.ts:12:1)',
      'Board.#move (/app/src/a.ts:13:1)',
    ]);

    const frames = stored(stack, 'failed');

    expect(frames).toBe(
      [
        'at Object.fn (src/a.ts:1:2)',
        'at <anonymous> (src/a.ts:3:4)',
        'at Object.<anonymous> (src/a.ts:5:6)',
        'at <anonymous> (src/a.ts:9:1)',
        'at <anonymous> (src/a.ts:10:1)',
        'at <anonymous> (src/a.ts:11:1)',
        'at Object.get value (src/a.ts:12:1)',
        'at Board.#move (src/a.ts:13:1)',
      ].join('\n'),
    );
    expect(frames).not.toMatch(/adiutor\.test|Jane|Acme|srv/);
  });

  it('store nothing when the message isn’t in the stack, there are no frames or either isn’t text', () => {
    const stack = stackOf('Error: something else', ['run (/app/src/server/db.ts:9:1)']);

    expect(stored(stack, 'jane@adiutor.test')).toBeNull();
    expect(stored('Error: no frames', 'no frames')).toBeNull();
    expect(stored(undefined, 'x')).toBeNull();
    // A library's `prepareStackTrace` can leave call sites in `stack`, and a message can be anything.
    expect(stored(['at run (/app/src/server/db.ts:9:1)'], '')).toBeNull();
    expect(stored(stack, Symbol('x'))).toBeNull();
  });

  it('store nothing for a message shortened after the stack was written', () => {
    const stack = stackOf('Error: Moved to 12:30:45 by jane', ['run (/app/src/a.ts:1:1)']);

    // Its end isn't followed by a line break, so what's left of the message never passes for a frame.
    expect(stored(stack, 'Moved to 12')).toBeNull();
  });

  it('take the first line as the header of an error without a message', () => {
    const stack = stackOf('Error', ['run (/app/src/server/db.ts:9:1)']);

    expect(stored(stack, '')).toBe('at run (src/server/db.ts:9:1)');
  });

  it('make Windows paths relative too', () => {
    const stack = stackOf('Error: failed', [
      'load (C:\\app\\src\\server\\x.ts:4:2)',
      'file:///C:/app/src/lib/y.ts:1:1',
    ]);

    expect(stored(stack, 'failed', { root: 'C:\\app' })).toBe(
      ['at load (src/server/x.ts:4:2)', 'at src/lib/y.ts:1:1'].join('\n'),
    );
  });

  it('decode an address before making it relative', () => {
    const stack = stackOf('Error: failed', ['run (file:///app/src/my%20file.ts:1:1)']);

    expect(stored(stack, 'failed')).toBe('at run (src/my file.ts:1:1)');
  });

  it('put each frame at the place it came from, when the mapper knows it', () => {
    const stack = stackOf('Error: failed', [
      'u (/app/.next/server/chunks/ssr/a.js:1:16850)',
      '/app/.next/server/chunks/ssr/b.js:2:3228',
      'async Promise.all (index 1)',
      'pg (/app/node_modules/pg/lib/client.js:545:17)',
    ]);
    const sources: Record<string, string> = {
      '/app/.next/server/chunks/ssr/a.js': '/app/src/server/audit.ts',
      '/app/.next/server/chunks/ssr/b.js': 'turbopack:///[project]/src/server/pagination.ts',
    };
    /**
     * A mapper that knows the two chunks: 100 lines further down, column 7.
     *
     * @param position - The place in a chunk.
     * @param position.file - Its file.
     * @param position.line - Its line.
     * @returns The place in its source, if it's one of the two.
     */
    const mapPosition = ({ file, line }: CodePosition): CodePosition | undefined => {
      const source = sources[file];
      return source ? { file: source, line: line + 100, column: 7 } : undefined;
    };

    expect(stored(stack, 'failed', { mapPosition })).toBe(
      [
        'at u (src/server/audit.ts:101:7)',
        'at src/server/pagination.ts:102:7',
        'at async Promise.all (index 1)',
        'at pg (node_modules/pg/lib/client.js:545:17)',
      ].join('\n'),
    );
  });

  it('keep a stack that just fits whole', () => {
    const frames = ['a (/app/src/a.ts:1:1)', 'b (/app/src/b.ts:2:2)'];
    const whole = 'at a (src/a.ts:1:1)\nat b (src/b.ts:2:2)';

    expect(stored(stackOf('Error: x', frames), 'x', { length: whole.length })).toBe(whole);
  });

  it('store nothing when not even the first frame fits', () => {
    const stack = stackOf('Error: x', ['a (/app/src/a.ts:1:1)']);

    expect(stored(stack, 'x', { length: 10 })).toBeNull();
  });

  it('keep whole frames up to the length and mark a cut stack', () => {
    const frames = Array.from(
      { length: 50 },
      (_, index) => `step${index} (/app/src/a.ts:${index}:1)`,
    );
    const kept = stored(stackOf('Error: deep', frames), 'deep', { length: 200 }) ?? '';

    const lines = kept.split('\n');
    expect(kept.length).toBeLessThanOrEqual(200);
    expect(lines.at(-1)).toBe(CUT_MARK);
    expect(lines.slice(0, -1).every((line) => /^at step\d+ \(src\/a\.ts:\d+:1\)$/.test(line))).toBe(
      true,
    );
  });
});

describe('framePosition', () => {
  it('gives the place a frame names in a file, and nothing for any other location', () => {
    expect(framePosition('at async u (/app/.next/server/chunks/ssr/a.js:1:16850)')).toEqual({
      file: '/app/.next/server/chunks/ssr/a.js',
      line: 1,
      column: 16850,
    });
    expect(framePosition('at async Promise.all (index 1)')).toBeUndefined();
    expect(framePosition('something else')).toBeUndefined();
  });
});
