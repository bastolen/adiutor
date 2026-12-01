/**
 * @file The Markdown reader the editor gives Tiptap: marked, the one every
 * editor shares, with a `use()` that adds each reader extension only once.
 *
 * Tiptap's Markdown extension adds its reader extensions (task lists, ordered
 * lists, tables) to the reader it's given again for every editor that's made,
 * and marked keeps every copy: reading a text grew slower with every editor
 * (half a second for a long text after 500 editors), and a field makes a new
 * editor each time its page is shown again. Every editor reads with the same
 * extensions, so the first copy of each is all it takes. Loaded only with the
 * editor (`MarkdownField`'s `import()`).
 */
import { MarkdownManager } from '@tiptap/markdown';

/**
 * Marked as Tiptap reads with it: the copy its Markdown extension imports
 * itself, so the two never part ways. A manager made with nothing to register
 * and no options only holds it.
 */
export const sharedMarked = new MarkdownManager({ extensions: [] }).instance;

/** What a call to marked's `use()` adds. */
type MarkedExtension = Parameters<typeof sharedMarked.use>[number];

/** One reader extension or renderer of marked. */
type ReaderExtension = NonNullable<MarkedExtension['extensions']>[number];

/** The names of the reader extensions (tokenizers) the shared reader holds. */
const registered = new Set<string>();

/**
 * Whether a reader extension is a tokenizer the shared reader holds already,
 * by its name.
 *
 * @param extension - The extension.
 * @returns Whether it's held.
 */
const isRegistered = (extension: ReaderExtension) =>
  'tokenizer' in extension && registered.has(extension.name);

/**
 * The editor's Markdown reader: marked, shared by every editor, with each
 * reader extension (tokenizer) added once, by its name, however often it's
 * handed over. A name counts only once marked has taken it. Everything else,
 * renderers, tokenizer overrides and options included, is marked's own.
 */
const editorMarked: typeof sharedMarked = new Proxy(sharedMarked, {
  /**
   * Gives marked's own property, but a `use()` that skips what's registered.
   *
   * @param target - Marked.
   * @param property - The property asked for.
   * @returns The property.
   */
  get(target, property) {
    if (property !== 'use') {
      return Reflect.get(target, property);
    }
    /**
     * Adds the reader extensions marked doesn't hold yet.
     *
     * @param extensions - What to add.
     * @returns The reader, as `use()` does.
     */
    return (...extensions: MarkedExtension[]) => {
      const added = extensions.map((extension) => ({
        ...extension,
        extensions: extension.extensions?.filter((reader) => !isRegistered(reader)),
      }));
      target.use(...added);
      added.forEach(({ extensions: readers }) => {
        readers?.forEach((reader) => {
          if ('tokenizer' in reader) {
            registered.add(reader.name);
          }
        });
      });
      return editorMarked;
    };
  },
});

export default editorMarked;
