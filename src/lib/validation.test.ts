/**
 * @file Tests for shared validation.
 */
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import cpuTimeOf from '../../tests/cpu-time';
import {
  FIELD_NAME_MAX_LENGTH,
  IMPERSONATION_REASON_MAX_LENGTH,
  LABEL_NAME_MAX_LENGTH,
  MILESTONE_DESCRIPTION_MAX_LENGTH,
  MILESTONE_NAME_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSKEY_NAME_MAX_LENGTH,
  REQUEST_PREFIX_MAX_LENGTH,
  REQUEST_TEXT_MAX_LENGTH,
  REQUEST_TYPE_NAME_MAX_LENGTH,
  REQUEST_TITLE_MAX_LENGTH,
  SLA_CLOSED_DAY_NAME_MAX_LENGTH,
  SLA_NAME_MAX_LENGTH,
  SLUG_MAX_LENGTH,
  TASK_CHECKLIST_ITEM_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  TIME_DESCRIPTION_MAX_LENGTH,
  WEBHOOK_NAME_MAX_LENGTH,
  WEBHOOK_URL_MAX_LENGTH,
} from './input-rules';
import {
  brandColoursSchema,
  businessHoursFormSchema,
  businessHoursSchema,
  calendarDaySchema,
  CHOOSE_COMPANY_ROLE_MESSAGE,
  CHOOSE_STAFF_ROLE_MESSAGE,
  companyNameSchema,
  fieldDescriptionSchema,
  fieldFillerSchema,
  fieldKindSchema,
  fieldNameSchema,
  fieldOptionNameSchema,
  fieldPlacementSchema,
  fieldValueSchema,
  fieldSchema,
  companyRoleSchema,
  containsWebAddress,
  EMAIL_MAX_LENGTH,
  emailSchema,
  idSchema,
  impersonationReasonSchema,
  labelNameSchema,
  labelToneSchema,
  milestoneDescriptionSchema,
  milestoneNameSchema,
  nameSchema,
  passkeyNameSchema,
  passwordSchema,
  plausibleEmail,
  projectKeySchema,
  projectLevelSchema,
  requestCompanySchema,
  requestDescriptionSchema,
  requestPrefixSchema,
  requestPrioritySchema,
  requestReplySchema,
  requestStatusSchema,
  requestTitleSchema,
  requestTypeDescriptionSchema,
  requestTypeNameSchema,
  requestTypeSchema,
  roleSchema,
  slaClosedDayNameSchema,
  slaCountingSchema,
  slaNameSchema,
  slugSchema,
  staffNameSchema,
  staffRoleSchema,
  taskCommentSchema,
  taskDescriptionSchema,
  taskDueSchema,
  taskPrioritySchema,
  taskStatusSchema,
  taskChecklistItemSchema,
  taskTitleSchema,
  timeDaySchema,
  timeDescriptionSchema,
  imapFormSchema,
  maxFileMbSchema,
  smtpFormSchema,
  storageFormSchema,
  webhookEventsSchema,
  webhookFormatSchema,
  webhookNameSchema,
  webhookTypesSchema,
  webhookUrlSchema,
} from './validation';

describe('emailSchema', () => {
  it('takes an address up to 320 characters and refuses a longer one as no address', () => {
    const longest = `${'a'.repeat(EMAIL_MAX_LENGTH - '@adiutor.test'.length)}@adiutor.test`;

    expect(emailSchema.safeParse(longest).success).toBe(true);
    const tooLong = emailSchema.safeParse(`a${longest}`);
    expect(tooLong.success).toBe(false);
    expect(tooLong.error?.issues.map(({ message }) => message)).toEqual(['validation.email']);
  });

  it('normalizes emails so they match stored addresses', () => {
    expect(emailSchema.parse('  Jane.Doe@Adiutor.TEST ')).toBe('jane.doe@adiutor.test');
  });

  it('rejects invalid emails', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
  });
});

describe('plausibleEmail', () => {
  it('gives an address as it is compared and keyed', () => {
    expect(plausibleEmail('  Jane.Doe@Adiutor.TEST ')).toBe('jane.doe@adiutor.test');
  });

  it('takes an address up to the longest one', () => {
    const longest = `${'a'.repeat(EMAIL_MAX_LENGTH - '@adiutor.test'.length)}@adiutor.test`;

    expect(plausibleEmail(longest)).toBe(longest);
    expect(plausibleEmail(`a${longest}`)).toBeNull();
  });

  it('takes nothing else a client may send as one', () => {
    expect(plausibleEmail('adiutor-tests password typed into the wrong field')).toBeNull();
    expect(plausibleEmail(`${'a'.repeat(10_000)}@adiutor.test`)).toBeNull();
    expect(plausibleEmail('   ')).toBeNull();
    expect(plausibleEmail(undefined)).toBeNull();
    expect(plausibleEmail(['jane@adiutor.test'])).toBeNull();
  });
});

describe('idSchema', () => {
  it('accepts UUIDv7 and rejects anything else', () => {
    expect(idSchema.safeParse('019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b').success).toBe(true);
    expect(idSchema.safeParse('1').success).toBe(false);
  });
});

describe('roleSchema', () => {
  it('accepts known roles only', () => {
    expect(roleSchema.safeParse('watcher').success).toBe(true);
    expect(roleSchema.safeParse('owner').success).toBe(false);
  });
});

describe('companyRoleSchema and staffRoleSchema', () => {
  /**
   * The message a schema refuses a value with, if it does.
   *
   * @param result - What `safeParse` returned.
   * @returns The first issue's message, or `undefined` when the value passed.
   */
  const refusal = (result: z.ZodSafeParseResult<string>) => result.error?.issues[0]?.message;

  it('accepts the company roles only, refusing the rest with one message', () => {
    expect(['admin', 'client', 'watcher'].map((role) => companyRoleSchema.parse(role))).toEqual([
      'admin',
      'client',
      'watcher',
    ]);
    ['manager', 'platform_admin', 'owner', ''].forEach((role) => {
      expect(refusal(companyRoleSchema.safeParse(role))).toBe(CHOOSE_COMPANY_ROLE_MESSAGE);
    });
  });

  it('accepts the staff roles only, refusing the rest with one message', () => {
    expect(
      ['platform_admin', 'manager', 'finance', 'support'].map((role) =>
        staffRoleSchema.parse(role),
      ),
    ).toEqual(['platform_admin', 'manager', 'finance', 'support']);
    ['admin', 'client', 'owner', ''].forEach((role) => {
      expect(refusal(staffRoleSchema.safeParse(role))).toBe(CHOOSE_STAFF_ROLE_MESSAGE);
    });
  });
});

