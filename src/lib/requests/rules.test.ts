/**
 * @file Tests for the rules of working on a request.
 */
import { describe, expect, it } from 'vitest';

import permissionsOf from '../../../tests/permissions';
import type { Permission } from '../authz/permissions';
import {
  emailReplyAs,
  isReopening,
  mayAnswerSolution,
  mayRate,
  mayBeAssigned,
  mayChangeStatus,
  mayChangeTime,
  mayContribute,
  mayEditDescription,
  mayEditField,
  mayEditNote,
  mayEditReply,
  mayLogTime,
  mayLogTimeForOthers,
  mayProposeSolution,
  mayReplyWithStatus,
  maySetStatus,
  mayWaitWithReply,
  mayWriteNote,
  requestAudience,
  requestSide,
  statusAfterAnswer,
  statusAfterReply,
  statusChangeKind,
  statusChoices,
  subscriberScope,
  timeCountsByDefault,
} from './rules';
import { REQUEST_STATUSES, type RequestStatus } from './values';

/** A staff member who works on requests. */
const support = permissionsOf('support', null);

/** A staff member who only reads them. */
const finance = permissionsOf('finance', null);

/** Someone at the company who takes part. */
const client = permissionsOf(null, 'client');

/** Someone at the company who only follows. */
const watcher = permissionsOf(null, 'watcher');

describe('requestSide', () => {
  it('is the staff for those who work on requests, also in their own company', () => {
    expect(requestSide(support)).toBe('staff');
    expect(requestSide(permissionsOf('manager', 'client'))).toBe('staff');
    expect(requestSide(permissionsOf('platform_admin', null))).toBe('staff');
  });

  it('is the company for everyone else', () => {
    expect(requestSide(client)).toBe('company');
    expect(requestSide(permissionsOf(null, 'admin'))).toBe('company');
    // Finance only reads requests as staff; as a Client they take part for the company.
    expect(requestSide(permissionsOf('finance', 'client'))).toBe('company');
  });
});

describe('requestAudience', () => {
  it.each<[string, Set<Permission>, boolean, string]>([
    ['Support', support, false, 'staff'],
    ['Support who is also a Client', permissionsOf('support', 'client'), true, 'staff'],
    ['Finance', finance, false, 'staff'],
    ['Finance who is also a Client', permissionsOf('finance', 'client'), true, 'contributor'],
    ['Finance who is also a Watcher', permissionsOf('finance', 'watcher'), true, 'follower'],
    ['a company Admin', permissionsOf(null, 'admin'), true, 'contributor'],
    ['a Client', client, true, 'contributor'],
    ['a Watcher', watcher, true, 'follower'],
  ])('addresses %s as %s', (_who, permissions, isMember, audience) => {
    expect(requestAudience(permissions, isMember)).toBe(audience);
  });
});

describe('isReopening', () => {
  it('is any move from a closed status to one that is worked on', () => {
    expect(isReopening('done', 'open')).toBe(true);
    expect(isReopening('cancelled', 'in_progress')).toBe(true);
  });

  it('is nothing else', () => {
    expect(isReopening('open', 'todo')).toBe(false);
    expect(isReopening('waiting', 'done')).toBe(false);
    expect(isReopening('done', 'cancelled')).toBe(false);
  });
});

describe('mayChangeStatus', () => {
  it('lets the staff who work on requests set any other status, but waiting for approval', () => {
    REQUEST_STATUSES.forEach((from) => {
      REQUEST_STATUSES.forEach((to) => {
        // Waiting for approval comes only with the reply that holds the solution.
        expect(mayChangeStatus(support, from, to, 'company')).toBe(
          from !== to && to !== 'proposed',
        );
      });
    });
  });

  it('never moves an internal request to waiting for the company, but moves one that waits on', () => {
    REQUEST_STATUSES.forEach((from) => {
      REQUEST_STATUSES.forEach((to) => {
        expect(mayChangeStatus(support, from, to, 'internal')).toBe(
          from !== to && to !== 'proposed' && to !== 'waiting',
        );
      });
    });
  });

  it('lets nobody set the status a request already has', () => {
    expect(mayChangeStatus(support, 'done', 'done', 'company')).toBe(false);
    expect(mayChangeStatus(client, 'cancelled', 'cancelled', 'company')).toBe(false);
  });

  it.each<[RequestStatus, RequestStatus[]]>([
    ['open', ['done', 'cancelled']],
    ['todo', ['done', 'cancelled']],
    ['in_progress', ['done', 'cancelled']],
    ['waiting', ['done', 'cancelled']],
    ['done', ['open']],
    ['cancelled', ['open']],
  ])('lets the company move a request that is %s to %j only', (from, allowed) => {
    expect(statusChoices(client, from, 'company')).toEqual(allowed);
    expect(statusChoices(permissionsOf(null, 'admin'), from, 'company')).toEqual(allowed);
  });

  it('lets those who only read change nothing', () => {
    REQUEST_STATUSES.forEach((from) => {
      expect(statusChoices(watcher, from, 'company')).toEqual([]);
      expect(statusChoices(finance, from, 'company')).toEqual([]);
      expect(statusChoices(finance, from, 'internal')).toEqual([]);
    });
  });
});

