/**
 * @file Tests for the actions of a task's Checklist card: each sends the
 * form's fields to its service (ticking as `yes` or `no`, whatever else is
 * sent), refreshes the page and confirms; a refusal says why and refreshes
 * nothing, but for an edit someone else's change came before, which
 * refreshes the page to show it. The services' own rules are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  addChecklistItem,
  editChecklistItem,
  moveChecklistItem,
  removeChecklistItem,
  tickChecklistItem,
} from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import {
  addChecklistItemAction,
  editChecklistItemAction,
  moveChecklistItemAction,
  removeChecklistItemAction,
  tickChecklistItemAction,
} from './checklist-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({
  addChecklistItem: vi.fn(),
  editChecklistItem: vi.fn(),
  moveChecklistItem: vi.fn(),
  removeChecklistItem: vi.fn(),
  tickChecklistItem: vi.fn(),
}));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

/** The item the forms name. */
const ITEM = '019b0000-0000-7000-8000-000000000001';

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(worker);
  vi.mocked(addChecklistItem).mockReset();
  vi.mocked(editChecklistItem).mockReset();
  vi.mocked(moveChecklistItem).mockReset();
  vi.mocked(removeChecklistItem).mockReset();
  vi.mocked(tickChecklistItem).mockReset();
});

describe('addChecklistItemAction', () => {
  it('adds the item typed, and confirms', async () => {
    vi.mocked(addChecklistItem).mockResolvedValue({ changed: true });

    expect(
      await addChecklistItemAction(null, form({ task: 'WR-12', text: 'Pick the photos' })),
    ).toEqual({ ok: true, message: 'Item added.' });

    expect(addChecklistItem).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      text: 'Pick the photos',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why an item was refused, and refreshes nothing', async () => {
    vi.mocked(addChecklistItem).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.checklist.full', { maximum: 50 }),
    );

    expect(await addChecklistItemAction(null, form({ task: 'WR-12', text: 'One more' }))).toEqual({
      ok: false,
      message: expect.stringContaining('50'),
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('tickChecklistItemAction', () => {
  it.each([
    ['yes', 'yes', 'Item ticked.'],
    ['no', 'no', 'Item unticked.'],
    ['anything else', 'no', 'Item unticked.'],
  ])('sends %s as %s, and says what it did', async (sent, checked, message) => {
    vi.mocked(tickChecklistItem).mockResolvedValue({ changed: true });

    expect(
      await tickChecklistItemAction(
        null,
        form({ task: 'WR-12', item: ITEM, checked: sent === 'anything else' ? 'on' : sent }),
      ),
    ).toEqual({ ok: true, message });

    expect(tickChecklistItem).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      item: ITEM,
      checked,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says nothing changed when the item was as wanted already', async () => {
    vi.mocked(tickChecklistItem).mockResolvedValue({ changed: false });

    expect(
      await tickChecklistItemAction(null, form({ task: 'WR-12', item: ITEM, checked: 'yes' })),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
  });
});

describe('editChecklistItemAction', () => {
  it('sends the new text with the one the dialog started from', async () => {
    vi.mocked(editChecklistItem).mockResolvedValue({ changed: true });

    expect(
      await editChecklistItemAction(
        null,
        form({ task: 'WR-12', item: ITEM, text: 'Pick six photos', was: 'Pick the photos' }),
      ),
    ).toEqual({ ok: true, message: 'Item saved.' });

    expect(editChecklistItem).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      item: ITEM,
      text: 'Pick six photos',
      was: 'Pick the photos',
    });
  });

  it('says so when the item changed meanwhile, and refreshes the page to show it', async () => {
    vi.mocked(editChecklistItem).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.checklist.changed'),
    );

    expect(
      await editChecklistItemAction(
        null,
        form({ task: 'WR-12', item: ITEM, text: 'Pick six photos', was: 'Pick photos' }),
      ),
    ).toEqual({
      ok: false,
      message:
        'Someone changed this item in the meantime. Close this dialog to see it, then edit it again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes nothing for any other refusal', async () => {
    vi.mocked(editChecklistItem).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.checklist.gone'),
    );

    expect(
      await editChecklistItemAction(
        null,
        form({ task: 'WR-12', item: ITEM, text: 'Pick six photos', was: 'Pick photos' }),
      ),
    ).toEqual({ ok: false, message: 'That item isn’t on the checklist anymore.' });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('moveChecklistItemAction', () => {
  it('moves the item the way the form says', async () => {
    vi.mocked(moveChecklistItem).mockResolvedValue({ changed: true });

    expect(
      await moveChecklistItemAction(null, form({ task: 'WR-12', item: ITEM, direction: 'down' })),
    ).toEqual({ ok: true, message: 'Item moved.' });

    expect(moveChecklistItem).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      item: ITEM,
      direction: 'down',
    });

    vi.mocked(moveChecklistItem).mockResolvedValue({ changed: false });
    expect(
      await moveChecklistItemAction(null, form({ task: 'WR-12', item: ITEM, direction: 'up' })),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
  });
});

describe('removeChecklistItemAction', () => {
  it('removes the item, and confirms', async () => {
    vi.mocked(removeChecklistItem).mockResolvedValue({ changed: true });

    expect(await removeChecklistItemAction(null, form({ task: 'WR-12', item: ITEM }))).toEqual({
      ok: true,
      message: 'Item removed.',
    });

    expect(removeChecklistItem).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      item: ITEM,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
