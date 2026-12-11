/**
 * @file A rating's stars as a picture (decision 0078): five stars, as many
 * of them filled as the rating gives, named for screen readers by the label
 * it's given ("4 of 5 stars"). It renders anywhere: on a request's page and
 * in Reports.
 */
import { Star } from 'lucide-react';

import cn from '@/lib/cn';
import { RATING_STARS } from '@/lib/requests';

/**
 * Five stars, the first `stars` of them filled. The picture is one image
 * with its label; the stars themselves are hidden from screen readers. A
 * filled star is the foreground's colour and an empty one the muted
 * foreground's outline, so the rating never rests on colour alone.
 *
 * @param props - Component props.
 * @param props.stars - How many are filled, from one to five.
 * @param props.label - What it says, e.g. "4 of 5 stars"; left out where the text next to it
 *   says it already (a radio button's label), so the picture is hidden from screen readers.
 * @param props.size - The stars' size: `sm` in a table, `md` on a request.
 */
export default function RatingStars({
  stars,
  label = '',
  size = 'md',
}: {
  stars: number;
  label?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className="inline-flex shrink-0 items-center gap-0.5"
    >
      {RATING_STARS.map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cn(
            size === 'sm' ? 'size-3.5' : 'size-4',
            star <= stars ? 'fill-current text-foreground' : 'text-muted-foreground',
          )}
        />
      ))}
    </span>
  );
}
