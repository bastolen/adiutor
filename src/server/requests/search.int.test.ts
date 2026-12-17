/**
 * @file Integration tests for the search of what's written on requests: what
 * a search finds in descriptions, replies and internal notes, for whom, and
 * where the list says it found a request.
 */
import { sql, TransactionRollbackError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import type { DatabaseOrTransaction } from '@/db';
import { requestEntry, requestTextVersion } from '@/db/schema';
import { searchVector } from '@/db/search';
import { storedMentionMarker } from '@/lib/requests';

import {
  createCompany,
  createUser,
  memberActor,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { searchQuery } from '../search';
import { listBoard } from './board';
import { listRequests } from './list';
import { entriesMatch, titleMatches } from './search';
import { ctx, db, storeEntry, storeRequest } from './test-helpers';

/**
 * The titles a search lists for a reader, sorted.
 *
 * @param actor - The reader.
 * @param search - The search.
 * @returns The titles.
 */
async function found(actor: Actor, search: string): Promise<string[]> {
  const page = await listRequests(ctx, actor, { search, status: 'all' });
  return page.items.map(({ title }) => title).sort();
}

/**
 * A company with a Client and a staff member who works on requests.
 *
 * @returns The company, the Client and the staff member.
 */
async function people() {
  const alpha = await createCompany(db);
  return {
    alpha,
    client: await memberActor(db, alpha.id, 'client'),
    support: await staffActor(db, 'support'),
  };
}

describe('listRequests: searching what is written', () => {
  it('finds words in the description and in replies, from their start', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, {
      title: 'Printer',
      description: 'The drawer jams every morning.',
    });
    const replied = await storeRequest(alpha.id, { title: 'Scanner' });
    await storeEntry(replied.id, { body: 'The **toner** cartridge is empty.' });
    await storeRequest(alpha.id, { title: 'Laptop' });

    expect(await found(client, 'draw')).toEqual(['Printer']);
    expect(await found(client, 'TONER cart')).toEqual(['Scanner']);
    expect(await found(client, 'rawer')).toEqual([]);
  });

  it('needs every word in one text', async () => {
    const { alpha, client } = await people();
    const split = await storeRequest(alpha.id, { title: 'Monitor', description: 'Flickers.' });
    await storeEntry(split.id, { body: 'Since the update.' });
    await storeRequest(alpha.id, { title: 'Screen', description: 'Flickers since the update.' });

    expect(await found(client, 'flickers update')).toEqual(['Screen']);
  });

  it('ignores accents both ways', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, {
      title: 'Spanish',
      description: 'Falta información del pedido.',
    });
    await storeRequest(alpha.id, { title: 'Plain', description: 'More informacion needed.' });

    expect(await found(client, 'informacion')).toEqual(['Plain', 'Spanish']);
    expect(await found(client, 'información')).toEqual(['Plain', 'Spanish']);
  });

  it('finds internal notes for the staff only, and never older versions', async () => {
    const { alpha, client, support } = await people();
    const noted = await storeRequest(alpha.id, { title: 'Noted' });
    await storeEntry(noted.id, { kind: 'note', authorSide: 'staff', body: 'Escalate to vendor.' });
    const edited = await storeRequest(alpha.id, { title: 'Edited', description: 'Now fine.' });
    await db.insert(requestTextVersion).values({
      requestId: edited.id,
      body: 'Earlier secretword text.',
      bodyFormat: 'markdown',
      editedBySide: 'company',
    });

    expect(await found(support, 'vendor')).toEqual(['Noted']);
    expect(await found(client, 'vendor')).toEqual([]);
    expect(await found(support, 'secretword')).toEqual([]);
  });

  it('never finds a mention by the ID in its marker', async () => {
    const { alpha, client } = await people();
    const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    await storeRequest(alpha.id, {
      title: 'Asking',
      description: `Ask ${storedMentionMarker(id)}.`,
    });

    expect(await found(client, '0193a1b2')).toEqual([]);
    expect(await found(client, 'mention')).toEqual([]);
  });

  it('still finds a request by its number and by part of its title', async () => {
    const { alpha, client } = await people();
    const numbered = await storeRequest(alpha.id, { title: 'Router reboots' });

    expect(await found(client, String(numbered.number))).toContain('Router reboots');
    expect(await found(client, 'outer')).toEqual(['Router reboots']);
  });

  it('looks for a request number with a prefix by number only, and for bare digits in texts too', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, { title: 'Order', description: 'Order ad 987654 arrived.' });

    expect(await found(client, 'AD-987654')).toEqual([]);
    expect(await found(client, '987654')).toEqual(['Order']);
  });

  it('matches a word of two characters only whole', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, { title: 'Whole', description: 'It is ok now.' });
    await storeRequest(alpha.id, { title: 'Longer', description: 'It is okay now.' });

    expect(await found(client, 'ok')).toEqual(['Whole']);
  });

  it('takes a search with operators or quotes as words', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, { title: 'Quotes', description: "Don't stop: it's fine & ok." });

    expect(await found(client, "it's | ok")).toEqual(['Quotes']);
    expect(await found(client, "' & ! :* \\")).toEqual([]);
  });
});

