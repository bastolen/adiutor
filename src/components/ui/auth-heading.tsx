/**
 * @file The title and explanation at the top of a single-column screen such as
 * sign in, setup or a link page.
 */
import type { ReactNode } from 'react';

/**
 * Props for {@link AuthHeading}.
 */
interface AuthHeadingProps {
  /** The screen's `h1`. */
  title: ReactNode;
  /** Short explanation below the title; left out when a message below says it all. */
  description?: ReactNode;
}

/**
 * The screen's only `h1`, with a short explanation below it. Pages with
 * actions, a back link or an avatar use {@link PageHeader} instead. A long
 * name without spaces (the staff's, a company's) breaks instead of making a
 * narrow screen scroll sideways.
 */
export default function AuthHeading({ title, description = undefined }: AuthHeadingProps) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold wrap-anywhere text-foreground">{title}</h1>
      {description && <p className="text-sm wrap-anywhere text-muted-foreground">{description}</p>}
    </div>
  );
}
