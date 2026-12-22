/**
 * @file Integration tests for projects in a copy of a company's data
 * (decision 0103): every project the company has access to, archived ones
 * too, with each task's whole history and files, and nothing of a project it
 * can't see or of an earlier version of a text; read a few tasks a step;
 * nothing while projects are off; and the deletions that throw such copies
 * away.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { companyCopy, taskChecklistItem, taskTextVersion } from '@/db/schema';
import { defined } from '@/lib/defined';

import {
  createCompany,
  deactivateCompany,
  memberActor,
  saveSettings,
  storeAttachment,
  storeCompanyAccess,
  storeLabel,
  storeMilestone,
  storeProject,
  storeTask,
  storeTaskEntry,
  turnOnProjects,
} from '../../../tests/integration/helpers';
import { forgetProjectCopies } from '../forget-company-copies';
import { deleteTask, deleteTaskTextVersion } from '../tasks';
import { companyAdmin, ctx, db, downloaded, madeCopy, staffAdmin, storage } from './test-helpers';

/** What nobody at the company may find in its copy, wherever it's written. */
const SECRET = 'swordfish';

/**
 * Stores a company with access to a project, an archived one and nothing of
 * a third, each with a task that has a comment, a checklist, a milestone, a
 * label and a file.
 *
 * @returns The company, its Client, the projects and the first one's task.
 */
async function companyWithProjects() {
  await turnOnProjects(db);
  const company = await createCompany(db);
  const other = await createCompany(db, { slug: 'adiutor-tests-other' });
  const client = await memberActor(db, company.id, 'client');
  const project = await storeProject(db, { name: 'Website' });
  const archived = await storeProject(db, { name: 'Old website', archivedAt: new Date() });
  const hidden = await storeProject(db, { name: `Hidden ${SECRET}` });
  await storeCompanyAccess(db, project.id, company.id, 'work');
  await storeCompanyAccess(db, archived.id, company.id, 'follow');
  await storeCompanyAccess(db, hidden.id, other.id, 'work');

  const milestone = await storeMilestone(db, project.id, { name: 'Launch' });
  const label = await storeLabel(db, project.id, { key: 'design', name: 'Design' });
  const task = await storeTask(db, project.id, {
    title: 'Replace the hero image',
    description: 'Use the **new** photo.',
    milestoneId: milestone.id,
    createdBy: client.id,
  });
  await db.execute(
    sql`insert into task_label (task_id, label_id) values (${task.id}, ${label.id})`,
  );
  const comment = await storeTaskEntry(db, task.id, { body: 'Looks good.', authorId: client.id });
  await db.insert(taskTextVersion).values({
    taskId: task.id,
    body: `First draft, ${SECRET}.`,
    bodyFormat: 'markdown',
  });
  await db.insert(taskChecklistItem).values({ taskId: task.id, text: 'Crop it', position: 0 });
  await storeAttachment(db, storage, {
    taskId: task.id,
    taskEntryId: comment.id,
    uploadedBy: client.id,
    name: 'hero.txt',
    bytes: new TextEncoder().encode('A photo'),
  });
  await storeTask(db, archived.id, { title: 'An old page' });
  await storeTask(db, hidden.id, { title: `Other ${SECRET}` });
  return { company, other, client, project, archived, hidden, task };
}

