/**
 * @file Integration tests for the staff's copy of a company's data (decision
 * 0103): everything the staff see about the company, but no staff email
 * address, no earlier version of a text, no other company's data and a link
 * to another company's or an internal request by its number only; made,
 * listed and downloaded only by staff Admins.
 */
import { describe, expect, it } from 'vitest';

import { companyCopy, requestEntry } from '@/db/schema';

import {
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
  storeField,
  storeRequest,
  storeRequestTags,
  storeTag,
  storeTime,
} from '../../../tests/integration/helpers';
import {
  addNote,
  changeRequestFields,
  deleteRequest,
  editRequestDescription,
  linkRequests,
} from '../requests';
import { listCompanyCopies, startCompanyCopy } from './copies';
import {
  companyAdmin,
  ctx,
  db,
  downloaded,
  latestCopy,
  madeCopy,
  runJobs,
  staffAdmin,
} from './test-helpers';

/** What only the staff see, which the staff's copy holds. */
const STAFF_ONLY = 'kingfisher';

/** What the staff's copy never holds: another company's titles, earlier versions. */
const NEVER = 'swordfish';

/**
 * Stores a company with a request that has something in every place only
 * the staff see, and links to another company's request and an internal one.
 *
 * @returns The company, its Client, a staff member and the request.
 */
async function busyCompany() {
  await saveSettings(db, { 'hours.enabled': true });
  const company = await createCompany(db);
  const other = await createCompany(db, { slug: 'adiutor-tests-other' });
  const client = await memberActor(db, company.id, 'client');
  const staff = await staffActor(db, 'platform_admin');
  const request = await storeRequest(db, company.id, {
    title: 'The scanner jams',
    description: `First draft, ${NEVER}.`,
    priority: 'high',
    createdBy: client.id,
  });
  await editRequestDescription(ctx, client, {
    request: request.id,
    text: 'It jams on page two.',
    edits: 0,
  });
  // A reply a staff member wrote while signed in as the Client.
  await db.insert(requestEntry).values({
    requestId: request.id,
    kind: 'comment',
    authorId: client.id,
    authorSide: 'company',
    body: 'The lower tray.',
    signedInAs: true,
    signedInAsStaffId: staff.id,
  });
  await addNote(ctx, staff, { request: request.id, body: `Note ${STAFF_ONLY}.` });
  const tag = await storeTag(db, { key: 'vip', name: `Tag ${STAFF_ONLY}` });
  await storeRequestTags(db, request.id, [tag.id]);
  await storeField(db, { key: 'machine', name: 'Machine', filledBy: 'staff' });
  await changeRequestFields(ctx, staff, {
    request: request.id,
    values: { machine: { was: null, to: `Field ${STAFF_ONLY}` } },
  });
  await storeTime(db, request.id, staff.id, {
    counts: false,
    description: `Hidden ${STAFF_ONLY}`,
  });

  const internal = await storeRequest(db, null, { title: `Internal ${NEVER}` });
  const elsewhere = await storeRequest(db, other.id, { title: `Other ${NEVER}` });
  for (const linked of [internal, elsewhere]) {
    // eslint-disable-next-line no-await-in-loop -- One link after the other.
    await linkRequests(ctx, staff, { request: request.id, other: String(linked.number) });
  }
  return { company, other, client, staff, request, internal, elsewhere };
}

describe('the staff’s copy of a company’s data', () => {
  it('holds what the staff see of the company, and nothing of anyone else', async () => {
    const { company, client, staff, request, internal, elsewhere } = await busyCompany();
    const admin = await staffAdmin();
    const copy = await madeCopy(admin, company.id, 'staff');
    expect(copy).toMatchObject({ kind: 'staff', state: 'ready', requests: 1 });

    const files = await downloaded(admin, company.id, copy.id);
    const everything = [...files].flat().join('\n');
    expect(everything.toLowerCase()).not.toContain(NEVER);
    expect(everything).not.toContain(staff.email);
    expect(everything).not.toContain(admin.email);
    expect(everything).toContain(client.email);
    expect(everything.match(new RegExp(STAFF_ONLY, 'g'))?.length).toBeGreaterThanOrEqual(4);

    const json = JSON.parse(files.get(`requests/AD-${request.number}/request.json`) ?? '');
    expect(json).toMatchObject({ priority: 'high', tags: [{ key: 'vip' }] });
    expect(json.links).toEqual(
      expect.arrayContaining([
        { number: internal.number, reference: `AD-${internal.number}` },
        { number: elsewhere.number, reference: `AD-${elsewhere.number}` },
      ]),
    );
    expect(json.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ signedInAs: { staffName: staff.name } }),
        expect.objectContaining({ kind: 'note' }),
        // The history names them by their number alone too.
        expect.objectContaining({
          kind: 'link',
          related: { number: elsewhere.number, reference: `AD-${elsewhere.number}` },
        }),
      ]),
    );
    expect(json.entries.filter((entry: { kind: string }) => entry.kind === 'link')).toHaveLength(2);
    expect(json.time.entries).toEqual([
      expect.objectContaining({ counts: false, description: `Hidden ${STAFF_ONLY}` }),
    ]);
    expect(JSON.parse(files.get('staff.json') ?? '')).toEqual(
      expect.arrayContaining([{ name: staff.name, role: 'platform_admin', deactivated: false }]),
    );
    expect(JSON.parse(files.get('about.json') ?? '')).toMatchObject({ copy: 'staff' });
  });

  it('is thrown away when another company’s request it links to is deleted for good', async () => {
    const { company, elsewhere } = await busyCompany();
    const admin = await staffAdmin();
    await madeCopy(admin, company.id, 'staff');
    const theirs = await madeCopy(admin, company.id, 'company');
    await deleteRequest(ctx, admin, {
      request: elsewhere.id,
      confirmNumber: String(elsewhere.number),
    });
    // The company's own copy never named it.
    expect((await db.select({ id: companyCopy.id }).from(companyCopy)).map(({ id }) => id)).toEqual(
      [theirs.id],
    );
  });

  it('is made, listed and downloaded by staff Admins only', async () => {
    const { company } = await busyCompany();
    const staff = await staffAdmin();
    const admin = await companyAdmin(company.id);
    await expect(
      startCompanyCopy(ctx, admin, { company: company.id, kind: 'staff' }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    const copy = await madeCopy(staff, company.id, 'staff');
    expect(await listCompanyCopies(ctx, admin, { company: company.id })).toEqual([]);
    expect(await listCompanyCopies(ctx, staff, { company: company.id })).toEqual([
      expect.objectContaining({ id: copy.id, kind: 'staff' }),
    ]);
    await expect(downloaded(admin, company.id, copy.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('is made beside the company’s, one of each kind at a time', async () => {
    const { company } = await busyCompany();
    const staff = await staffAdmin();
    await startCompanyCopy(ctx, staff, { company: company.id, kind: 'staff' });
    await startCompanyCopy(ctx, staff, { company: company.id, kind: 'company' });
    await expect(
      startCompanyCopy(ctx, staff, { company: company.id, kind: 'staff' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await runJobs();
    expect(await latestCopy(company.id)).toMatchObject({ state: 'ready' });
  });
});
