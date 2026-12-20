/**
 * @file The content of a held mail's page (decision 0075): it reads the mail
 * without using it (`readHeldMail`) and shows what fits. That's the mail as
 * the request it would be raised as, or as the reply it would add to the
 * request its subject names, with the button that does it; what it became;
 * or why it can't be raised or added, with a way on.
 */
import {
  CircleCheck,
  Clock,
  LinkIcon,
  type LucideIcon,
  Mail,
  MailX,
  MessageSquareReply,
  Paperclip,
  ShieldAlert,
  UserX,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Alert from '@/components/ui/alert';
import AuthHeading from '@/components/ui/auth-heading';
import Button from '@/components/ui/button';
import IconTile from '@/components/ui/icon-tile';
import MarkdownText from '@/components/ui/markdown/markdown-text';
import { formatFileSize } from '@/lib/format';
import getReaderTimes from '@/lib/i18n/request-times';
import {
  HELD_MAIL_DAYS,
  type HeldMailProblem,
  type LeftOutFile,
  type LeftOutFiles,
  MAIL_MAX_BYTES,
} from '@/lib/incoming-mail';
import { SECURITY_PAGE } from '@/lib/redirect';
import { MAX_ATTACHMENTS_PER_TEXT, requestPath } from '@/lib/requests';
import appContext from '@/server/app-context';
import { requestStaffName } from '@/server/branding';
import { ServiceError, serviceErrorMessage } from '@/server/errors';
import { type HeldMailTarget, type HeldMailView, readHeldMail } from '@/server/incoming-mail';

import HeldMailForm from './held-mail-form';

/** Where people go on from a page whose mail they can no longer raise or add. */
const HOME_PATH = '/dashboard';

/** Where a request is raised on its page instead, after signing in. */
const NEW_REQUEST_PATH = '/requests/new';

/** The largest mail that's read, in MB, as the page says it. */
const MAIL_MAX_MB = MAIL_MAX_BYTES / (1024 * 1024);

/** A held mail that can be raised or added now. */
type UsableView = Extract<HeldMailView, { state: 'usable' }>;

/** Where the one button of a page that can't confirm the mail goes, and what it says. */
interface WayOn {
  /** Where it goes. */
  href: string;
  /** What it says. */
  label: string;
}

/**
 * What became of the mail or why it can't be raised or added, with one way on.
 *
 * @param props - Component props.
 * @param props.icon - The tile's icon.
 * @param props.success - Whether it's good news (the tile is green).
 * @param props.title - The heading.
 * @param props.description - What it means, or what to do.
 * @param props.href - Where the button goes.
 * @param props.label - The button's text.
 * @param props.children - More to know, between the heading and the button.
 */
function Outcome({
  icon,
  success = false,
  title,
  description,
  href,
  label,
  children = null,
}: WayOn & {
  icon: LucideIcon;
  success?: boolean;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <IconTile icon={icon} tone={success ? 'success' : 'muted'} size="lg" />
      <AuthHeading title={title} description={description} />
      {children}
      <Button variant="secondary" fullWidth asChild>
        <Link href={href}>{label}</Link>
      </Button>
    </div>
  );
}

/**
 * Says the link can't be looked up now (too many tries from this address).
 *
 * @param props - Component props.
 * @param props.message - What's wrong.
 * @param props.staff - The staff's name, for the way on ("Go to …").
 */
function LinkProblem({ message, staff }: { message: string; staff: string }) {
  const t = useTranslations('requests.heldMail');
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-foreground">{t('linkProblemHeading')}</h1>
      <Alert tone="error">{message}</Alert>
      <Button variant="secondary" fullWidth asChild>
        <Link href={HOME_PATH}>{t('goHome', { staff })}</Link>
      </Button>
    </div>
  );
}

/**
 * The files of the mail that were left out, each by name with why, and how
 * many more: when it came, or, once it's confirmed, when it was confirmed too.
 *
 * @param props - Component props.
 * @param props.leftOut - The files.
 * @param props.confirmed - Whether the mail was raised or added (they weren't added) or not yet
 *   (they won't be).
 * @param props.attachThere - Whether to say they can be attached on the request's page.
 */
