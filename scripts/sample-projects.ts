/**
 * @file The sample data of the development seed's projects
 * (`scripts/seed-projects.ts`): five projects with their milestones, labels
 * and tasks, and what happens on them (comments, logged time, a checklist and
 * links). Only data: people are named by a role in the seed (`Who`), companies
 * by their place in the seed, requests by their title, and every date is
 * a number of days from the moment the seed runs, so the pages look alive
 * whenever it runs. The names and texts are the same in every flavour of
 * the seed.
 */
import type { LabelTone } from '../src/lib/projects';
import type { TaskPriority, TaskStatus } from '../src/lib/tasks';

/** The seeded people the projects are about. */
export type Who = 'admin' | 'manager' | 'support' | 'finance' | 'avery' | 'casey' | 'wren';

/** A milestone to add. */
export interface SampleMilestone {
  /** Its name. */
  name: string;
  /** One line about it. */
  description: string;
  /** Days from today it's due (negative: past). */
  due: number;
  /** How many days ago it was closed; left out while it's open. */
  closed?: number;
}

/** A label to add. */
export interface SampleLabel {
  /** Its name. */
  name: string;
  /** Its tone. */
  tone: LabelTone;
}

/** A task to add. */
export interface SampleTask {
  /** Its title. */
  title: string;
  /** Its description in Markdown; empty for none. */
  description?: string;
  /** Where it stands now. */
  status: TaskStatus;
  /** Its priority; normal when left out. */
  priority?: TaskPriority;
  /** Who created it, and made every change to it. */
  by: Who;
  /** How many days ago it was created. */
  created: number;
  /** How many days ago it was started (needed from In progress on). */
  started?: number;
  /** How many days ago it was put in review. */
  reviewed?: number;
  /** How many days ago it was done or cancelled. */
  finished?: number;
  /** Who's assigned. */
  assignees?: readonly Who[];
  /** The name of its milestone. */
  milestone?: string;
  /** The names of its labels. */
  labels?: readonly string[];
  /** Days from today it's due. */
  due?: number;
  /** Its estimate in minutes. */
  estimate?: number;
  /** The number of the task it's a subtask of. */
  parent?: number;
  /** The title of the sample request it's linked to or made from (Alpha's or Beta's). */
  request?: string;
}

/** A project to add. */
export interface SampleProject {
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
  /** Its description in Markdown. */
  description: string;
  /** Its lead, who also created it. */
  lead: Who;
  /** Its staff members. */
  staff: readonly Who[];
  /** The companies with access, by their place in the seed. */
  companies: readonly { company: 'alpha' | 'beta'; level: 'follow' | 'work' }[];
  /** How many days ago it was created. */
  created: number;
  /** How many days ago it was archived, and by whom; left out while it's worked on. */
  archived?: { days: number; by: Who };
  /** Its planned deletion (decision 0100): in how many days it's due, and the staff Admin who planned it; needs `archived`. */
  deletion?: { dueInDays: number; by: Who };
  /** Its milestones. */
  milestones: readonly SampleMilestone[];
  /** Its labels. */
  labels: readonly SampleLabel[];
  /** Its tasks, numbered from 1 in this order. */
  tasks: readonly SampleTask[];
}

/** A comment on a task. A word in braces after an at sign in its text stands for a mention of that person. */
export interface SampleComment {
  /** The project's key. */
  project: string;
  /** The task's number. */
  task: number;
  /** Who wrote it. */
  by: Who;
  /** How many days ago. */
  days: number;
  /** Its text in Markdown. */
  text: string;
}

/** Time logged on a task. */
export interface SampleTaskTime {
  /** The project's key. */
  project: string;
  /** The task's number. */
  task: number;
  /** Who worked. */
  by: Who;
  /** How many days ago it was worked and logged. */
  days: number;
  /** The minutes, as they stand now. */
  minutes: number;
  /** What was done. */
  description: string;
  /** What it was logged as first, and how many days ago it was corrected. */
  correctedFrom?: { minutes: number; days: number };
}