describe('display names (person and company)', () => {
  it('accept ordinary names, including abbreviations with single-letter parts', () => {
    ['Jane Doe', "O'Brien & Sons", 'Adiutor B.V.', 'José', 'Dr. Smith', 'X Æ A-12'].forEach(
      (name) => {
        expect(nameSchema.safeParse(name).success, name).toBe(true);
        expect(companyNameSchema.safeParse(name).success, name).toBe(true);
      },
    );
  });

  it('reject control characters and line breaks', () => {
    ['Jane\nDoe', 'Jane\tDoe', 'Jane\u0000Doe', 'Line1\r\nLine2'].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(false);
      expect(companyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });

  it('reject web addresses: schemes, www and bare domains', () => {
    [
      'Click https://evil.example now',
      'Evil http://evil.example',
      'www.evil.example',
      'evil.example',
      'support at evil.co.uk',
      'Node.js Foundation',
    ].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(false);
      expect(companyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });

  it('accept apostrophes, initials, hyphens and the joiners real names need', () => {
    [
      'Renée O’Neil',
      'J.R.R. Tolkien',
      'Adiutor B.V.',
      'Mary-Jane Watson',
      'Adiutor Tests 2.0',
      // Persian "mi-khaham", with a zero-width non-joiner (U+200C) after the prefix.
      '\u{645}\u{6CC}\u{200C}\u{62E}\u{648}\u{627}\u{647}\u{645}',
      // Devanagari with a zero-width joiner (U+200D), and an emoji family joined by them.
      '\u{915}\u{94D}\u{200D}\u{937}',
      'Adiutor Tests \u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}',
      // A Catalan middle dot and a Japanese name separator aren't full stops.
      'Paral\u{B7}lel',
      '\u{30B8}\u{30E7}\u{30F3}\u{30FB}\u{30B9}\u{30DF}\u{30B9}',
    ].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(true);
      expect(companyNameSchema.safeParse(name).success, name).toBe(true);
    });
  });

  it('reject characters that hide or reorder text', () => {
    [
      // Text direction controls: overrides, embeddings, isolates and marks.
      '\u{202E}moc.nigol-rotuida',
      'Alex \u{202E}nimdA',
      'Alex \u{202A}Admin\u{202C}',
      'Alex \u{2066}Admin\u{2069}',
      'Alex \u{2067}Admin\u{2069}',
      'Alex\u{200E} Admin',
      'Alex\u{200F} Admin',
      'Alex\u{61C} Admin',
      // Invisible characters.
      'Alex\u{200B} Admin',
      'Alex\u{2060} Admin',
      'Alex\u{2063} Admin',
      'Alex\u{FEFF} Admin',
      'Alex\u{34F} Admin',
      'Alex\u{17B4} Admin',
      'a\u{180E}',
      'Alex\u{2065} Admin',
      'Alex\u{206A} Admin',
      // Fillers: letters to Unicode, blank to the eye. A name of only one shows as nothing.
      '\u{3164}',
      '\u{3164}\u{3164}',
      'Alex\u{115F} Admin',
      'Alex\u{1160} Admin',
      'Alex\u{FFA0} Admin',
      // Tag characters.
      '\u{E0041}x',
      // Line and paragraph separators.
      'Alex\u{2028}Admin',
      'Alex\u{2029}Admin',
    ].forEach((name) => {
      const result = nameSchema.safeParse(name);
      expect(result.success, name).toBe(false);
      expect(result.error?.issues.map((issue) => issue.message)).toContain(
        'validation.name.hiddenCharacters',
      );
      expect(companyNameSchema.safeParse(name).success, name).toBe(false);
    });
    // At either end they're trimmed away, like spaces.
    expect(nameSchema.parse('\u{FEFF}Alex Admin\u{2028}')).toBe('Alex Admin');
  });

  it('reject a name with nothing to see in it', () => {
    [
      // The joiners names need are allowed inside a name, but aren't a name.
      '\u{200C}\u{200C}',
      '\u{200D}\u{200D}',
      // Accents and variation selectors change a character; alone they show nothing.
      '\u{301}\u{301}',
      '\u{FE0F}\u{FE0F}',
      // A soft hyphen and a blank Braille pattern.
      '\u{AD}\u{AD}',
      '\u{2800}\u{2800}',
    ].forEach((name) => {
      expect(
        nameSchema.safeParse(name).error?.issues.map((issue) => issue.message),
        name,
      ).toEqual(['validation.name.noVisibleCharacter']);
      expect(
        companyNameSchema.safeParse(name).error?.issues.map((issue) => issue.message),
        name,
      ).toEqual(['validation.companyName.noVisibleCharacter']);
      expect(
        staffNameSchema.safeParse(name).error?.issues.map((issue) => issue.message),
        name,
      ).toEqual(['validation.staffName.noVisibleCharacter']);
    });
    // One such character is no name either.
    expect(nameSchema.safeParse('\u{200C}').success).toBe(false);
    // A filler is refused as a hidden character first: that message says what to remove.
    expect(nameSchema.safeParse('\u{3164}').error?.issues[0]?.message).toBe(
      'validation.name.hiddenCharacters',
    );
  });

  it('accept names whose joiners, accents and emoji come with something to see', () => {
    [
      // Persian "mi-khaham", with a zero-width non-joiner (U+200C) after the prefix.
      '\u{645}\u{6CC}\u{200C}\u{62E}\u{648}\u{627}\u{647}\u{645}',
      // An emoji made with the variation selector (U+FE0F), alone and after a name.
      '\u{2764}\u{FE0F}\u{2764}\u{FE0F}',
      'Adiutor Tests \u{2764}\u{FE0F}',
      // A letter with a combining accent.
      'Zoe\u{308}',
    ].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(true);
      expect(companyNameSchema.safeParse(name).success, name).toBe(true);
      expect(staffNameSchema.safeParse(name).success, name).toBe(true);
    });
  });

  it('reject web addresses written with look-alike dots, full-width letters or hidden characters', () => {
    [
      'Security team: sign in at adiutor-login\u{3002}com',
      'Security team: sign in at adiutor-login\u{FF0E}com',
      'Security team: sign in at adiutor-login\u{FF61}com',
      'Security team: sign in at adiutor-login\u{2024}com',
      'Security team: sign in at adiutor-login\u{FE52}com',
      'adiutor-login\u{FF0E}\u{FF43}\u{FF4F}\u{FF4D}',
      'Security team: sign in at adiutor-login.c\u{200B}om',
      // Joiners are allowed in names, but not inside a domain.
      'Security team: sign in at adiutor-login.c\u{200D}om',
      // A soft hyphen is a format character too.
      'Security team: sign in at adiutor-login.c\u{AD}om',
      '\u{FF48}\u{FF54}\u{FF54}\u{FF50}\u{FF53}\u{FF1A}\u{FF0F}\u{FF0F}adiutor',
    ].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(false);
      expect(companyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });

  it('reject domains in other scripts and bare IPv4 addresses', () => {
    [
      // Cyrillic look-alike letters.
      'sign in at \u{430}diutor.\u{440}\u{444}',
      'adiutor-login.\u{441}om',
      // A Devanagari top-level domain, whose vowel signs are marks.
      'adiutor.\u{92D}\u{93E}\u{930}\u{924}',
      'sign in at 203.0.113.7/login',
      '203.0.113.7',
      '203\u{FF0E}0\u{FF0E}113\u{FF0E}7',
    ].forEach((name) => {
      expect(nameSchema.safeParse(name).success, name).toBe(false);
      expect(companyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });
});

describe('a name far too long', () => {
  /** A megabyte, what a form or an action can send, with a line break halfway that a later rule refuses. */
  const megabyte = `${'a'.repeat(500_000)}\n${'a'.repeat(500_000)}`;

  it.each([
    ['nameSchema', nameSchema, 'validation.name.tooLong'],
    ['companyNameSchema', companyNameSchema, 'validation.companyName.tooLong'],
    ['staffNameSchema', staffNameSchema, 'validation.staffName.tooLong'],
    ['requestTypeNameSchema', requestTypeNameSchema, 'validation.requestTypeName.tooLong'],
    ['fieldNameSchema', fieldNameSchema, 'validation.fieldName.tooLong'],
    ['fieldDescriptionSchema', fieldDescriptionSchema, 'validation.fieldDescription.tooLong'],
    ['fieldOptionNameSchema', fieldOptionNameSchema, 'validation.fieldOptionName.tooLong'],
    ['webhookNameSchema', webhookNameSchema, 'validation.webhookName.tooLong'],
    ['slaNameSchema', slaNameSchema, 'validation.slaName.tooLong'],
    ['slaClosedDayNameSchema', slaClosedDayNameSchema, 'validation.slaClosedDayName.tooLong'],
    ['webhookUrlSchema', webhookUrlSchema(true), 'validation.webhookUrl.tooLong'],
    ['passkeyNameSchema', passkeyNameSchema, 'validation.passkeyName.tooLong'],
    ['requestTitleSchema', requestTitleSchema, 'validation.requestTitle.tooLong'],
    ['timeDescriptionSchema', timeDescriptionSchema, 'validation.timeDescription.tooLong'],
    ['milestoneNameSchema', milestoneNameSchema, 'validation.milestoneName.tooLong'],
    [
      'milestoneDescriptionSchema',
      milestoneDescriptionSchema,
      'validation.milestoneDescription.tooLong',
    ],
    ['labelNameSchema', labelNameSchema, 'validation.labelName.tooLong'],
    [
      'requestTypeDescriptionSchema',
      requestTypeDescriptionSchema,
      'validation.requestTypeDescription.tooLong',
    ],
    [
      'impersonationReasonSchema',
      impersonationReasonSchema,
      'validation.impersonationReason.tooLong',
    ],
  ] as const)('is refused by %s for its length alone, quickly', (_name, schema, tooLong) => {
    const { result: issues, ms: took } = cpuTimeOf(() =>
      schema.safeParse(megabyte).error?.issues.map((issue) => issue.message),
    );

    // The rules after the length never read it: the web-address check alone would take minutes.
    expect(issues).toEqual([tooLong]);
    expect(took).toBeLessThan(1000);
  });
});

describe('containsWebAddress', () => {
  it.each([
    ['a long word, then a dot', `${'a'.repeat(1_000_000)}.`],
    ['words joined by dashes, then a dot', `${'a-'.repeat(500_000)}.`],
    [
      'letters with accents and dashes, then a dot',
      `${`a${'\u{301}'.repeat(50)}-`.repeat(19_000)}.`,
    ],
    ['initials, then slashes after something else', `${'a.'.repeat(500_000)}#://`],
    ['a scheme of digits', `${'1'.repeat(1_000_000)}://`],
    ['many schemes of digits', `${'1'.repeat(100)}://`.repeat(9_700)],
  ])('reads %s in time in proportion to its length', (_what, text) => {
    const { result: found, ms: took } = cpuTimeOf(() => containsWebAddress(text));

    expect(found).toBe(false);
    // Reading on from each character to the end would take minutes; reading once, milliseconds.
    expect(took).toBeLessThan(1000);
  });

  it('still finds an address after a long run of letters', () => {
    const run = 'a'.repeat(1_000_000);
    expect(containsWebAddress(`${run} adiutor.dev`)).toBe(true);
    expect(containsWebAddress(`${run} https://x`)).toBe(true);
    expect(containsWebAddress(`${run}-${'\u{301}'.repeat(3)}.dev`)).toBe(true);
    expect(containsWebAddress(`${run} www.x`)).toBe(true);
  });

  it('finds a scheme only in a word that starts with a letter, and no label ending in a dash', () => {
    expect(containsWebAddress('adiutor-.dev')).toBe(false);
    expect(containsWebAddress('1http://')).toBe(false);
    expect(containsWebAddress('_http://')).toBe(false);
    expect(containsWebAddress('+http://')).toBe(true);
    expect(containsWebAddress('1a://')).toBe(false);
    expect(containsWebAddress('1.a://')).toBe(true);
  });
});

describe('passkeyNameSchema', () => {
  it('accepts names of 1 to 64 characters, trimmed, web addresses included', () => {
    expect(passkeyNameSchema.parse('  Work laptop ')).toBe('Work laptop');
    expect(passkeyNameSchema.safeParse('a').success).toBe(true);
    expect(passkeyNameSchema.safeParse('a'.repeat(PASSKEY_NAME_MAX_LENGTH)).success).toBe(true);
    // It isn't quoted in emails, so a name like a device's model passes.
    expect(passkeyNameSchema.safeParse('1Password on adiutor.dev').success).toBe(true);
  });

  it('refuses empty and too long names', () => {
    ['', '   ', 'a'.repeat(PASSKEY_NAME_MAX_LENGTH + 1)].forEach((name) => {
      expect(passkeyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });

  it('refuses line breaks, control characters and characters that hide or reorder text', () => {
    [
      'Work\nlaptop',
      'Work\tlaptop',
      'Work \u{202E}potpal',
      'Work\u{200B} laptop',
      'Work \u{2066}laptop\u{2069}',
      'Work\u{FEFF} laptop',
      'Work\u{2028}laptop',
    ].forEach((name) => {
      expect(passkeyNameSchema.safeParse(name).success, name).toBe(false);
    });
  });

  it('allows the joiners real names need', () => {
    expect(passkeyNameSchema.safeParse('\u{915}\u{94D}\u{200D}\u{937} laptop').success).toBe(true);
  });
});

describe('impersonationReasonSchema', () => {
  it('keeps a trimmed reason, web addresses included, and makes an empty one null', () => {
    expect(impersonationReasonSchema.parse('  Ticket at https://adiutor.dev/t/12 ')).toBe(
      'Ticket at https://adiutor.dev/t/12',
    );
    expect(impersonationReasonSchema.parse('')).toBeNull();
    expect(impersonationReasonSchema.parse('   ')).toBeNull();
    expect(
      impersonationReasonSchema.safeParse('a'.repeat(IMPERSONATION_REASON_MAX_LENGTH)).success,
    ).toBe(true);
  });

  it('refuses reasons that are too long, or hide or break text', () => {
    ['a'.repeat(IMPERSONATION_REASON_MAX_LENGTH + 1), 'Line\nbreak', 'Hidden \u{202E}txet'].forEach(
      (reason) => {
        expect(impersonationReasonSchema.safeParse(reason).success, reason).toBe(false);
      },
    );
  });
});

describe('requestTitleSchema', () => {
  it('keeps a trimmed title, web addresses included', () => {
    expect(requestTitleSchema.parse('  portal.adiutor.dev is down ')).toBe(
      'portal.adiutor.dev is down',
    );
    expect(requestTitleSchema.safeParse('a'.repeat(REQUEST_TITLE_MAX_LENGTH)).success).toBe(true);
  });

  it('refuses titles that are empty, too long, of several lines, or that hide text', () => {
    [
      '',
      '   ',
      'a'.repeat(REQUEST_TITLE_MAX_LENGTH + 1),
      'Two\nlines',
      'Hidden \u{202E}txet',
    ].forEach((title) => {
      expect(requestTitleSchema.safeParse(title).success, title).toBe(false);
    });
  });
});

describe('requestDescriptionSchema and requestReplySchema', () => {
  it('keep the lines of a text and clean it instead of refusing it', () => {
    expect(
      requestDescriptionSchema.parse('  Steps:\r\n1. Open the page\u200b\r\n2. Wait\u0000 '),
    ).toBe('Steps:\n1. Open the page\n2. Wait');
    expect(requestReplySchema.parse('See https://adiutor.dev/docs\n\nThanks!')).toBe(
      'See https://adiutor.dev/docs\n\nThanks!',
    );
  });

  it('count the length of what is saved, not of what the form sent', () => {
    // A form sends a line break as two characters; saved, it is one.
    const lines = `${'a'.repeat(REQUEST_TEXT_MAX_LENGTH - 2)}\r\nb`;
    expect(lines.length).toBe(REQUEST_TEXT_MAX_LENGTH + 1);
    expect(requestDescriptionSchema.parse(lines)).toHaveLength(REQUEST_TEXT_MAX_LENGTH);
    expect(requestReplySchema.safeParse('a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1)).success).toBe(
      false,
    );
  });

  it('refuse a text with nothing to read in it', () => {
    ['', '  \r\n ', '\u200b\u0000'].forEach((text) => {
      expect(requestDescriptionSchema.safeParse(text).success, text).toBe(false);
      expect(requestReplySchema.safeParse(text).success, text).toBe(false);
    });
  });
});

describe('requestCompanySchema', () => {
  it('takes a URL name or an ID as it was chosen, trimmed', () => {
    expect(requestCompanySchema.parse(' adiutor-tests ')).toBe('adiutor-tests');
    expect(requestCompanySchema.parse('01890a5d-ac96-774b-bcce-b302099a8057')).toBe(
      '01890a5d-ac96-774b-bcce-b302099a8057',
    );
  });

  it('asks for a company when none was chosen', () => {
    ['', '   ', undefined, null].forEach((value) => {
      expect(requestCompanySchema.safeParse(value).error?.issues[0]?.message).toBe(
        'validation.requestCompany',
      );
    });
  });
});

describe('request types, priorities and statuses', () => {
  it('accept their own values only', () => {
    expect(requestTypeSchema.parse('new_feature')).toBe('new_feature');
    // Any key of the right form: whether a type has it is for the services.
    expect(requestTypeSchema.parse('printers_2')).toBe('printers_2');
    expect(requestTypeSchema.safeParse('New feature').success).toBe(false);
    expect(requestTypeSchema.safeParse('').success).toBe(false);
    expect(requestPrioritySchema.parse('high')).toBe('high');
    expect(requestPrioritySchema.safeParse('urgent').success).toBe(false);
    expect(requestStatusSchema.parse('in_progress').toString()).toBe('in_progress');
    expect(requestStatusSchema.safeParse('closed').success).toBe(false);
  });
});

describe('requestPrefixSchema', () => {
  it('saves the prefix in capitals', () => {
    expect(requestPrefixSchema.parse(' ad ')).toBe('AD');
    expect(requestPrefixSchema.parse('help1')).toBe('HELP1');
    expect(requestPrefixSchema.parse('a'.repeat(REQUEST_PREFIX_MAX_LENGTH))).toBe('AAAAA');
  });

  it('refuses anything that is not one to five letters or digits starting with a letter', () => {
    ['', '1AD', 'A-D', 'A D', 'a'.repeat(REQUEST_PREFIX_MAX_LENGTH + 1), 'ÄD'].forEach((prefix) => {
      expect(requestPrefixSchema.safeParse(prefix).success, prefix).toBe(false);
    });
  });
});

describe('projectKeySchema and projectLevelSchema', () => {
  it('saves a key in capitals', () => {
    expect(projectKeySchema.parse(' web ')).toBe('WEB');
    expect(projectKeySchema.parse('Web2')).toBe('WEB2');
    expect(projectKeySchema.parse('a'.repeat(10))).toBe('AAAAAAAAAA');
  });

  it('refuses anything but two to ten plain letters or digits starting with a letter', () => {
    ['', 'W', '1WEB', 'WEB-1', 'W B', 'a'.repeat(11), 'ÄB', 'ßa', 'ﬁx', 'ǆa'].forEach((key) => {
      expect(projectKeySchema.safeParse(key).success, key).toBe(false);
    });
  });

  it('takes the two levels only', () => {
    expect(projectLevelSchema.parse('follow')).toBe('follow');
    expect(projectLevelSchema.parse('work')).toBe('work');
    expect(projectLevelSchema.safeParse('manage').success).toBe(false);
  });
});

describe('milestone and label schemas', () => {
  it('takes a milestone’s name of one line, without a web address', () => {
    expect(milestoneNameSchema.parse('  Launch ')).toBe('Launch');
    expect(milestoneNameSchema.safeParse('  ').success).toBe(false);
    expect(milestoneNameSchema.parse('a'.repeat(MILESTONE_NAME_MAX_LENGTH))).toHaveLength(
      MILESTONE_NAME_MAX_LENGTH,
    );
    ['a'.repeat(MILESTONE_NAME_MAX_LENGTH + 1), 'Two\nlines', 'Launch adiutor.dev'].forEach(
      (name) => {
        expect(milestoneNameSchema.safeParse(name).success, name).toBe(false);
      },
    );
  });

  it('takes a milestone’s description of one line, or none, web addresses too', () => {
    expect(milestoneDescriptionSchema.parse('')).toBe('');
    expect(milestoneDescriptionSchema.parse('  ')).toBe('');
    expect(milestoneDescriptionSchema.parse(' See adiutor.dev for the plan. ')).toBe(
      'See adiutor.dev for the plan.',
    );
    ['a'.repeat(MILESTONE_DESCRIPTION_MAX_LENGTH + 1), 'Two\nlines', 'Hidden\u202emark'].forEach(
      (description) => {
        expect(milestoneDescriptionSchema.safeParse(description).success, description).toBe(false);
      },
    );
  });

  it('takes a label’s name of one line, without a web address, and the tones only', () => {
    expect(labelNameSchema.parse(' Needs review ')).toBe('Needs review');
    ['', 'a'.repeat(LABEL_NAME_MAX_LENGTH + 1), 'Two\nlines', 'adiutor.dev'].forEach((name) => {
      expect(labelNameSchema.safeParse(name).success, name).toBe(false);
    });
    expect(labelToneSchema.parse('purple')).toBe('purple');
    expect(labelToneSchema.safeParse('danger').error?.issues.map(({ message }) => message)).toEqual(
      ['validation.labelTone'],
    );
  });
});

describe('task schemas', () => {
  it('takes a title of one line, and an empty description', () => {
    expect(taskTitleSchema.parse('  Replace the hero image ')).toBe('Replace the hero image');
    expect(taskTitleSchema.safeParse('').success).toBe(false);
    expect(taskTitleSchema.safeParse('a'.repeat(TASK_TITLE_MAX_LENGTH + 1)).success).toBe(false);
    expect(taskTitleSchema.safeParse('Two\nlines').success).toBe(false);
    expect(taskDescriptionSchema.parse('')).toBe('');
    expect(taskDescriptionSchema.parse('Line\r\nnext')).toBe('Line\nnext');
  });

  it('takes a checklist item of one line, trimmed', () => {
    expect(taskChecklistItemSchema.parse('  Write the copy ')).toBe('Write the copy');
    expect(taskChecklistItemSchema.safeParse('  ').success).toBe(false);
    expect(
      taskChecklistItemSchema.safeParse('a'.repeat(TASK_CHECKLIST_ITEM_MAX_LENGTH + 1)).success,
    ).toBe(false);
    expect(taskChecklistItemSchema.safeParse('Two\nlines').success).toBe(false);
    expect(taskChecklistItemSchema.safeParse('Hidden\u202emark').success).toBe(false);
  });

  it('needs a comment to say something', () => {
    expect(taskCommentSchema.safeParse('   ').success).toBe(false);
    expect(taskCommentSchema.parse('Looks good.')).toBe('Looks good.');
  });

  it('takes the statuses and priorities only', () => {
    expect(taskStatusSchema.parse('in_review')).toBe('in_review');
    expect(taskStatusSchema.safeParse('waiting').success).toBe(false);
    expect(taskPrioritySchema.parse('high')).toBe('high');
    expect(taskPrioritySchema.safeParse('urgent').success).toBe(false);
  });

  it('takes a due date that exists from 2000 to 2099, or none', () => {
    expect(taskDueSchema.parse('2026-12-18')).toBe('2026-12-18');
    expect(taskDueSchema.parse(' ')).toBeNull();
    expect(taskDueSchema.parse('')).toBeNull();
    ['2026-02-30', '1999-12-31', '2100-01-01', '18-12-2026', 'tomorrow'].forEach((day) => {
      expect(taskDueSchema.safeParse(day).success, day).toBe(false);
    });
  });
});

describe('slugs', () => {
  it('validates slugs', () => {
    expect(slugSchema.safeParse('adiutor-tests').success).toBe(true);
    expect(slugSchema.safeParse('Adiutor Tests').success).toBe(false);
    expect(slugSchema.safeParse('-adiutor').success).toBe(false);
  });
});

describe('messages', () => {
  /**
   * The first issue a schema refuses a value with: its message is a key in
   * the `validation` catalogue, and a length check carries its limit.
   *
   * @param schema - The schema.
   * @param value - The value.
   * @returns The issue, or `undefined` when the value passed.
   */
  const issueFor = (schema: z.ZodType, value: string) => schema.safeParse(value).error?.issues[0];

  it('name the field, since forms show one message above all their fields', () => {
    const tooLong = 'a'.repeat(NAME_MAX_LENGTH + 1);
    expect(issueFor(companyNameSchema, 'A')).toMatchObject({
      message: 'validation.companyName.tooShort',
      minimum: 2,
    });
    expect(issueFor(companyNameSchema, tooLong)).toMatchObject({
      message: 'validation.companyName.tooLong',
      maximum: NAME_MAX_LENGTH,
    });
    expect(issueFor(staffNameSchema, tooLong)).toMatchObject({
      message: 'validation.staffName.tooLong',
      maximum: NAME_MAX_LENGTH,
    });
    expect(issueFor(nameSchema, tooLong)).toMatchObject({
      message: 'validation.name.tooLong',
      maximum: NAME_MAX_LENGTH,
    });
    expect(issueFor(nameSchema, '  ')?.message).toBe('validation.name.empty');
    expect(issueFor(slugSchema, 'a'.repeat(SLUG_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.slug.tooLong',
      maximum: SLUG_MAX_LENGTH,
    });
    expect(issueFor(slugSchema, 'Adiutor Tests')?.message).toBe('validation.slug.format');
    expect(issueFor(passwordSchema, 'short')).toMatchObject({
      message: 'validation.password.tooShort',
      minimum: 12,
    });
    expect(issueFor(passwordSchema, 'a'.repeat(129))).toMatchObject({
      message: 'validation.password.tooLong',
      maximum: 128,
    });
    expect(issueFor(passkeyNameSchema, 'a'.repeat(PASSKEY_NAME_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.passkeyName.tooLong',
      maximum: PASSKEY_NAME_MAX_LENGTH,
    });
    expect(issueFor(passkeyNameSchema, ' ')?.message).toBe('validation.passkeyName.empty');
    expect(issueFor(passkeyNameSchema, 'Work\nlaptop')?.message).toBe(
      'validation.passkeyName.controlCharacters',
    );
    expect(issueFor(requestTitleSchema, ' ')?.message).toBe('validation.requestTitle.empty');
    expect(issueFor(requestTitleSchema, 'a'.repeat(REQUEST_TITLE_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.requestTitle.tooLong',
      maximum: REQUEST_TITLE_MAX_LENGTH,
    });
    expect(issueFor(requestTitleSchema, 'Two\nlines')?.message).toBe(
      'validation.requestTitle.controlCharacters',
    );
    expect(issueFor(requestDescriptionSchema, ' ')?.message).toBe(
      'validation.requestDescription.empty',
    );
    expect(
      issueFor(requestDescriptionSchema, 'a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1)),
    ).toMatchObject({
      message: 'validation.requestDescription.tooLong',
      maximum: REQUEST_TEXT_MAX_LENGTH,
    });
    expect(issueFor(requestReplySchema, ' ')?.message).toBe('validation.requestReply.empty');
    expect(issueFor(requestReplySchema, 'a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.requestReply.tooLong',
      maximum: REQUEST_TEXT_MAX_LENGTH,
    });
    expect(issueFor(requestTypeSchema, 'New feature')?.message).toBe('validation.requestType');
    expect(issueFor(requestTypeNameSchema, ' ')?.message).toBe('validation.requestTypeName.empty');
    expect(
      issueFor(requestTypeNameSchema, 'a'.repeat(REQUEST_TYPE_NAME_MAX_LENGTH + 1)),
    ).toMatchObject({
      message: 'validation.requestTypeName.tooLong',
      maximum: REQUEST_TYPE_NAME_MAX_LENGTH,
    });
    expect(issueFor(requestTypeNameSchema, 'See https://adiutor.dev')?.message).toBe(
      'validation.requestTypeName.webAddress',
    );
    expect(issueFor(requestTypeDescriptionSchema, '')?.message).toBe(
      'validation.requestTypeDescription.empty',
    );
    expect(issueFor(requestTypeDescriptionSchema, 'Two\nlines')?.message).toBe(
      'validation.requestTypeDescription.controlCharacters',
    );
    expect(issueFor(fieldSchema, 'Order number')?.message).toBe('validation.field');
    expect(issueFor(fieldNameSchema, ' ')?.message).toBe('validation.fieldName.empty');
    expect(issueFor(fieldNameSchema, 'a'.repeat(FIELD_NAME_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.fieldName.tooLong',
      maximum: FIELD_NAME_MAX_LENGTH,
    });
    expect(fieldDescriptionSchema.parse(' ')).toBe('');
    expect(issueFor(fieldDescriptionSchema, 'Two\nlines')?.message).toBe(
      'validation.fieldDescription.controlCharacters',
    );
    expect(issueFor(fieldOptionNameSchema, '')?.message).toBe('validation.fieldOptionName.empty');
    expect(issueFor(fieldKindSchema, 'colour')?.message).toBe('validation.fieldKind');
    expect(issueFor(fieldFillerSchema, 'everyone')?.message).toBe('validation.fieldFiller');
    expect(issueFor(fieldPlacementSchema, 'sidebar')?.message).toBe('validation.fieldPlacement');
    expect(issueFor(fieldValueSchema('short_text'), 'a'.repeat(201))?.message).toBe(
      'validation.fieldText.tooLong',
    );
    expect(issueFor(fieldValueSchema('short_text'), 'Two\nlines')?.message).toBe(
      'validation.fieldText.controlCharacters',
    );
    expect(issueFor(fieldValueSchema('long_text'), 'a'.repeat(2001))?.message).toBe(
      'validation.fieldText.tooLong',
    );
    expect(issueFor(fieldValueSchema('number'), '1,5')?.message).toBe('validation.fieldNumber');
    expect(issueFor(fieldValueSchema('date'), '2026-02-30')?.message).toBe('validation.fieldDay');
    expect(issueFor(fieldValueSchema('date'), '1899-12-31')?.message).toBe('validation.fieldDay');
    expect(issueFor(fieldValueSchema('yes_no'), 'maybe')?.message).toBe('validation.fieldYesNo');
    expect(issueFor(requestPrioritySchema, 'urgent')?.message).toBe('validation.requestPriority');
    expect(issueFor(requestStatusSchema, 'closed')?.message).toBe('validation.requestStatus');
    expect(issueFor(requestPrefixSchema, 'a-d')?.message).toBe('validation.requestPrefix');
    expect(issueFor(emailSchema, 'nope')?.message).toBe('validation.email');
    expect(issueFor(idSchema, 'nope')?.message).toBe('validation.id');
    expect(issueFor(roleSchema, 'owner')?.message).toBe('validation.role');
  });

  it('name the SLA and the closed day in their messages', () => {
    expect(issueFor(slaNameSchema, ' ')?.message).toBe('validation.slaName.empty');
    expect(issueFor(slaNameSchema, 'a'.repeat(SLA_NAME_MAX_LENGTH + 1))).toMatchObject({
      message: 'validation.slaName.tooLong',
      maximum: SLA_NAME_MAX_LENGTH,
    });
    expect(issueFor(slaNameSchema, 'Gold at adiutor.dev')?.message).toBe(
      'validation.slaName.webAddress',
    );
    expect(issueFor(slaCountingSchema, 'weekdays')?.message).toBe('validation.slaCounting');
    expect(issueFor(slaClosedDayNameSchema, '')?.message).toBe('validation.slaClosedDayName.empty');
    expect(
      issueFor(slaClosedDayNameSchema, 'a'.repeat(SLA_CLOSED_DAY_NAME_MAX_LENGTH + 1)),
    ).toMatchObject({
      message: 'validation.slaClosedDayName.tooLong',
      maximum: SLA_CLOSED_DAY_NAME_MAX_LENGTH,
    });
    expect(issueFor(calendarDaySchema, '2026-02-30')?.message).toBe('validation.slaClosedDay');
    expect(issueFor(calendarDaySchema, ' 2026-12-25 ')).toBeUndefined();
  });

  it('name the logged time’s description and day in their messages', () => {
    expect(issueFor(timeDescriptionSchema, ' ')?.message).toBe('validation.timeDescription.empty');
    expect(
      issueFor(timeDescriptionSchema, 'a'.repeat(TIME_DESCRIPTION_MAX_LENGTH + 1)),
    ).toMatchObject({
      message: 'validation.timeDescription.tooLong',
      maximum: TIME_DESCRIPTION_MAX_LENGTH,
    });
    expect(issueFor(timeDescriptionSchema, 'Two\nlines')?.message).toBe(
      'validation.timeDescription.controlCharacters',
    );
    expect(timeDescriptionSchema.parse('  Fixed the printer ')).toBe('Fixed the printer');
    expect(issueFor(timeDaySchema, '2026-02-30')?.message).toBe('validation.timeDay');
    expect(issueFor(timeDaySchema, 'yesterday')?.message).toBe('validation.timeDay');
    expect(issueFor(timeDaySchema, '')?.message).toBe('validation.timeDay');
    expect(issueFor(timeDaySchema, ' 2026-12-08 ')).toBeUndefined();
  });

  it('refuse a URL name that looks like an ID, since the company’s address takes both', () => {
    expect(issueFor(slugSchema, '01900000-0000-7000-8000-000000000000')?.message).toBe(
      'validation.slug.looksLikeId',
    );
    expect(issueFor(slugSchema, 'adiutor-tests')).toBeUndefined();
  });

  it('call the staff name the name shown to users, not a company name', () => {
    expect(issueFor(staffNameSchema, 'Adiutor.dev')?.message).toBe(
      'validation.staffName.webAddress',
    );
    expect(issueFor(companyNameSchema, 'Adiutor.dev')?.message).toBe(
      'validation.companyName.webAddress',
    );
    expect(issueFor(companyNameSchema, 'Adiutor\tTests')?.message).toBe(
      'validation.companyName.controlCharacters',
    );
  });
});

describe('storageFormSchema', () => {
  it('reads a bucket, with the default region and an empty secret as none', () => {
    expect(
      storageFormSchema.parse({
        driver: 's3',
        endpoint: 'https://files.adiutor.dev',
        region: ' ',
        bucket: 'adiutor',
        accessKeyId: 'key-id',
        secretAccessKey: '',
        forcePathStyle: false,
      }),
    ).toEqual({
      driver: 's3',
      endpoint: 'https://files.adiutor.dev',
      region: 'us-east-1',
      bucket: 'adiutor',
      accessKeyId: 'key-id',
      secretAccessKey: undefined,
      forcePathStyle: false,
    });
  });

  it('reads an SFTP server, with port 22 when it was left empty', () => {
    expect(
      storageFormSchema.parse({
        driver: 'sftp',
        host: 'files.adiutor.dev',
        port: '',
        username: 'adiutor',
        password: 'secret',
        privateKey: '',
        hostKey: ' SHA256:8Tn3u1YtizSXC8tJi132t6S2H2YZA9+pMADqWxgBdls ',
        dir: '/srv/adiutor',
      }),
    ).toMatchObject({ port: 22, password: 'secret', privateKey: undefined });
  });

  it.each([
    [{ driver: 'ftp', dir: '/data' }, 'validation.storage.driver'],
    [{ driver: 'local', dir: '' }, 'validation.storage.folder'],
    [
      { driver: 's3', endpoint: 'ftp://files.adiutor.dev', bucket: 'a', accessKeyId: 'b' },
      'validation.storage.endpoint',
    ],
    [
      {
        driver: 'sftp',
        host: 'files.adiutor.dev',
        port: '70000',
        username: 'adiutor',
        hostKey: 'SHA256:x',
        dir: '/srv',
      },
      'validation.storage.port',
    ],
  ])('refuses %j with %s', (input, message) => {
    const result = storageFormSchema.safeParse({
      region: '',
      secretAccessKey: '',
      forcePathStyle: false,
      password: '',
      privateKey: '',
      ...input,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});

describe('storageFormSchema: bucket names', () => {
  /**
   * The issue a bucket's name gets, if any.
   *
   * @param bucket - The name.
   * @returns The first issue's message, or `undefined` for a name that holds.
   */
  const issueOf = (bucket: string) =>
    storageFormSchema.safeParse({
      driver: 's3',
      endpoint: 'https://files.adiutor.dev',
      region: '',
      bucket,
      accessKeyId: 'key-id',
      secretAccessKey: '',
      forcePathStyle: false,
    }).error?.issues[0]?.message;

  it('takes a name by S3’s own rules', () => {
    expect(issueOf('adiutor-files.2026')).toBeUndefined();
  });

  it.each(['evil.adiutor.test/x', 'Adiutor', 'ab', 'a..b', '192.168.0.1', '-adiutor'])(
    'refuses %s, which isn’t one',
    (bucket) => {
      expect(issueOf(bucket)).toBe('validation.storage.bucketName');
    },
  );
});

describe('maxFileMbSchema', () => {
  it('takes a whole number of megabytes from 1 to the ceiling', () => {
    expect(maxFileMbSchema(50).parse('25')).toBe(25);
    expect(maxFileMbSchema(4).safeParse('5').error?.issues[0]?.message).toBe(
      'validation.storage.maxFileMb.tooBig',
    );
    expect(maxFileMbSchema(50).safeParse('2.5').error?.issues[0]?.message).toBe(
      'validation.storage.maxFileMb.whole',
    );
  });
});

describe('the webhook schemas', () => {
  /**
   * The messages a value gets.
   *
   * @param schema - The schema.
   * @param value - The value.
   * @returns The messages, or none when it passed.
   */
  const messagesFor = (schema: z.ZodType, value: unknown) =>
    schema.safeParse(value).error?.issues.map(({ message }) => message) ?? [];

  it('take a name by the rules for names, as the email that turns a webhook off quotes it', () => {
    expect(webhookNameSchema.parse('  Procurement ')).toBe('Procurement');
    expect(messagesFor(webhookNameSchema, ' ')).toEqual(['validation.webhookName.empty']);
    expect(messagesFor(webhookNameSchema, 'a'.repeat(WEBHOOK_NAME_MAX_LENGTH + 1))).toEqual([
      'validation.webhookName.tooLong',
    ]);
    expect(messagesFor(webhookNameSchema, 'See hooks.adiutor.dev')).toEqual([
      'validation.webhookName.webAddress',
    ]);
  });

  it('take an address by the shared rules, worded for each problem', () => {
    expect(webhookUrlSchema(true).parse(' https://hooks.adiutor.dev/in ')).toBe(
      'https://hooks.adiutor.dev/in',
    );
    expect(messagesFor(webhookUrlSchema(true), '')).toEqual(['validation.webhookUrl.empty']);
    expect(messagesFor(webhookUrlSchema(true), 'hooks.adiutor.dev')).toEqual([
      'validation.webhookUrl.invalid',
    ]);
    expect(messagesFor(webhookUrlSchema(true), 'ftp://hooks.adiutor.dev')).toEqual([
      'validation.webhookUrl.scheme',
    ]);
    expect(messagesFor(webhookUrlSchema(true), 'https://a:b@hooks.adiutor.dev')).toEqual([
      'validation.webhookUrl.credentials',
    ]);
    expect(messagesFor(webhookUrlSchema(true), 'http://hooks.adiutor.dev')).toEqual([
      'validation.webhookUrl.insecure',
    ]);
    expect(messagesFor(webhookUrlSchema(false), 'http://hooks.adiutor.dev')).toEqual([]);
    expect(
      messagesFor(
        webhookUrlSchema(true),
        `https://hooks.adiutor.dev/${'a'.repeat(WEBHOOK_URL_MAX_LENGTH)}`,
      ),
    ).toEqual(['validation.webhookUrl.tooLong']);
  });

  it('take a format, at least one event each once, and type keys each once', () => {
    expect(webhookFormatSchema.parse('chat')).toBe('chat');
    expect(messagesFor(webhookFormatSchema, 'xml')).toEqual(['validation.webhookFormat']);
    expect(webhookEventsSchema.parse(['reply', 'raised', 'reply'])).toEqual(['raised', 'reply']);
    expect(webhookEventsSchema.parse(['time', 'deadline'])).toEqual(['deadline', 'time']);
    expect(webhookEventsSchema.parse(['tags', 'time'])).toEqual(['time', 'tags']);
    expect(webhookEventsSchema.parse(['fields', 'tags'])).toEqual(['tags', 'fields']);
    expect(messagesFor(webhookEventsSchema, [])).toEqual(['validation.webhookEvents.empty']);
    expect(messagesFor(webhookEventsSchema, ['everything'])).toEqual([
      'validation.webhookEvents.unknown',
    ]);
    expect(webhookTypesSchema.parse(['bug', 'hotfix', 'bug'])).toEqual(['bug', 'hotfix']);
    expect(messagesFor(webhookTypesSchema, ['Not a key'])).toEqual([
      'validation.webhookTypes.unknown',
    ]);
  });
});

describe('smtpFormSchema', () => {
  /** The mail server form, as a browser sends it. */
  const FORM = {
    host: ' smtp.adiutor.test ',
    port: '',
    security: 'starttls',
    username: '',
    password: '',
    fromName: ' Adiutor Tests ',
    fromAddress: 'No-Reply@Adiutor.test',
  };

  it('fills in the usual port, and reads empty fields as none typed', () => {
    expect(smtpFormSchema.parse(FORM)).toEqual({
      host: 'smtp.adiutor.test',
      port: 587,
      security: 'starttls',
      username: null,
      password: undefined,
      fromName: 'Adiutor Tests',
      fromAddress: 'no-reply@adiutor.test',
    });
    expect(smtpFormSchema.parse({ ...FORM, security: 'tls' }).port).toBe(465);
    expect(smtpFormSchema.parse({ ...FORM, port: '2525' }).port).toBe(2525);
  });

  it('keeps a password as it was typed, spaces included', () => {
    expect(smtpFormSchema.parse({ ...FORM, password: ' pass word ' }).password).toBe(' pass word ');
  });

  it('takes an IP address as the host, and refuses what isn’t a host', () => {
    expect(smtpFormSchema.parse({ ...FORM, host: '192.0.2.10' }).host).toBe('192.0.2.10');
    expect(
      smtpFormSchema.safeParse({ ...FORM, host: 'smtp adiutor' }).error?.issues[0]?.message,
    ).toBe('validation.smtp.host');
  });

  it('refuses a port out of range, an unknown security and a sender that isn’t an address', () => {
    /**
     * The messages of the form's issues, with some fields changed.
     *
     * @param input - The fields to change.
     * @returns The messages.
     */
    const issues = (input: Record<string, unknown>) =>
      smtpFormSchema.safeParse({ ...FORM, ...input }).error?.issues.map((issue) => issue.message);

    expect(issues({ port: '70000' })).toEqual(['validation.smtp.port']);
    expect(issues({ security: 'ssl' })).toEqual(['validation.smtp.security']);
    expect(issues({ fromAddress: 'no-reply' })).toEqual(['validation.email']);
  });

  it('leaves the sender’s address out when the form didn’t send it', () => {
    expect(smtpFormSchema.parse({ ...FORM, fromAddress: null }).fromAddress).toBeUndefined();
  });
});

describe('imapFormSchema', () => {
  /** The Incoming mail form, as a browser sends it. */
  const FORM = {
    host: ' imap.adiutor.test ',
    port: '',
    security: 'tls',
    username: ' replies@adiutor.test ',
    password: '',
    replyAddress: 'Support@Adiutor.test',
  };

  it('fills in the usual port, and reads an empty password as none typed', () => {
    expect(imapFormSchema.parse(FORM)).toEqual({
      host: 'imap.adiutor.test',
      port: 993,
      security: 'tls',
      username: 'replies@adiutor.test',
      password: undefined,
      replyAddress: 'support@adiutor.test',
    });
    expect(imapFormSchema.parse({ ...FORM, security: 'starttls' }).port).toBe(143);
    expect(imapFormSchema.parse({ ...FORM, security: 'none' }).port).toBe(143);
    expect(imapFormSchema.parse({ ...FORM, port: '1993' }).port).toBe(1993);
  });

  it('keeps a password as it was typed, spaces included', () => {
    expect(imapFormSchema.parse({ ...FORM, password: ' pass word ' }).password).toBe(' pass word ');
  });

  it('takes an IP address as the host, and refuses what isn’t a host', () => {
    expect(imapFormSchema.parse({ ...FORM, host: '192.0.2.10' }).host).toBe('192.0.2.10');
    expect(
      imapFormSchema.safeParse({ ...FORM, host: 'imap adiutor' }).error?.issues[0]?.message,
    ).toBe('validation.imap.host');
  });

  it('requires a username, because a mailbox always signs in', () => {
    expect(imapFormSchema.safeParse({ ...FORM, username: '  ' }).error?.issues[0]?.message).toBe(
      'validation.imap.username',
    );
  });

  it('refuses a port out of range, an unknown security and a reply address that isn’t an address', () => {
    /**
     * The messages of the form's issues, with some fields changed.
     *
     * @param input - The fields to change.
     * @returns The messages.
     */
    const issues = (input: Record<string, unknown>) =>
      imapFormSchema.safeParse({ ...FORM, ...input }).error?.issues.map((issue) => issue.message);

    expect(issues({ port: '70000' })).toEqual(['validation.imap.port']);
    expect(issues({ security: 'ssl' })).toEqual(['validation.imap.security']);
    expect(issues({ replyAddress: 'support' })).toEqual(['validation.email']);
  });
});

describe('brandColoursSchema', () => {
  it('reads each colour as # and lower case, and an empty field as none', () => {
    expect(
      brandColoursSchema.parse({ accent: ' C2185B ', accentDark: '', tint: '#2E7D32' }),
    ).toEqual({ accent: '#c2185b', accentDark: null, tint: '#2e7d32' });
  });

  it('takes an accent for dark mode on its own', () => {
    expect(brandColoursSchema.parse({ accent: '', accentDark: '#ff80ab', tint: ' ' })).toEqual({
      accent: null,
      accentDark: '#ff80ab',
      tint: null,
    });
  });

  it('refuses what isn’t six hex digits, naming the field', () => {
    expect(
      brandColoursSchema
        .safeParse({ accent: '', accentDark: '#ff80a', tint: 'teal' })
        .error?.issues.map((issue) => issue.message),
    ).toEqual(['validation.brandColour.accentDark', 'validation.brandColour.tint']);
  });
});

describe('the business hours', () => {
  /**
   * The messages of the issues a value gives.
   *
   * @param schema - The schema.
   * @param value - The value.
   * @returns Each issue's message.
   */
  const messagesOf = (schema: z.ZodType, value: unknown) =>
    schema.safeParse(value).error?.issues.map(({ message }) => message);

  it('are read from the form: two times and the working days, each once and from Monday on', () => {
    expect(
      businessHoursFormSchema.parse({
        opensAt: '08:30',
        closesAt: '17:00',
        workingDays: ['5', '1', '3', '1'],
      }),
    ).toEqual({ opensAt: 510, closesAt: 1020, workingDays: [1, 3, 5] });
  });

  it('say which time is missing or not a time', () => {
    expect(
      messagesOf(businessHoursFormSchema, { opensAt: '', closesAt: '17:00', workingDays: ['1'] }),
    ).toEqual(['validation.businessHours.opensAt']);
    expect(
      messagesOf(businessHoursFormSchema, {
        opensAt: '09:00',
        closesAt: '25:00',
        workingDays: ['1'],
      }),
    ).toEqual(['validation.businessHours.closesAt']);
  });

  it('refuse a closing time that is not after the opening time, and no working day', () => {
    expect(
      messagesOf(businessHoursFormSchema, {
        opensAt: '17:00',
        closesAt: '09:00',
        workingDays: ['1'],
      }),
    ).toEqual(['validation.businessHours.closesBeforeOpens']);
    expect(
      messagesOf(businessHoursFormSchema, { opensAt: '09:00', closesAt: '17:00', workingDays: [] }),
    ).toEqual(['validation.businessHours.noWorkingDays']);
  });

  it('refuse a day that is not one of the week', () => {
    expect(
      messagesOf(businessHoursFormSchema, {
        opensAt: '09:00',
        closesAt: '17:00',
        workingDays: ['8'],
      }),
    ).toEqual(['validation.checkInput']);
    expect(
      businessHoursSchema.safeParse({ opensAt: 540, closesAt: 1020, workingDays: [0] }).success,
    ).toBe(false);
  });
});

describe('fieldValueSchema', () => {
  it('gives each kind’s value in its written form, and empty to clear the field', () => {
    expect(fieldValueSchema('short_text').parse('  PO-1001 ')).toBe('PO-1001');
    expect(fieldValueSchema('long_text').parse('One\r\nTwo')).toBe('One\nTwo');
    expect(fieldValueSchema('number').parse(' 007.50 ')).toBe('7.5');
    expect(fieldValueSchema('number').parse('')).toBe('');
    expect(fieldValueSchema('date').parse('2026-12-24')).toBe('2026-12-24');
    expect(fieldValueSchema('yes_no').parse('false')).toBe('false');
    expect(fieldValueSchema('yes_no').parse('')).toBe('');
  });

  it('refuses a long text more than twice the limit before cleaning it', () => {
    // Invisible characters are dropped by the cleaning, so this one would fit once cleaned.
    const padded = `${'\u200b'.repeat(2001)}${'a'.repeat(2000)}`;
    const issue = fieldValueSchema('long_text').safeParse(padded).error?.issues[0];
    expect(issue?.message).toBe('validation.fieldText.tooLong');
    expect(issue?.code === 'custom' && issue.params).toEqual({ maximum: 2000 });
    expect(fieldValueSchema('long_text').parse(`${'\u200b'.repeat(2000)}${'a'.repeat(2000)}`)).toBe(
      'a'.repeat(2000),
    );
  });
});