function LeftOutList({
  leftOut,
  confirmed,
  attachThere = false,
}: {
  leftOut: LeftOutFiles;
  confirmed: boolean;
  attachThere?: boolean;
}) {
  const t = useTranslations('requests.heldMail');
  const count = leftOut.files.length + leftOut.more;

  /**
   * One file left out, by name, with why.
   *
   * @param file - The file.
   * @returns The sentence.
   */
  const line = (file: LeftOutFile) => {
    switch (file.reason) {
      case 'tooLarge':
        return t('reasons.tooLarge', { name: file.name, maximum: file.maximum });
      case 'tooMany':
        return t('reasons.tooMany', { name: file.name, maximum: MAX_ATTACHMENTS_PER_TEXT });
      default:
        return t(`reasons.${file.reason}`, { name: file.name });
    }
  };

  return (
    <Alert tone="warning">
      <div className="flex flex-col gap-1">
        <p>{confirmed ? t('leftOutUsed', { count }) : t('leftOut', { count })}</p>
        <ul className="flex flex-col gap-0.5">
          {leftOut.files.map((file, index) => (
            // eslint-disable-next-line react/no-array-index-key -- a fixed list, rendered once; names can repeat
            <li key={index} className="wrap-anywhere">
              {line(file)}
            </li>
          ))}
          {leftOut.more > 0 && <li>{t('more', { count: leftOut.more })}</li>}
        </ul>
        {attachThere && <p>{t('attachThere', { count })}</p>}
      </div>
    </Alert>
  );
}

/**
 * One part of the mail as the request or the reply shows it: its label, and its value.
 *
 * @param props - Component props.
 * @param props.term - The label.
 * @param props.children - The value.
 */
