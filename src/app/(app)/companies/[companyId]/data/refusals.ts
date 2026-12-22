/**
 * @file Why a part of a copy couldn't be downloaded, as the download's
 * address tells the Data tab, which says so above the list. The download is
 * an ordinary link, so without this a refusal would be an empty page.
 */

/** The query parameter that carries it. */
export const REFUSED_PARAM = 'refused';

/** The reasons; each has its sentence in `companies.data.refused`. */
export const DOWNLOAD_REFUSALS = ['gone', 'signedInAs', 'tooMany', 'storage'] as const;

/** A reason why a part couldn't be downloaded. */
export type DownloadRefusal = (typeof DOWNLOAD_REFUSALS)[number];
