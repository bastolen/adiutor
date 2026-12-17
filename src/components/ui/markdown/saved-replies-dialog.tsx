/**
 * @file The Saved replies button of a Markdown field, on the right of its
 * label, and the dialog it
 * opens (decision 0074): a searchable list of the staff member's own replies
 * and the shared ones, with their placeholders filled in for the request.
 * Choosing one puts it in at the cursor; Save as a reply keeps the field's
 * text as one of their own. It knows nothing of the editor: what's chosen
 * goes back to the field, which has the editor put it in.
 */
'use client';

import { MessageSquareText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from 'react';

import type { ActionResult } from '@/lib/action-result';
import cn from '@/lib/cn';
import { SAVED_REPLY_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import Alert from '../alert';
import Button from '../button';
import Modal from '../modal';
import { foldForSearch, movedIndex } from '../select-option-list';
import { highlightedItem } from '../styles';
import TextField from '../text-field';
import { useToast } from '../toast';
import { useTransientState } from '../use-transient-state';

/** A saved reply as the list offers it. */
export interface SavedReplyOption {
  /** Its ID. */
  id: string;
  /** What it's found by. */
  title: string;
  /** Its text, in Markdown, with its placeholders filled in for the request. */
  text: string;
  /** A short excerpt of its text, as plain text. */
  excerpt: string;
}

/** The replies the list offers, in its two groups. */
export interface SavedReplyOptions {
  /** The staff member's own. */
  own: SavedReplyOption[];
  /** The shared ones. */
  shared: SavedReplyOption[];
}

/** Where a field's saved replies come from, and where a new one goes. */
export interface SavedRepliesSource {
  /**
   * Loads the replies for the field's request.
   *
   * @returns The replies, or `null` when they couldn't be loaded.
   */
  load: () => Promise<SavedReplyOptions | null>;
  /**
   * Keeps a text as one of the staff member's own replies.
   *
   * @param title - Its title.
   * @param body - Its text, in Markdown.
   * @returns Whether it was kept, with what to say.
   */
  save: (title: string, body: string) => Promise<ActionResult>;
}

/** What the dialog shows: the list, or the form that saves the field's text. */
type View = 'list' | 'save';

/**
 * The form that keeps the field's text as one of the staff member's own
 * replies. A refusal stays in the dialog, without a toast: a toast would take
 * the first Escape from the dialog.
 *
 * @param props - Component props.
 * @param props.text - The field's text.
 * @param props.save - Keeps it.
 * @param props.onSaved - Called with the confirmation once it's kept.
 * @param props.onBack - Called to go back to the list.
 */
function SaveForm({
  text,
  save,
  onSaved,
  onBack,
}: {
  text: string;
  save: SavedRepliesSource['save'];
  onSaved: (message: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('common.markdown.savedReplies');
  const [title, setTitle] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /**
   * Keeps the text under the title that was typed.
   *
   * @param event - The submit event.
   */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The dialog is rendered elsewhere on the page, but its events still reach the form the
    // field is in: this submit isn't that form's.
    event.stopPropagation();
    if (busy) {
      return;
    }
    setBusy(true);
    save(title, text).then(
      (result) => {
        setBusy(false);
        if (result.ok) {
          onSaved(result.message ?? t('saved'));
        } else {
          setRefusal(result.message);
        }
      },
      () => {
        setBusy(false);
        setRefusal(t('saveFailed'));
      },
    );
  };

  return (
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-4">
      {refusal && <Alert tone="error">{refusal}</Alert>}
      <TextField
        label={t('titleLabel')}
        description={t('titleHint')}
        maxLength={SAVED_REPLY_TITLE_MAX_LENGTH}
        // The button that opened the form is gone: the field it asks for takes the focus.
        autoFocus
        autoComplete="off"
        required
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          {t('back')}
        </Button>
        <Button type="submit" loading={busy}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * The Saved replies button and its dialog. The list loads each time the
 * dialog opens, so a reply saved elsewhere is there. The search looks in the
 * titles and the texts (case and accents aside); the arrow keys, Home, End,
 * PageUp and PageDown move through the replies from the search field, which
 * keeps the focus, and Enter or a click puts the reply in. The text gets the
 * focus back with it; a dialog closed without a choice gives the button the
 * focus back.
 *
 * @param props - Component props.
 * @param props.source - Where the replies come from.
 * @param props.text - The field's text, for Save as a reply.
 * @param props.disabled - Whether the button is switched off (no editor yet).
 * @param props.onInsert - Called with the chosen reply's text, once the dialog has closed.
 */
export default function SavedRepliesDialog({
  source,
  text,
  disabled,
  onInsert,
}: {
  source: SavedRepliesSource;
  text: string;
  disabled: boolean;
  onInsert: (markdown: string) => void;
}) {
  const t = useTranslations('common.markdown.savedReplies');
  const toast = useToast();
  const listId = useId();
  const [open, setOpen] = useTransientState(false);
  const [view, setView] = useState<View>('list');
  const [replies, setReplies] = useState<SavedReplyOptions | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // The reply chosen, until the dialog has closed.
  const chosen = useRef<string | null>(null);
  // Which opening's load is current: a slower earlier one is ignored.
  const loads = useRef(0);
  // The Save as a reply button, which takes the focus back from the form when there's no search.
  const saveAsButton = useRef<HTMLButtonElement>(null);

  const typed = foldForSearch(query.trim());
  /**
   * Whether a reply matches the search.
   *
   * @param reply - The reply.
   * @returns Whether its title or text holds what's typed.
   */
  const matches = (reply: SavedReplyOption) =>
    typed === '' || foldForSearch(`${reply.title}\n${reply.text}`).includes(typed);
  const groups = [
    { key: 'own', heading: t('own'), options: (replies?.own ?? []).filter(matches) },
    { key: 'shared', heading: t('shared'), options: (replies?.shared ?? []).filter(matches) },
  ].filter(({ options }) => options.length > 0);
  const shown = groups.flatMap(({ options }) => options);
  const none = replies !== null && replies.own.length === 0 && replies.shared.length === 0;
  const activeReply = shown[Math.min(active, shown.length - 1)];

  /**
   * Opens the dialog on its list, and loads the replies afresh.
   */
  const openDialog = () => {
    setView('list');
    setQuery('');
    setActive(0);
    setFailed(false);
    setReplies(null);
    setOpen(true);
    loads.current += 1;
    const load = loads.current;
    source.load().then(
      (loaded) => {
        if (load === loads.current) {
          setReplies(loaded);
          setFailed(loaded === null);
        }
      },
      () => {
        if (load === loads.current) {
          setFailed(true);
        }
      },
    );
  };

  /**
   * Puts a reply in: the dialog closes, and passes it on as it does.
   *
   * @param reply - The reply.
   */
  const choose = (reply: SavedReplyOption) => {
    chosen.current = reply.text;
    setOpen(false);
  };

  /**
   * Moves through the replies from the search field, and puts the active one in on Enter.
   *
   * @param event - The key press.
   */
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (activeReply) {
        choose(activeReply);
      }
      return;
    }
    const moved = movedIndex(event.key, active, shown.length);
    if (moved !== undefined) {
      event.preventDefault();
      setActive(moved);
    }
  };

  /**
   * Passes the chosen reply on at the moment the dialog would give the
   * button the focus back: putting it in gives the text the focus.
   *
   * @returns `false` when nothing was chosen.
   */
  const passChoice = () => {
    const markdown = chosen.current;
    if (markdown === null) {
      return false;
    }
    chosen.current = null;
    onInsert(markdown);
    return true;
  };

  /**
   * The option's ID, for the search field's active descendant.
   *
   * @param reply - The reply.
   * @returns Its element's ID.
   */
  const optionId = (reply: SavedReplyOption) => `${listId}-${reply.id}`;

  return (
    <>
      <Button variant="ghost" size="sm" disabled={disabled} onClick={openDialog}>
        <MessageSquareText aria-hidden="true" />
        {t('button')}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={view === 'list' ? t('title') : t('saveTitle')}
        description={view === 'list' ? t('description') : t('saveDescription')}
        size="wide"
        finalFocus={passChoice}
      >
        {view === 'save' ? (
          <SaveForm
            text={text}
            save={source.save}
            onSaved={(message) => {
              toast?.(message);
              setOpen(false);
            }}
            onBack={() => {
              setView('list');
              // The search takes the focus as it comes back; without one, the button that opened
              // the form does.
              requestAnimationFrame(() => {
                if (!document.activeElement?.closest('[role="dialog"] input')) {
                  saveAsButton.current?.focus();
                }
              });
            }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {failed && <Alert tone="error">{t('failed')}</Alert>}
            {!failed && replies === null && (
              <p role="status" className="text-sm text-muted-foreground">
                {t('loading')}
              </p>
            )}
            {none && (
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-foreground">{t('emptyTitle')}</p>
                <p className="text-sm text-muted-foreground">{t('emptyDescription')}</p>
              </div>
            )}
            {replies !== null && !none && (
              <>
                <TextField
                  label={t('search')}
                  type="search"
                  // It's there once the list has loaded, in the dialog that was just opened to pick.

                  autoFocus
                  autoComplete="off"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onSearchKey}
                  role="combobox"
                  aria-expanded={shown.length > 0}
                  aria-controls={shown.length > 0 ? listId : undefined}
                  aria-autocomplete="list"
                  aria-activedescendant={activeReply ? optionId(activeReply) : undefined}
                />
                {shown.length === 0 ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {t('noMatch')}
                  </p>
                ) : (
                  <div
                    id={listId}
                    role="listbox"
                    aria-label={t('title')}
                    className="flex max-h-80 flex-col gap-3 overflow-y-auto"
                  >
                    {groups.map((group) => (
                      <div
                        key={group.key}
                        role="group"
                        aria-labelledby={`${listId}-${group.key}`}
                        className="flex flex-col gap-1"
                      >
                        <p
                          id={`${listId}-${group.key}`}
                          className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
                        >
                          {group.heading}
                        </p>
                        {group.options.map((reply) => {
                          const isActive = reply === activeReply;
                          return (
                            // The search field keeps the focus and handles the keys; a click picks.
                            // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The keys are the search field's, which points at this option (aria-activedescendant).
                            <div
                              key={reply.id}
                              id={optionId(reply)}
                              role="option"
                              aria-selected={isActive}
                              tabIndex={-1}
                              onClick={() => choose(reply)}
                              data-highlighted={isActive ? '' : undefined}
                              onMouseDown={(event) => event.preventDefault()}
                              onPointerMove={() => setActive(shown.indexOf(reply))}
                              className={cn('cursor-pointer rounded-md px-3 py-2', highlightedItem)}
                            >
                              <span className="block text-sm font-medium wrap-anywhere text-foreground">
                                {reply.title}
                              </span>
                              <span className="block text-sm wrap-anywhere text-muted-foreground">
                                {reply.excerpt}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="flex justify-end border-t border-border pt-4">
              <Button
                ref={saveAsButton}
                variant="secondary"
                disabled={text.trim() === ''}
                onClick={() => setView('save')}
              >
                {t('saveAs')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
