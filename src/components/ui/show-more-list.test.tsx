/**
 * @file Tests for the list that shows more: its first items and a button for
 * the rest, which expands it in place, goes away and hands focus to the first
 * item it added; the items that matter shown wherever they are in the order; no
 * button when there's nothing more to show.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import ShowMoreList from './show-more-list';

/**
 * Items with a button each.
 *
 * @param count - How many.
 * @returns The items.
 */
function items(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    key: String(index + 1),
    content: <button type="button">{`File ${index + 1}`}</button>,
  }));
}

describe('ShowMoreList', () => {
  it('shows the first items, then the rest in place, with focus on the first one added', async () => {
    const user = userEvent.setup();
    render(<ShowMoreList label="Files" shown={5} moreLabel="Show all 7 files" items={items(7)} />);
    const list = screen.getByRole('list', { name: 'Files' });
    expect(list.children).toHaveLength(5);

    await user.click(screen.getByRole('button', { name: 'Show all 7 files' }));

    expect(list.children).toHaveLength(7);
    expect(screen.queryByRole('button', { name: 'Show all 7 files' })).toBeNull();
    expect(screen.getByRole('button', { name: 'File 6' })).toHaveFocus();
  });

  it('always shows the items that matter, and puts the rest in their own places among them', async () => {
    const user = userEvent.setup();
    /**
     * Four items, of which some always show.
     *
     * @param keys - Their keys.
     * @returns The items.
     */
    const matters = (keys: string[]) =>
      items(4).map((item) => ({ ...item, always: keys.includes(item.key) }));
    const { rerender } = render(
      <ShowMoreList label="Files" moreLabel="Show all 4 files" items={matters(['1', '3'])} />,
    );
    const list = screen.getByRole('list', { name: 'Files' });
    expect(list).toHaveTextContent('File 1File 3');

    await user.click(screen.getByRole('button', { name: 'Show all 4 files' }));
    expect(list).toHaveTextContent('File 1File 2File 3File 4');
    expect(screen.getByRole('button', { name: 'File 2' })).toHaveFocus();

    // One that starts to matter stays where it is, with its focus.
    rerender(
      <ShowMoreList label="Files" moreLabel="Show all 4 files" items={matters(['1', '2', '3'])} />,
    );
    expect(list).toHaveTextContent('File 1File 2File 3File 4');
    expect(screen.getByRole('button', { name: 'File 2' })).toHaveFocus();
  });

  it('focuses the first item added itself when nothing in it takes focus', async () => {
    const user = userEvent.setup();
    const texts = ['One', 'Two'].map((text) => ({ key: text, content: <p>{text}</p> }));
    render(<ShowMoreList label="Kinds" shown={1} moreLabel="Show all 2 kinds" items={texts} />);

    await user.click(screen.getByRole('button', { name: 'Show all 2 kinds' }));

    expect(screen.getAllByRole('listitem')[1]).toHaveFocus();
  });

  it('has no button when it shows everything already', () => {
    render(<ShowMoreList label="Files" shown={5} moreLabel="Show all 5 files" items={items(5)} />);

    expect(screen.getByRole('list', { name: 'Files' }).children).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });
});