/** The projects. */
export const SAMPLE_PROJECTS: readonly SampleProject[] = [
  {
    key: 'WEB',
    name: 'Website relaunch',
    description:
      'The new website, built in three steps:\n\n- Agree on the design.\n- Write the texts and collect the photos.\n- Build the pages and launch.\n\nQuestions about it? Ask in the comments of the task it is about.',
    lead: 'manager',
    staff: ['admin', 'manager', 'support', 'finance'],
    companies: [
      { company: 'alpha', level: 'work' },
      { company: 'beta', level: 'follow' },
    ],
    created: 42,
    milestones: [
      {
        name: 'Design approved',
        description: 'The structure, colours and home page are agreed on.',
        due: -14,
        closed: 15,
      },
      {
        name: 'Content ready',
        description: 'Every text and photo for the new site is written and collected.',
        due: 5,
      },
      { name: 'Launch', description: 'The new site replaces the old one.', due: 28 },
    ],
    labels: [
      { name: 'Design', tone: 'purple' },
      { name: 'Content', tone: 'blue' },
      { name: 'Bug', tone: 'red' },
      { name: 'Needs review', tone: 'yellow' },
    ],
    tasks: [
      {
        title: 'Agree on the structure of the site',
        description: 'Which pages the new site has, and how they link to each other.',
        status: 'done',
        by: 'manager',
        created: 40,
        started: 39,
        finished: 33,
        assignees: ['admin'],
        milestone: 'Content ready',
        labels: ['Content'],
      },
      {
        title: 'Choose the colours and fonts',
        status: 'done',
        by: 'manager',
        created: 40,
        started: 38,
        finished: 30,
        assignees: ['manager'],
        milestone: 'Design approved',
        labels: ['Design'],
      },
      {
        title: 'Design the home page',
        description: 'A first design of the home page, to show to everyone before it is built.',
        status: 'done',
        by: 'manager',
        created: 39,
        started: 36,
        finished: 17,
        assignees: ['admin'],
        milestone: 'Design approved',
        labels: ['Design'],
        estimate: 360,
      },
      {
        title: 'Update the guide',
        description: 'The guide still describes the old site. Bring it up to date.',
        status: 'in_progress',
        by: 'manager',
        created: 30,
        started: 20,
        assignees: ['support'],
        milestone: 'Content ready',
        labels: ['Content'],
        due: 3,
        estimate: 300,
      },
      {
        title: 'Build the new home page',
        description:
          'Build the home page as designed, with the new photo at the top.\n\nIt has to work on phones and be fast on a slow connection.\n\n- Follow the approved design.\n- Use the texts from the content tasks.\n- Check it with a screen reader before it goes live.',
        status: 'in_progress',
        priority: 'high',
        by: 'manager',
        created: 28,
        started: 14,
        assignees: ['support', 'avery'],
        milestone: 'Launch',
        labels: ['Design', 'Needs review'],
        due: 6,
        estimate: 720,
        request: 'Update the opening hours on the website',
      },
      {
        title: 'Make the header work on phones',
        status: 'in_review',
        by: 'manager',
        created: 26,
        started: 12,
        reviewed: 2,
        assignees: ['support'],
        parent: 5,
        estimate: 180,
      },
      {
        title: 'Add the contact form',
        status: 'todo',
        by: 'manager',
        created: 26,
        assignees: ['casey'],
        parent: 5,
      },
      {
        title: 'Write the texts for the About page',
        status: 'in_progress',
        by: 'manager',
        created: 25,
        started: 15,
        assignees: ['casey'],
        milestone: 'Content ready',
        labels: ['Content'],
        due: -3,
        estimate: 240,
      },
      {
        title: 'Collect photos of the team',
        status: 'todo',
        by: 'manager',
        created: 24,
        assignees: ['avery'],
        milestone: 'Content ready',
        labels: ['Content'],
        due: -1,
      },
      {
        title: 'Redirect the old addresses',
        description: 'Every address of the old site has to lead to its page on the new one.',
        status: 'todo',
        by: 'manager',
        created: 20,
        assignees: ['admin'],
      },
      {
        title: 'Check the site with a screen reader',
        status: 'todo',
        priority: 'high',
        by: 'manager',
        created: 18,
        milestone: 'Launch',
      },
      {
        title: 'Set up visitor statistics',
        status: 'cancelled',
        priority: 'low',
        by: 'manager',
        created: 4,
        finished: 2,
      },
      {
        title: 'Plan the launch day',
        status: 'todo',
        by: 'manager',
        created: 3,
        assignees: ['manager'],
        milestone: 'Launch',
        due: 21,
      },
      {
        title: 'Fix the newsletter sign-up form',
        description: 'Submitting the form on the home page does nothing.',
        status: 'in_progress',
        by: 'manager',
        created: 2,
        started: 1,
        assignees: ['manager'],
        labels: ['Bug'],
        request: 'The newsletter sign-up form is broken',
      },
    ],
  },
  {
    key: 'APP',
    name: 'Mobile app',
    description: 'The app for the people at Alpha, with the same requests as the website.',
    lead: 'avery',
    staff: ['support'],
    companies: [{ company: 'alpha', level: 'work' }],
    created: 30,
    milestones: [],
    labels: [],
    tasks: [
      {
        title: 'Draw the screens of the first release',
        status: 'done',
        by: 'avery',
        created: 28,
        started: 27,
        finished: 20,
        assignees: ['avery'],
      },
      {
        title: 'Set up sign-in in the app',
        description: 'People sign in with the same account they use on the website.',
        status: 'in_progress',
        priority: 'high',
        by: 'avery',
        created: 20,
        started: 10,
        assignees: ['support'],
        due: 10,
        estimate: 480,
      },
      {
        title: 'Try the app on an older phone',
        status: 'todo',
        by: 'avery',
        created: 12,
        assignees: ['casey'],
        due: 7,
      },
      {
        title: 'Write the text for the app store page',
        status: 'todo',
        priority: 'low',
        by: 'avery',
        created: 8,
      },
    ],
  },
  {
    key: 'INT',
    name: 'Intranet',
    description: 'The staff’s own pages: the handbook, the calendar and who to ask for what.',
    lead: 'admin',
    staff: ['admin', 'support'],
    companies: [],
    created: 28,
    milestones: [],
    labels: [],
    tasks: [
      {
        title: 'Move the staff handbook to the intranet',
        status: 'in_progress',
        by: 'admin',
        created: 25,
        started: 14,
        assignees: ['admin'],
        estimate: 360,
      },
      {
        title: 'Set up the shared calendar',
        status: 'todo',
        by: 'admin',
        created: 15,
        assignees: ['support'],
        due: 14,
      },
      {
        title: 'Clean up the old pages',
        status: 'todo',
        priority: 'low',
        by: 'admin',
        created: 6,
      },
    ],
  },
  {
    key: 'OLD',
    name: 'Old website',
    description: 'The website we replaced. Kept for what was done.',
    lead: 'admin',
    staff: ['admin'],
    companies: [],
    created: 150,
    archived: { days: 90, by: 'admin' },
    milestones: [],
    labels: [],
    tasks: [
      {
        title: 'Export the content of the old site',
        status: 'done',
        by: 'admin',
        created: 140,
        started: 139,
        finished: 100,
        assignees: ['admin'],
      },
      {
        title: 'Switch off the old server',
        status: 'done',
        by: 'admin',
        created: 139,
        started: 110,
        finished: 95,
        assignees: ['admin'],
      },
    ],
  },
  {
    key: 'LEG',
    name: 'Legacy portal',
    description:
      'The portal that was replaced. Its deletion is planned: a staff Admin can still cancel it.',
    lead: 'admin',
    staff: ['admin'],
    companies: [],
    created: 200,
    archived: { days: 60, by: 'admin' },
    deletion: { dueInDays: 10, by: 'admin' },
    milestones: [],
    labels: [],
    tasks: [
      {
        title: 'Move the accounts to the new portal',
        status: 'done',
        by: 'admin',
        created: 190,
        started: 189,
        finished: 120,
        assignees: ['admin'],
      },
      {
        title: 'Close the legacy portal',
        status: 'done',
        by: 'admin',
        created: 150,
        started: 140,
        finished: 65,
        assignees: ['admin'],
      },
    ],
  },
];