describe('projects in a copy of a company’s data', () => {
  it('holds every project the company sees, archived ones too, and nothing else', async () => {
    const { company, project, archived, task } = await companyWithProjects();
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    expect(copy).toMatchObject({ state: 'ready', tasks: 2 });

    const files = await downloaded(admin, company.id, copy.id);
    const folder = `projects/${project.key}/tasks/${project.key}-${task.number}`;
    expect([...files.keys()].filter((path) => path.startsWith('projects/')).sort()).toEqual(
      [
        `projects/${archived.key}/project.json`,
        `projects/${archived.key}/tasks/${archived.key}-1/task.json`,
        `projects/${project.key}/project.json`,
        `${folder}/files/hero.txt`,
        `${folder}/task.json`,
      ].sort(),
    );
    expect([...files].flat().join('\n').toLowerCase()).not.toContain(SECRET);

    expect(JSON.parse(files.get(`projects/${project.key}/project.json`) ?? '')).toMatchObject({
      key: project.key,
      name: 'Website',
      archived: false,
      milestones: [{ name: 'Launch' }],
      labels: [{ key: 'design', name: 'Design' }],
    });
    expect(JSON.parse(files.get(`${folder}/task.json`) ?? '')).toMatchObject({
      reference: `${project.key}-${task.number}`,
      title: 'Replace the hero image',
      description: 'Use the **new** photo.',
      milestone: { name: 'Launch' },
      labels: [{ key: 'design' }],
      checklist: [{ text: 'Crop it', checkedAt: null }],
      history: [{ kind: 'comment', text: 'Looks good.', files: [{ path: 'files/hero.txt' }] }],
    });
    expect(files.get(`${folder}/files/hero.txt`)).toBe('A photo');
    expect(files.get('tasks.csv')).toContain('"Replace the hero image"');
  });

  it('reads every task, and every entry of a long history, a step at a time', async () => {
    await turnOnProjects(db);
    const company = await createCompany(db);
    const project = await storeProject(db);
    await storeCompanyAccess(db, project.id, company.id, 'work');
    const long = await storeTask(db, project.id, { title: 'A long one' });
    await db.execute(sql`
      insert into task_entry (task_id, kind, body)
      select ${long.id}, 'comment', 'Comment ' || n from generate_series(1, 450) n`);
    for (let index = 0; index < 30; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- Each takes the next number.
      await storeTask(db, project.id, { title: `Task ${index}` });
    }
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    expect(copy).toMatchObject({ state: 'ready', tasks: 31 });
    const files = await downloaded(admin, company.id, copy.id);
    const texts = JSON.parse(
      files.get(`projects/${project.key}/tasks/${project.key}-${long.number}/task.json`) ?? '',
    ).history.map((entry: { text: string }) => entry.text);
    expect(new Set(texts).size).toBe(450);
    expect(texts[0]).toBe('Comment 1');
    const lines = (files.get('tasks.csv') ?? '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(32);
  });

  it('leaves projects out while they’re turned off', async () => {
    const { company } = await companyWithProjects();
    await saveSettings(db, { 'projects.enabled': false });
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    expect(copy).toMatchObject({ state: 'ready', tasks: 0 });
    const files = await downloaded(admin, company.id, copy.id);
    expect([...files.keys()].some((path) => path.startsWith('projects/'))).toBe(false);
    expect(files.has('tasks.csv')).toBe(false);
  });

  it('holds a deactivated company’s projects', async () => {
    const { company, project } = await companyWithProjects();
    await deactivateCompany(db, company.id);
    const staff = await staffAdmin();
    const copy = await madeCopy(staff, company.id);
    const files = await downloaded(staff, company.id, copy.id);
    expect(files.has(`projects/${project.key}/project.json`)).toBe(true);
  });
});

describe('deleting something of a project for good', () => {
  it('throws away the copies of every company with access to it, and no other', async () => {
    const { company, other, task, project } = await companyWithProjects();
    const staff = await staffAdmin();
    const mine = await madeCopy(staff, company.id);
    const theirs = await madeCopy(staff, other.id);
    await deleteTask(ctx, staff, {
      task: `${project.key}-${task.number}`,
      confirmNumber: String(task.number),
    });
    const left = await db.select({ id: companyCopy.id }).from(companyCopy);
    expect(left.map(({ id }) => id)).toEqual([theirs.id]);
    expect(left.map(({ id }) => id)).not.toContain(mine.id);
  });

  it('throws away a copy that holds the project after its company lost access', async () => {
    const { company, project } = await companyWithProjects();
    const staff = await staffAdmin();
    await madeCopy(staff, company.id);
    await db.execute(sql`delete from project_company where project_id = ${project.id}`);
    await db.transaction((tx) => forgetProjectCopies(tx, project));
    expect(await db.select().from(companyCopy)).toEqual([]);
  });

  it('throws the copies away for an earlier version of a task’s text', async () => {
    const { company, task, project } = await companyWithProjects();
    const staff = await staffAdmin();
    await madeCopy(staff, company.id);
    const version = defined(
      (await db.select({ id: taskTextVersion.id }).from(taskTextVersion))[0],
      'the version',
    );
    await deleteTaskTextVersion(ctx, staff, {
      task: `${project.key}-${task.number}`,
      version: version.id,
    });
    expect(await db.select().from(companyCopy)).toEqual([]);
  });
});
