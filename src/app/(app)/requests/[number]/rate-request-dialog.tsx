/**
 * @file The company's "Rate this request" dialog on a done request's page
 * (decision 0078): one to five stars and a comment if they like. Its text
 * comes from the `requests` namespace, which the page passes through
 * `ClientMessages`. Opened from the email that asks for a rating, it opens
 * by itself with the stars clicked chosen (`?rate=`), once.
 */
'use client';

import { useTranslations } from 'next-intl';

import { useStaffName } from '@/components/brand/staff-name';
import ActionDialog from '@/components/ui/action-dialog';
import dropParameter from '@/components/ui/drop-parameter';
import RadioField from '@/components/ui/radio-field';
import TextareaField from '@/components/ui/textarea-field';
import { RATING_COMMENT_MAX_LENGTH } from '@/lib/input-rules';
import { RATE_PARAM, RATING_STARS } from '@/lib/requests';

import RatingStars from '../../_requests/rating-stars';
import { rateRequestAction } from './actions';

/** Takes the stars the email's link named out of the address, once the dialog opened. */
function dropRateParameter(): void {
  dropParameter(RATE_PARAM);
}

/**
 * A button that opens a dialog to rate the request, or to change its
 * rating: the stars as a group of radio buttons, highest first, each with
 * its stars in front of its label, and the comment below. The rating it has
 * is chosen to begin with, with its comment.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.current - Its rating, when it has one: the stars it gave and its comment.
 * @param props.arrivedWith - The stars clicked in the email that asks for a rating, when the
 *   page was opened from it: the dialog opens by itself with them chosen (unless the request is rated already, when
 *   it starts from that rating), and the parameter
 *   leaves the address.
 */
export default function RateRequestDialog({
  request,
  current = null,
  arrivedWith = null,
}: {
  request: number;
  current?: { stars: number; comment: string | null } | null;
  arrivedWith?: number | null;
}) {
  // A rating already given wins over the stars of a link, which anyone could send: the
  // dialog still opens, but a hasty Send never lowers a rating unseen.
  const chosen = current?.stars ?? arrivedWith ?? null;
  const t = useTranslations('requests.rating');
  const staff = useStaffName();
  return (
    <ActionDialog
      action={rateRequestAction}
      fields={{ request: String(request) }}
      triggerLabel={current ? t('change') : t('open')}
      title={t('title')}
      description={t('description', { staff })}
      confirmLabel={t('confirm')}
      tone="primary"
      allowedWhileSignedInAs
      openOnArrival={arrivedWith !== null}
      onArrival={dropRateParameter}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-foreground">{t('starsLabel')}</legend>
        {[...RATING_STARS].reverse().map((stars) => (
          <RadioField
            key={stars}
            name="stars"
            value={String(stars)}
            label={t('stars', { stars })}
            leading={<RatingStars stars={stars} />}
            defaultChecked={chosen === stars}
            required
          />
        ))}
      </fieldset>
      <TextareaField
        label={t('commentLabel')}
        name="comment"
        description={t('commentHint', { maximum: RATING_COMMENT_MAX_LENGTH })}
        maxLength={RATING_COMMENT_MAX_LENGTH}
        defaultValue={current?.comment ?? ''}
        rows={4}
      />
    </ActionDialog>
  );
}