describe('maySetStatus', () => {
  it('lets the staff who work on requests set every status', () => {
    REQUEST_STATUSES.forEach((to) => expect(maySetStatus(support, to, 'company')).toBe(true));
  });

  it('never sets Waiting for the company or for approval on an internal request, which nobody could answer', () => {
    expect(REQUEST_STATUSES.filter((to) => !maySetStatus(support, to, 'internal'))).toEqual([
      'waiting',
      'proposed',
    ]);
  });

  it('lets the company close and reopen only, whatever the request’s status', () => {
    expect(REQUEST_STATUSES.filter((to) => maySetStatus(client, to, 'company'))).toEqual([
      'open',
      'done',
      'cancelled',
    ]);
  });

  it('lets those who only read set nothing', () => {
    REQUEST_STATUSES.forEach((to) => {
      expect(maySetStatus(watcher, to, 'company')).toBe(false);
      expect(maySetStatus(finance, to, 'company')).toBe(false);
    });
  });
});

describe('statusChoices', () => {
  it('lists every other status for the staff, in order', () => {
    expect(statusChoices(support, 'todo', 'company')).toEqual([
      'open',
      'in_progress',
      'waiting',
      'done',
      'cancelled',
    ]);
  });

  it('leaves waiting for the company out of an internal request’s choices', () => {
    expect(statusChoices(support, 'todo', 'internal')).toEqual([
      'open',
      'in_progress',
      'done',
      'cancelled',
    ]);
    // One that waits already (from before decision 0063) can still be moved on.
    expect(statusChoices(support, 'waiting', 'internal')).toEqual([
      'open',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);
  });

  it('with the status a request has, gives the staff every status but waiting for approval while it doesn’t wait for it', () => {
    REQUEST_STATUSES.forEach((from) => {
      // What the staff's status select offers.
      expect(
        REQUEST_STATUSES.filter(
          (to) => to === from || statusChoices(support, from, 'company').includes(to),
        ),
      ).toEqual(REQUEST_STATUSES.filter((to) => to !== 'proposed' || from === 'proposed'));
    });
  });
});

describe('statusAfterReply', () => {
  it('puts a request back in progress when the company replies while it waits for them', () => {
    expect(statusAfterReply('company', 'waiting')).toBe('in_progress');
  });

  it('leaves the status alone otherwise, also on a closed request', () => {
    expect(statusAfterReply('staff', 'waiting')).toBe('waiting');
    expect(statusAfterReply('company', 'open')).toBe('open');
    expect(statusAfterReply('company', 'done')).toBe('done');
    expect(statusAfterReply('company', 'cancelled')).toBe('cancelled');
  });
});

describe('mayContribute', () => {
  it('lets those who take part write while the company is active', () => {
    const active = { deactivated: false };
    expect(mayContribute(support, active)).toBe(true);
    expect(mayContribute(client, active)).toBe(true);
    expect(mayContribute(permissionsOf(null, 'admin'), active)).toBe(true);
    // Finance and Watchers only read.
    expect(mayContribute(finance, active)).toBe(false);
    expect(mayContribute(watcher, active)).toBe(false);
  });

  it('lets nobody write on a deactivated company’s requests, the staff included', () => {
    const deactivated = { deactivated: true };
    expect(mayContribute(support, deactivated)).toBe(false);
    expect(mayContribute(client, deactivated)).toBe(false);
  });

  it('takes an internal request, which has no company, as active', () => {
    expect(mayContribute(support, null)).toBe(true);
    expect(mayContribute(finance, null)).toBe(false);
  });
});

describe('mayWaitWithReply', () => {
  it('lets the staff who work on requests wait for the company on a request that’s worked on', () => {
    (['open', 'todo', 'in_progress', 'proposed'] as const).forEach((from) => {
      expect(mayWaitWithReply(support, from, 'company')).toBe(true);
    });
  });

  it('never waits for a company on an internal request, which has none', () => {
    (['open', 'todo', 'in_progress'] as const).forEach((from) => {
      expect(mayWaitWithReply(support, from, 'internal')).toBe(false);
    });
  });

  it('refuses a request that waits already or is closed, and everyone else', () => {
    (['waiting', 'done', 'cancelled'] as const).forEach((from) => {
      expect(mayWaitWithReply(support, from, 'company')).toBe(false);
    });
    expect(mayWaitWithReply(finance, 'in_progress', 'company')).toBe(false);
    expect(mayWaitWithReply(client, 'in_progress', 'company')).toBe(false);
  });
});

describe('mayReplyWithStatus', () => {
  it('sends a solution, or waits for the company, only as the page offers it', () => {
    expect(mayReplyWithStatus(support, 'in_progress', 'proposed', 'company')).toBe(true);
    expect(mayReplyWithStatus(support, 'proposed', 'proposed', 'company')).toBe(false);
    expect(mayReplyWithStatus(support, 'in_progress', 'waiting', 'company')).toBe(true);
    // A reply never reopens a closed request to wait for the company.
    expect(mayReplyWithStatus(support, 'done', 'waiting', 'company')).toBe(false);
    expect(mayReplyWithStatus(support, 'cancelled', 'waiting', 'company')).toBe(false);
  });

  it('never sends a solution or waits for the company on an internal request', () => {
    expect(mayReplyWithStatus(support, 'in_progress', 'proposed', 'internal')).toBe(false);
    expect(mayReplyWithStatus(support, 'in_progress', 'waiting', 'internal')).toBe(false);
    expect(mayReplyWithStatus(support, 'open', 'in_progress', 'internal')).toBe(true);
  });

  it('allows any other status the person may change it to', () => {
    expect(mayReplyWithStatus(support, 'open', 'in_progress', 'company')).toBe(true);
    expect(mayReplyWithStatus(client, 'in_progress', 'done', 'company')).toBe(true);
    expect(mayReplyWithStatus(client, 'in_progress', 'in_progress', 'company')).toBe(false);
    expect(mayReplyWithStatus(client, 'in_progress', 'todo', 'company')).toBe(false);
  });
});

describe('mayBeAssigned', () => {
  it('takes the staff who work on requests', () => {
    expect(mayBeAssigned(permissionsOf('platform_admin', null))).toBe(true);
    expect(mayBeAssigned(permissionsOf('manager', null))).toBe(true);
    expect(mayBeAssigned(support)).toBe(true);
  });

  it('refuses Finance, who only read requests, and the people of a company', () => {
    expect(mayBeAssigned(finance)).toBe(false);
    expect(mayBeAssigned(permissionsOf(null, 'admin'))).toBe(false);
    expect(mayBeAssigned(client)).toBe(false);
    expect(mayBeAssigned(watcher)).toBe(false);
  });
});

describe('mayEditDescription', () => {
  it('lets the staff who work on requests and the company’s people who take part edit it', () => {
    expect(mayEditDescription(support, 'open')).toBe(true);
    expect(mayEditDescription(client, 'waiting')).toBe(true);
    expect(mayEditDescription(permissionsOf(null, 'admin'), 'in_progress')).toBe(true);
  });

  it('refuses Watchers and Finance, who only read, and a closed request', () => {
    expect(mayEditDescription(watcher, 'open')).toBe(false);
    expect(mayEditDescription(finance, 'open')).toBe(false);
    expect(mayEditDescription(support, 'done')).toBe(false);
    expect(mayEditDescription(client, 'cancelled')).toBe(false);
  });
});

describe('mayEditField', () => {
  it('lets the staff who work on requests change every field, also on a closed request', () => {
    expect(mayEditField(support, 'open', 'staff')).toBe(true);
    expect(mayEditField(support, 'done', 'company')).toBe(true);
    expect(mayEditField(support, 'cancelled', 'staff')).toBe(true);
  });

  it('lets the company’s people who take part change its own fields while the request is open', () => {
    expect(mayEditField(client, 'open', 'company')).toBe(true);
    expect(mayEditField(permissionsOf(null, 'admin'), 'waiting', 'company')).toBe(true);
    expect(mayEditField(client, 'done', 'company')).toBe(false);
    expect(mayEditField(client, 'open', 'staff')).toBe(false);
  });

  it('refuses Watchers and Finance, who only read', () => {
    expect(mayEditField(watcher, 'open', 'company')).toBe(false);
    expect(mayEditField(finance, 'open', 'company')).toBe(false);
    expect(mayEditField(finance, 'open', 'staff')).toBe(false);
  });
});

describe('mayEditReply', () => {
  it('lets only the one who wrote it edit it, while the request is open', () => {
    expect(mayEditReply(client, 'open', true)).toBe(true);
    expect(mayEditReply(support, 'todo', true)).toBe(true);
    expect(mayEditReply(support, 'open', false)).toBe(false);
    expect(mayEditReply(client, 'done', true)).toBe(false);
    // Someone who no longer takes part (now a Watcher) can't edit what they wrote.
    expect(mayEditReply(watcher, 'open', true)).toBe(false);
  });
});

describe('mayWriteNote', () => {
  it('lets only the staff who work on requests write internal notes', () => {
    expect(mayWriteNote(support)).toBe(true);
    expect(mayWriteNote(permissionsOf('platform_admin', null))).toBe(true);
    // Finance reads notes but doesn't write them; nobody at a company sees them.
    expect(mayWriteNote(finance)).toBe(false);
    expect(mayWriteNote(client)).toBe(false);
    expect(mayWriteNote(permissionsOf(null, 'admin'))).toBe(false);
    expect(mayWriteNote(watcher)).toBe(false);
  });
});

describe('emailReplyAs', () => {
  const active = { deactivated: false };

  it('makes a reply to an email a reply for whoever may contribute', () => {
    expect(emailReplyAs(client, active, false)).toBe('reply');
    expect(emailReplyAs(support, active, false)).toBe('reply');
    expect(emailReplyAs(support, null, false)).toBe('reply');
    // Finance and Watchers only read: their emails can't be answered.
    expect(emailReplyAs(finance, active, false)).toBeNull();
    expect(emailReplyAs(watcher, active, false)).toBeNull();
  });

  it('makes a reply to an email that shows a note a note, and gives nobody else a way to answer it', () => {
    expect(emailReplyAs(support, active, true)).toBe('note');
    expect(emailReplyAs(support, null, true)).toBe('note');
    expect(emailReplyAs(finance, active, true)).toBeNull();
    // Nobody at a company gets such an email, but never could answer one as a reply.
    expect(emailReplyAs(client, active, true)).toBeNull();
  });

  it('gives no way to answer an email about a deactivated company’s request', () => {
    const deactivated = { deactivated: true };
    expect(emailReplyAs(client, deactivated, false)).toBeNull();
    expect(emailReplyAs(support, deactivated, true)).toBeNull();
  });
});

describe('logging time', () => {
  /** A staff Manager, who may log time for colleagues too. */
  const manager = permissionsOf('manager', null);

  it('lets only the staff who work on requests log time', () => {
    expect(mayLogTime(support)).toBe(true);
    expect(mayLogTime(manager)).toBe(true);
    expect(mayLogTime(permissionsOf('platform_admin', null))).toBe(true);
    // Finance reads the time but logs none; nobody at a company logs any.
    expect(mayLogTime(finance)).toBe(false);
    expect(mayLogTime(client)).toBe(false);
    expect(mayLogTime(permissionsOf(null, 'admin'))).toBe(false);
    expect(mayLogTime(watcher)).toBe(false);
  });

  it('lets only staff Admins and Managers log time for a colleague', () => {
    expect(mayLogTimeForOthers(manager)).toBe(true);
    expect(mayLogTimeForOthers(permissionsOf('platform_admin', null))).toBe(true);
    expect(mayLogTimeForOthers(support)).toBe(false);
    expect(mayLogTimeForOthers(finance)).toBe(false);
    expect(mayLogTimeForOthers(client)).toBe(false);
  });

  it('lets whoever logs time correct their own, and staff Admins and Managers anyone’s', () => {
    expect(mayChangeTime(support, true)).toBe(true);
    expect(mayChangeTime(support, false)).toBe(false);
    expect(mayChangeTime(manager, true)).toBe(true);
    expect(mayChangeTime(manager, false)).toBe(true);
    expect(mayChangeTime(permissionsOf('platform_admin', null), false)).toBe(true);
    expect(mayChangeTime(finance, true)).toBe(false);
    expect(mayChangeTime(client, true)).toBe(false);
  });

  it('counts time by default as the type says, and never on an internal request', () => {
    expect(timeCountsByDefault('company', true)).toBe(true);
    expect(timeCountsByDefault('company', false)).toBe(false);
    expect(timeCountsByDefault('internal', true)).toBe(false);
    expect(timeCountsByDefault('internal', false)).toBe(false);
  });
});

describe('mayEditNote', () => {
  it('lets only the one who wrote it edit it, while the request is open and they still work on it', () => {
    expect(mayEditNote(support, 'in_progress', true)).toBe(true);
    expect(mayEditNote(support, 'open', false)).toBe(false);
    expect(mayEditNote(support, 'done', true)).toBe(false);
    // A staff member who now only reads requests (Finance) can't edit what they wrote.
    expect(mayEditNote(finance, 'open', true)).toBe(false);
  });
});

describe('subscriberScope', () => {
  it('lets the staff who work on requests change anyone’s subscription', () => {
    expect(subscriberScope(permissionsOf('platform_admin', null))).toBe('everyone');
    expect(subscriberScope(permissionsOf('manager', null))).toBe('everyone');
    expect(subscriberScope(support)).toBe('everyone');
    // Also in a company they're a member of.
    expect(subscriberScope(permissionsOf('support', 'watcher'))).toBe('everyone');
  });

  it('lets a company’s Admins change their colleagues’', () => {
    expect(subscriberScope(permissionsOf(null, 'admin'))).toBe('colleagues');
    expect(subscriberScope(permissionsOf('finance', 'admin'))).toBe('colleagues');
  });

  it('leaves everyone else their own: Finance, Clients and Watchers', () => {
    expect(subscriberScope(finance)).toBe('self');
    expect(subscriberScope(client)).toBe('self');
    expect(subscriberScope(watcher)).toBe('self');
    expect(subscriberScope(permissionsOf('finance', 'client'))).toBe('self');
  });
});

describe('a solution the company approves', () => {
  it('is proposed by the staff who work on requests, with a reply, while the request is worked on', () => {
    expect(mayProposeSolution(support, 'in_progress', 'company')).toBe(true);
    expect(mayProposeSolution(support, 'waiting', 'company')).toBe(true);
    expect(mayProposeSolution(support, 'proposed', 'company')).toBe(false);
    expect(mayProposeSolution(support, 'done', 'company')).toBe(false);
    expect(mayProposeSolution(finance, 'in_progress', 'company')).toBe(false);
    expect(mayProposeSolution(client, 'in_progress', 'company')).toBe(false);
    // Never through an ordinary change of status.
    expect(statusChoices(support, 'in_progress', 'company')).not.toContain('proposed');
    expect(mayChangeStatus(support, 'in_progress', 'proposed', 'company')).toBe(false);
  });

  it('is never proposed on an internal request, where nobody could approve it', () => {
    expect(mayProposeSolution(support, 'in_progress', 'internal')).toBe(false);
    expect(mayProposeSolution(permissionsOf('platform_admin', null), 'open', 'internal')).toBe(
      false,
    );
  });

  it('is answered by the company’s Admins and Clients, while it waits for them', () => {
    expect(mayAnswerSolution(client, 'proposed')).toBe(true);
    expect(mayAnswerSolution(permissionsOf(null, 'admin'), 'proposed')).toBe(true);
    expect(mayAnswerSolution(watcher, 'proposed')).toBe(false);
    expect(mayAnswerSolution(support, 'proposed')).toBe(false);
    expect(mayAnswerSolution(client, 'waiting')).toBe(false);
  });

  it('is rated by the company’s Admins and Clients while it’s done, never on an internal request', () => {
    expect(mayRate(client, 'done', 'company')).toBe(true);
    expect(mayRate(permissionsOf(null, 'admin'), 'done', 'company')).toBe(true);
    expect(mayRate(watcher, 'done', 'company')).toBe(false);
    expect(mayRate(support, 'done', 'company')).toBe(false);
    expect(mayRate(client, 'cancelled', 'company')).toBe(false);
    expect(mayRate(client, 'proposed', 'company')).toBe(false);
    expect(mayRate(client, 'done', 'internal')).toBe(false);
  });

  it('closes the request when approved and puts it back in progress when denied', () => {
    expect(statusAfterAnswer('approve')).toBe('done');
    expect(statusAfterAnswer('deny')).toBe('in_progress');
    // The company can still cancel, but approves rather than marks it as done.
    expect(statusChoices(client, 'proposed', 'company')).toEqual(['cancelled']);
    // A reply doesn't answer it.
    expect(statusAfterReply('company', 'proposed')).toBe('proposed');
  });

  it('names each change of status for the sentence that tells it', () => {
    expect(statusChangeKind('in_progress', 'proposed', 'staff')).toBe('proposed');
    expect(statusChangeKind('proposed', 'done', 'company')).toBe('approved');
    expect(statusChangeKind('proposed', 'in_progress', 'company')).toBe('denied');
    // The staff taking it back is an ordinary move.
    expect(statusChangeKind('proposed', 'in_progress', 'staff')).toBe('moved');
    expect(statusChangeKind('done', 'open', 'company')).toBe('reopened');
    expect(statusChangeKind('open', 'cancelled', 'company')).toBe('cancelled');
    expect(statusChangeKind('open', 'todo', 'staff')).toBe('moved');
  });
});