/** The keys of projects that were deleted for good, which no project may take (decision 0100). */
export const SAMPLE_RETIRED_PROJECT_KEYS: readonly string[] = ['PORT'];

/** The comments on tasks. */
export const SAMPLE_COMMENTS: readonly SampleComment[] = [
  {
    project: 'WEB',
    task: 4,
    by: 'support',
    days: 6,
    text: 'Half of the pages are done. I will finish the rest this week.',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'support',
    days: 13,
    text: 'I started with the layout. The text blocks are still placeholders.',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'avery',
    days: 9,
    text: 'Thanks {@support}, the new photo is in the shared folder. Let me know if you need it in another size.',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'manager',
    days: 4,
    text: 'Let’s have the home page ready for review before the content is done.',
  },
  {
    project: 'WEB',
    task: 14,
    by: 'manager',
    days: 1,
    text: 'Found it: the form still sends to the old address. I’ll point it at the new one.',
  },
  {
    project: 'APP',
    task: 2,
    by: 'avery',
    days: 5,
    text: 'Can we use the same sign-in as the website, so nobody needs a new password?',
  },
];

/** The time logged on tasks. */
export const SAMPLE_TASK_TIME: readonly SampleTaskTime[] = [
  {
    project: 'WEB',
    task: 3,
    by: 'admin',
    days: 24,
    minutes: 180,
    description: 'First sketches of the home page',
  },
  {
    project: 'WEB',
    task: 3,
    by: 'admin',
    days: 20,
    minutes: 120,
    description: 'Worked out the sketches after the feedback',
  },
  {
    project: 'WEB',
    task: 4,
    by: 'support',
    days: 8,
    minutes: 120,
    description: 'Updated the first pages of the guide',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'support',
    days: 11,
    minutes: 180,
    description: 'Layout of the home page',
    correctedFrom: { minutes: 120, days: 10 },
  },
  {
    project: 'WEB',
    task: 5,
    by: 'support',
    days: 6,
    minutes: 150,
    description: 'Services block and the footer',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'avery',
    days: 5,
    minutes: 90,
    description: 'Picked and sent the photo for the top of the page',
  },
  {
    project: 'WEB',
    task: 5,
    by: 'manager',
    days: 3,
    minutes: 60,
    description: 'Reviewed the first version',
  },
  {
    project: 'WEB',
    task: 6,
    by: 'support',
    days: 5,
    minutes: 120,
    description: 'Menu that folds away on a phone',
  },
  {
    project: 'WEB',
    task: 8,
    by: 'casey',
    days: 6,
    minutes: 90,
    description: 'First draft of the About page',
  },
  {
    project: 'APP',
    task: 2,
    by: 'support',
    days: 6,
    minutes: 90,
    description: 'Looked into how the app can sign in',
  },
  {
    project: 'INT',
    task: 1,
    by: 'admin',
    days: 10,
    minutes: 120,
    description: 'Moved the first chapters',
  },
];

/** The checklist of WEB-5, each item with who ticked it and how many days ago. */
export const SAMPLE_CHECKLIST: readonly { text: string; ticked?: { by: Who; days: number } }[] = [
  { text: 'Hero with the new photo', ticked: { by: 'support', days: 10 } },
  { text: 'Three services below it', ticked: { by: 'support', days: 6 } },
  { text: 'Reviews from customers' },
  { text: 'Footer with the opening hours' },
];

/** The people who follow WEB-5 beside the lead, its creator and its assignees. */
export const SAMPLE_SUBSCRIBERS: readonly Who[] = ['casey', 'wren'];

/** The links between tasks of WEB: the first blocks (or relates to) the second, and how many days ago. */
export const SAMPLE_LINKS: readonly {
  project: string;
  task: number;
  other: number;
  kind: 'blocks' | 'related';
  days: number;
}[] = [
  { project: 'WEB', task: 4, other: 5, kind: 'blocks', days: 19 },
  { project: 'WEB', task: 5, other: 10, kind: 'related', days: 18 },
];