function MailPart({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

/**
 * The mail as what it would become. A new request shows the company, when
 * there's no choice, and its title; a reply shows the request it's added to,
 * by its number and title. Then its text, as it was written (read only,
 * formatted on the server like a request's text, so nothing in it runs or
 * loads), and the files that are added with it, by name and size.
 *
 * @param props - Component props.
 * @param props.view - The held mail.
 */
function MailPreview({ view }: { view: UsableView }) {
  const t = useTranslations('requests.heldMail');
  const locale = useLocale();
  const [only] = view.kind === 'request' && view.companies.length === 1 ? view.companies : [];
  return (
    <dl className="flex flex-col gap-4 rounded-lg border border-border p-4">
      {view.kind === 'reply' ? (
        <MailPart term={t('requestLabel')}>
          <span dir="auto" className="font-medium wrap-anywhere">
            {t('requestValue', { reference: view.request.reference, title: view.request.title })}
          </span>
        </MailPart>
      ) : (
        <>
          {only && <MailPart term={t('company')}>{only.name}</MailPart>}
          <MailPart term={t('titleLabel')}>
            <span dir="auto" className="font-medium wrap-anywhere">
              {view.title}
            </span>
          </MailPart>
        </>
      )}
      <MailPart term={t('textLabel')}>
        <MarkdownText
          text={view.body}
          id="held-mail"
          fallback={
            <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
              {view.body}
            </p>
          }
        />
      </MailPart>
      {view.files.length > 0 && (
        <MailPart term={t('filesLabel', { count: view.files.length })}>
          <ul className="flex flex-col gap-2">
            {view.files.map((file, index) => (
              // eslint-disable-next-line react/no-array-index-key -- a fixed list, rendered once; names can repeat
              <li key={index} className="flex items-start gap-2">
                <Paperclip
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="wrap-anywhere">{file.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatFileSize(file.size, locale)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </MailPart>
      )}
    </dl>
  );
}

/**
 * Looks the held mail up and shows the step that fits. A mail that can be
 * confirmed shows what it would become (`MailPreview`): a new request, or a
 * reply to the request its subject names; the files left out of it; and the
 * button that raises or adds it; nothing happens until it's pressed.
 * Anything else says what became of the mail or why it can't be raised or
 * added, with one way on: for a reply, the request's page while it names
 * one (`target`), where its person can reply instead.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the link's token.
 */
export default async function HeldMailStep({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, t, staff, locale, times] = await Promise.all([
    params,
    getTranslations('requests.heldMail'),
    requestStaffName(),
    getLocale(),
    getReaderTimes(),
  ]);
  let view: HeldMailView;
  try {
    view = await readHeldMail(appContext, token);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'rate_limited') {
      return <LinkProblem message={serviceErrorMessage(error, locale)} staff={staff} />;
    }
    throw error;
  }

  /**
   * Says why the mail can't be raised as a request as it is, and that it can
   * be raised on the page instead.
   *
   * @param problem - Why.
   * @returns The sentences.
   */
  const problemText = (problem: HeldMailProblem) => {
    switch (problem) {
      case 'tooBig':
        return t('problems.tooBig', { maximum: MAIL_MAX_MB });
      case 'holdsEmail':
        return t('problems.holdsEmail', { staff });
      default:
        return t(`problems.${problem}`);
    }
  };

  /**
   * Says why the mail can't be added as a reply as it is, and that its
   * person can reply on the request's page instead.
   *
   * @param problem - Why.
   * @returns The sentences.
   */
  const replyProblemText = (problem: HeldMailProblem) => {
    switch (problem) {
      case 'tooBig':
        return t('replyProblems.tooBig', { maximum: MAIL_MAX_MB });
      case 'holdsEmail':
        return t('replyProblems.holdsEmail', { staff });
      default:
        return t(`replyProblems.${problem}`);
    }
  };
  const onPage: WayOn = { href: NEW_REQUEST_PATH, label: t('raiseOnPage') };
  const home: WayOn = { href: HOME_PATH, label: t('goHome', { staff }) };

  /**
   * The way on from a reply that can't be added: the request's page while
   * the page names it, else home.
   *
   * @param target - The request it would have been added to, if the page names it.
   * @returns Where the button goes, and what it says.
   */
  const toRequest = (target: HeldMailTarget | null): WayOn =>
    target ? { href: requestPath(target.reference), label: t('openRequest') } : home;

  switch (view.state) {
    case 'unknown':
      return (
        <Outcome
          icon={LinkIcon}
          title={t('unknownHeading')}
          description={t('unknownDescription')}
          {...onPage}
        />
      );
    case 'expired':
      return view.kind === 'reply' ? (
        <Outcome
          icon={Clock}
          title={t('expiredHeading')}
          description={t('expiredReplyDescription', { days: HELD_MAIL_DAYS })}
          {...toRequest(view.target)}
        />
      ) : (
        <Outcome
          icon={Clock}
          title={t('expiredHeading')}
          description={t('expiredDescription', { days: HELD_MAIL_DAYS })}
          {...onPage}
        />
      );
    case 'unavailable':
      return view.kind === 'reply' ? (
        <Outcome
          icon={UserX}
          title={t('unavailableReplyHeading')}
          description={t('unavailableReplyDescription')}
          {...home}
        />
      ) : (
        <Outcome
          icon={UserX}
          title={t('unavailableHeading')}
          description={t('unavailableDescription')}
          {...home}
        />
      );
    case 'needsMfa':
      return (
        <Outcome
          icon={ShieldAlert}
          title={t('needsMfaHeading')}
          description={
            view.kind === 'reply' ? t('needsMfaReplyDescription') : t('needsMfaDescription')
          }
          href={SECURITY_PAGE}
          label={t('setUpMfa')}
        />
      );
    case 'problem':
      return view.kind === 'reply' ? (
        <Outcome
          icon={MailX}
          title={t('problemReplyHeading')}
          description={replyProblemText(view.problem)}
          {...toRequest(view.target)}
        />
      ) : (
        <Outcome
          icon={MailX}
          title={t('problemHeading')}
          description={problemText(view.problem)}
          {...onPage}
        />
      );
    case 'used': {
      const { kind, target, leftOut } = view;
      const files = leftOut && (
        <LeftOutList leftOut={leftOut} confirmed attachThere={target !== null} />
      );
      if (target) {
        return (
          <Outcome
            icon={CircleCheck}
            success
            title={
              kind === 'reply'
                ? t('usedReplyHeading', { reference: target.reference })
                : t('usedHeading', { reference: target.reference })
            }
            description={
              kind === 'reply'
                ? t('usedReplyDescription', { staff })
                : t('usedDescription', { staff })
            }
            href={requestPath(target.reference)}
            label={t('openRequest')}
          >
            {files}
          </Outcome>
        );
      }
      return (
        <Outcome
          icon={CircleCheck}
          success
          title={kind === 'reply' ? t('usedReplyGoneHeading') : t('usedGoneHeading')}
          description={kind === 'reply' ? t('usedReplyGoneDescription') : t('usedGoneDescription')}
          {...home}
        >
          {files}
        </Outcome>
      );
    }
    default: {
      const when = times.dateTime(view.receivedAt);
      return (
        <div className="flex flex-col gap-6">
          <IconTile icon={view.kind === 'reply' ? MessageSquareReply : Mail} size="lg" />
          {view.kind === 'reply' ? (
            <AuthHeading
              title={t('askReplyHeading', { reference: view.request.reference })}
              description={t('askReplyDescription', { staff, when })}
            />
          ) : (
            <AuthHeading
              title={t('askHeading')}
              description={t('askDescription', { staff, when })}
            />
          )}
          <MailPreview view={view} />
          {view.leftOut && <LeftOutList leftOut={view.leftOut} confirmed={false} />}
          {view.kind === 'reply' ? (
            <HeldMailForm token={token} kind="reply" />
          ) : (
            <HeldMailForm token={token} kind="request" companies={view.companies} />
          )}
          <p className="text-sm text-muted-foreground">
            {view.kind === 'reply' ? t('nothingYetReply') : t('nothingYet')}
          </p>
        </div>
      );
    }
  }
}