describe('listRequests: where a search found a request', () => {
  it('says nothing when the title matched', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, { title: 'Printer drawer', description: 'The drawer jams.' });

    const [item] = (await listRequests(ctx, client, { search: 'drawer' })).items;
    expect(item?.found).toBeNull();
  });

  it('shows the description first, with the words found marked', async () => {
    const { alpha, client } = await people();
    const request = await storeRequest(alpha.id, {
      title: 'Printer',
      description: 'The drawer jams.',
    });
    await storeEntry(request.id, { body: 'The drawer again.' });

    const [item] = (await listRequests(ctx, client, { search: 'drawer' })).items;
    expect(item?.found).toEqual({
      place: 'description',
      author: null,
      excerpt: [
        { text: 'The ', match: false },
        { text: 'drawer', match: true },
        { text: ' jams.', match: false },
      ],
    });
  });

  it('names who wrote the latest reply found, and leaves notes out for the company', async () => {
    const { alpha, client, support } = await people();
    const annId = await createUser(db, 'ann@adiutor.test');
    const request = await storeRequest(alpha.id, { title: 'Printer' });
    await storeEntry(request.id, { body: 'First toner reply.', authorId: annId });
    await storeEntry(request.id, { body: 'Second toner reply.', authorId: annId });
    await storeEntry(request.id, { kind: 'note', authorSide: 'staff', body: 'Toner note.' });

    const [forClient] = (await listRequests(ctx, client, { search: 'toner' })).items;
    expect(forClient?.found?.place).toBe('comment');
    expect(forClient?.found?.author).toMatchObject({ name: 'ann', side: 'company', userId: null });
    expect(forClient?.found?.excerpt.map(({ text }) => text).join('')).toBe('Second toner reply.');

    const [forStaff] = (await listRequests(ctx, support, { search: 'toner' })).items;
    expect(forStaff?.found).toMatchObject({ place: 'note', author: { name: null } });
  });

  it('says nothing when the title has the words with other accents', async () => {
    const { alpha, client } = await people();
    const request = await storeRequest(alpha.id, { title: 'Falta información' });
    await storeEntry(request.id, { body: 'More informacion here.' });

    const [item] = (await listRequests(ctx, client, { search: 'informacion' })).items;
    expect(item?.found).toBeNull();
  });

  it('says where on the board too', async () => {
    const { alpha, client } = await people();
    await storeRequest(alpha.id, { title: 'Printer', description: 'The drawer jams.' });

    const { lanes } = await listBoard(ctx, client, { search: 'drawer' });
    const card = lanes.flatMap(({ items }) => items)[0];
    expect(card?.found?.place).toBe('description');
  });
});

/**
 * Postgres's plan of a statement, as text.
 *
 * @param tx - Where to ask: the transaction that holds the rows planned for.
 * @param statement - The statement.
 * @returns The plan.
 */
async function planOf(tx: DatabaseOrTransaction, statement: ReturnType<typeof sql>) {
  return (await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${statement}`)).rows
    .map((row) => row['QUERY PLAN'])
    .join('\n');
}

describe('the search indexes', () => {
  it('are used for descriptions and written entries', async () => {
    const query = searchQuery('drawer');
    const plans = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      // One after the other: the transaction runs one query at a time.
      return [
        await planOf(
          tx,
          sql`select id from request where ${searchVector(sql.raw('description'))} @@ ${query}`,
        ),
        await planOf(
          tx,
          sql`select id from ${requestEntry} where ${requestEntry.kind} in ('comment') and ${searchVector(requestEntry.body)} @@ ${query}`,
        ),
      ];
    });
    expect(plans[0]).toContain('request_description_search_idx');
    expect(plans[1]).toContain('request_entry_body_search_idx');
  });

  it('are read once for many requests, and for a few only their own entries are', async () => {
    const { alpha } = await people();
    const one = await storeRequest(alpha.id, { title: 'Desk', description: 'Nothing.' });
    const query = searchQuery('drawer');
    const plans: string[] = [];
    const rolledBack = db.transaction(async (tx) => {
      // Enough requests with the words in a reply that reading the index once pays, and
      // Postgres's statistics of them; the rows go with the rollback.
      await tx.execute(sql`
        insert into request (number, company_id, title, description, description_format, type, priority, status, created_by_side)
        select 100000 + g, company_id, title, description, description_format, type, priority, status, created_by_side
        from request, generate_series(1, 2000) g where id = ${one.id}`);
      await tx.execute(sql`
        insert into request_entry (request_id, kind, author_side, body)
        select id, 'comment', 'company', 'The drawer sticks again.' from request where company_id = ${alpha.id}`);
      await tx.execute(sql`analyze request, request_entry`);
      // A table this small could be read whole instead of through an index: the plans name the
      // indexes a real one's would.
      await tx.execute(sql`set local enable_seqscan = off`);
      // In one of the texts, as the list asks (`matchesSearch`).
      const inTexts = sql`(${titleMatches(query)} or ${entriesMatch(query, true)})`;
      // One after the other: the transaction runs one query at a time.
      plans.push(await planOf(tx, sql`select count(*) from request where ${inTexts}`));
      plans.push(
        await planOf(tx, sql`select count(*) from request where id = ${one.id} and ${inTexts}`),
      );
      tx.rollback();
    });
    await expect(rolledBack).rejects.toBeInstanceOf(TransactionRollbackError);
    // Many requests: the index once, each request looked up in what it found.
    expect(plans[0]).toContain('request_entry_body_search_idx');
    expect(plans[0]).toContain('hashed SubPlan');
    // One request: only its own entries, never every entry that has the words.
    expect(plans[1]).toContain('request_entry_request_idx');
    expect(plans[1]).not.toContain('request_entry_body_search_idx');
  });
});
