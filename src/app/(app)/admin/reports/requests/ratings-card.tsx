/**
 * @file The Requests report's Ratings card (decision 0078): per month, the
 * average stars companies gave done requests and how many ratings there
 * were, as a line graph above the table that holds the same numbers; the
 * same per request type over the report's months; and the latest ratings
 * with their comments, each linking to its request. Shown only while
 * ratings are on.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import LineChart from '@/components/ui/charts/line-chart';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import { formatDateTime, formatMonth } from '@/lib/format';
import { MOST_STARS, requestPath } from '@/lib/requests';
import type { RatingTotals, RequestsRatings } from '@/server/reports';

import RatingStars from '../../../_requests/rating-stars';

/**
 * The cells of a month's or a type's ratings: their average and how many.
 *
 * @param totals - The ratings.
 * @param words - How the numbers read.
 * @param words.average - An average, e.g. "4.2".
 * @param words.count - A number of ratings.
 * @param words.none - What a cell without a rating says.
 * @returns The two cells.
 */
function ratingCells(
  totals: RatingTotals,
  words: { average: (average: number) => string; count: (count: number) => string; none: string },
) {
  return (
    <>
      <Td className="text-right tabular-nums">
        {totals.average === null ? (
          <span className="text-muted-foreground">{words.none}</span>
        ) : (
          words.average(totals.average)
        )}
      </Td>
      <Td className="text-right tabular-nums">{words.count(totals.count)}</Td>
    </>
  );
}

/**
 * The Ratings card.
 *
 * @param props - The card's props.
 * @param props.ratings - The report's ratings.
 * @param props.timeZone - The default time zone, which its months are in.
 * @returns The card.
 */
export default async function RequestsRatingsCard({
  ratings,
  timeZone,
}: {
  ratings: RequestsRatings;
  timeZone: string;
}) {
  const [t, locale, readerZone] = await Promise.all([
    getTranslations('admin.reports.requests'),
    getLocale(),
    getTimeZone(),
  ]);
  const words = {
    /**
     * An average, with one decimal at most.
     *
     * @param average - The average stars.
     * @returns It as the reader reads it.
     */
    average: (average: number) => t('ratingAverageValue', { average }),
    /**
     * A number of ratings.
     *
     * @param count - How many.
     * @returns It as the reader reads it.
     */
    count: (count: number) => t('count', { count }),
    none: t('none'),
  };
  const series: ChartSeries[] = [{ key: 'average', label: t('ratingAverage'), colour: 'chart-1' }];
  const any = ratings.months.some(({ count }) => count > 0);
  return (
    <Card
      id="requests-ratings"
      title={t('ratingsTitle')}
      description={t('ratingsDescription', { zone: timeZone })}
      flush
    >
      {any ? (
        <div className="flex flex-col gap-6 pb-2">
          <div className="px-4 sm:px-6">
            <LineChart
              name={t('ratingsGraphName')}
              series={series}
              points={monthPoints(ratings.months, locale, (row) => ({
                // A month without a rating has no value, so the line breaks there.
                values: Object.fromEntries(row.average === null ? [] : [['average', row.average]]),
                shown: {
                  average: row.average === null ? words.none : words.average(row.average),
                },
              }))}
              locale={locale}
              max={MOST_STARS}
            />
          </div>
          <Table caption={t('ratingsCaption')} wide>
            <thead>
              <tr>
                <Th>{t('month')}</Th>
                <Th className="text-right">{t('ratingAverage')}</Th>
                <Th className="text-right">{t('ratingCount')}</Th>
              </tr>
            </thead>
            <tbody>
              {ratings.months.map((row) => (
                <Tr key={row.month}>
                  <Td className="whitespace-nowrap">{formatMonth(row.month, locale)}</Td>
                  {ratingCells(row, words)}
                </Tr>
              ))}
            </tbody>
          </Table>
          <Table caption={t('ratingsTypesCaption')} wide>
            <thead>
              <tr>
                <Th>{t('type')}</Th>
                <Th className="text-right">{t('ratingAverage')}</Th>
                <Th className="text-right">{t('ratingCount')}</Th>
              </tr>
            </thead>
            <tbody>
              {ratings.types.map((row) => (
                <Tr key={row.key}>
                  <Td className="wrap-anywhere">{row.name}</Td>
                  {ratingCells(row, words)}
                </Tr>
              ))}
            </tbody>
          </Table>
          <section aria-labelledby="latest-ratings" className="flex flex-col gap-3 px-4 sm:px-6">
            <h3 id="latest-ratings" className="text-sm font-semibold text-foreground">
              {t('latestRatings')}
            </h3>
            <ul className="flex flex-col divide-y divide-border">
              {ratings.latest.map((rating) => (
                <li
                  key={`${String(rating.number)}-${rating.ratedAt.toISOString()}`}
                  className="flex flex-col gap-1 py-3"
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <RatingStars
                      stars={rating.stars}
                      label={t('ratingStars', { stars: rating.stars, most: MOST_STARS })}
                      size="sm"
                    />
                    <TextLink href={requestPath(rating.number)} standalone>
                      {t('ratedRequest', { reference: rating.reference, title: rating.title })}
                    </TextLink>
                  </span>
                  {rating.comment && (
                    <p className="text-sm wrap-anywhere whitespace-pre-wrap text-foreground">
                      {rating.comment}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t('ratedBy', {
                      name: rating.by,
                      company: rating.companyName,
                      when: formatDateTime(rating.ratedAt, locale, readerZone),
                    })}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-6">{t('ratingsEmpty')}</p>
      )}
    </Card>
  );
}
