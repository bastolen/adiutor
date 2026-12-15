/**
 * @file Tests for the filter menu: its button, the choices as links with the
 * current one checked, and the keyboard behaviour that Radix brings; and for
 * the menu of a filter that takes several choices, whose button says what's
 * chosen.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import renderInLocale from '../../../tests/i18n/render';
import FilterMenu, { FilterChecksMenu, type FilterOption } from './filter-menu';

/**
 * The types of requests to filter by.
 *
 * @param current - The value of the current choice (`''` for all).
 * @returns The choices.
 */
function typeOptions(current = ''): FilterOption[] {
  return [
    { value: '', label: 'All', href: '/requests' },
    { value: 'hotfix', label: 'Hotfix', href: '/requests?type=hotfix' },
    { value: 'bug', label: 'Bug', href: '/requests?type=bug' },
  ].map((option) => ({ ...option, current: option.value === current }));
}

describe('FilterMenu', () => {
  it('names what it filters by while everything shows', () => {
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions()} />);

    const trigger = screen.getByRole('button', { name: 'Type' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('says what is chosen once the list is filtered', () => {
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions('bug')} />);

    expect(screen.getByRole('button', { name: 'Type: Bug' })).toBeInTheDocument();
  });

  it('cuts a long choice with "…" past 256px, keeping all of it in its name', () => {
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions('bug')} />);

    const trigger = screen.getByRole('button', { name: 'Type: Bug' });
    expect(trigger).toHaveClass('min-w-0', 'whitespace-nowrap', 'sm:max-w-64');
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(screen.getByText('Type: Bug')).toHaveClass('truncate');
  });

  it('lists every choice as a menu radio item that links to its page, the current one checked', async () => {
    const user = userEvent.setup();
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions('hotfix')} />);

    await user.click(screen.getByRole('button', { name: 'Type: Hotfix' }));

    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('Filter by type')).toBeInTheDocument();
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items.map((item) => [item.textContent, item.getAttribute('href')])).toEqual([
      ['All', '/requests'],
      ['Hotfix', '/requests?type=hotfix'],
      ['Bug', '/requests?type=bug'],
    ]);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('closes as soon as a choice is made', async () => {
    const user = userEvent.setup();
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions()} />);

    await user.click(screen.getByRole('button', { name: 'Type' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bug' }));

    // Following the link is the browser's and Next's work; the menu is gone meanwhile.
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens with the keyboard, moves with the arrow keys and closes with Escape, back on its button', async () => {
    const user = userEvent.setup();
    render(<FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions()} />);

    const trigger = screen.getByRole('button', { name: 'Type' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Hotfix' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it.each(['nl-NL', 'es-ES'] as const)('joins the filter and its choice in %s too', (locale) => {
    renderInLocale(
      locale,
      <FilterMenu label="Type" menuLabel="Filter by type" options={typeOptions('bug')} />,
    );

    expect(screen.getByRole('button', { name: 'Type: Bug' })).toBeInTheDocument();
  });
});

/**
 * Tags to filter by.
 *
 * @param chosen - The keys of the tags chosen.
 * @returns The choices.
 */
function tagOptions(chosen: string[]) {
  return [
    { value: 'billing', label: 'Billing' },
    { value: 'onboarding', label: 'Onboarding' },
    { value: 'urgent', label: 'Urgent' },
  ].map((option) => ({
    ...option,
    href: `/requests?tags=${option.value}`,
    checked: chosen.includes(option.value),
  }));
}

describe('FilterChecksMenu', () => {
  it.each([
    [[], 'Tags'],
    [['onboarding'], 'Tags: Onboarding'],
    [['billing', 'urgent'], 'Tags: Billing +1'],
    [['billing', 'onboarding', 'urgent'], 'Tags: Billing +2'],
  ])('with %j chosen, says %s', (chosen, name) => {
    render(
      <FilterChecksMenu
        label="Tags"
        menuLabel="Filter by tags"
        options={tagOptions(chosen)}
        clearLabel="Clear tags"
        clearHref="/requests"
      />,
    );

    expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // Like a single choice, a long one ends in "…" past 256px.
    expect(screen.getByRole('button', { name })).toHaveClass('sm:max-w-64');
    expect(screen.getByText(name)).toHaveClass('truncate');
  });

  it('lists the choices with their state, the note and the Clear link', async () => {
    const user = userEvent.setup();
    render(
      <FilterChecksMenu
        label="Tags"
        menuLabel="Filter by tags"
        options={tagOptions(['urgent'])}
        clearLabel="Clear tags"
        clearHref="/requests"
        limitNote="Up to 5 tags at a time."
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Tags: Urgent' }));

    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('Filter by tags')).toBeInTheDocument();
    expect(within(menu).getByText('Up to 5 tags at a time.')).toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole('menuitemcheckbox')
        .map((item) => item.getAttribute('aria-checked')),
    ).toEqual(['false', 'false', 'true']);
    expect(within(menu).getByRole('menuitem', { name: 'Clear tags' })).toHaveAttribute(
      'href',
      '/requests',
    );
  });

  it('closes as soon as a choice is made', async () => {
    const user = userEvent.setup();
    render(
      <FilterChecksMenu
        label="Tags"
        menuLabel="Filter by tags"
        options={tagOptions([])}
        clearLabel="Clear tags"
        clearHref="/requests"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Tags' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Billing' }));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it.each(['nl-NL', 'es-ES'] as const)('says how many more are chosen in %s too', (locale) => {
    renderInLocale(
      locale,
      <FilterChecksMenu
        label="Tags"
        menuLabel="Filter by tags"
        options={tagOptions(['billing', 'urgent'])}
        clearLabel="Clear tags"
        clearHref="/requests"
      />,
    );

    expect(screen.getByRole('button', { name: 'Tags: Billing +1' })).toBeInTheDocument();
  });
});
