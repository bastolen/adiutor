/**
 * @file A thin horizontal bar showing how much of a whole is done (a
 * project's finished tasks). It is decorative: the caller writes the numbers
 * beside it.
 */
import cn from '@/lib/cn';

/**
 * A rounded bar filled with `value` out of `max`. The track keeps its
 * extent visible with a strong border in light and dark mode, and the fill
 * is the primary colour. Hidden from assistive technology.
 *
 * @param props - Component props.
 * @param props.value - How much is filled; clamped between 0 and `max`.
 * @param props.max - The whole; an empty bar when it's 0 or less.
 * @param props.className - Extra classes for the track (its width, margins).
 */
export default function ProgressBar({
  value,
  max,
  className = undefined,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <div
      aria-hidden="true"
      className={cn(
        'h-2 w-full overflow-hidden rounded-full border border-border-strong bg-muted',
        className,
      )}
    >
      <div
        data-testid="progress-fill"
        className="h-full rounded-full bg-primary"
        style={{ width: `${share * 100}%` }}
      />
    </div>
  );
}
