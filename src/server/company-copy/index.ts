/**
 * @file Copies of one company's data (decision 0102). This is the module's
 * public API: asking for a copy and listing them, making one a step at a time
 * for the `company-copy` job, the email about it, tidying up, and downloading
 * a part. The code lives in the files next to it. A copy is read through the
 * services the company's own pages use, as a reader who is an Admin of that
 * one company and nobody else (`reader.ts`). Deletions for good throw copies
 * away through `../forget-company-copies`, which this module's own lock comes
 * from.
 */
export { type CompanyCopyView, listCompanyCopies, startCompanyCopy } from './copies';
export { type CopyDownload, default as openCompanyCopy } from './download';
export { giveUpCompanyCopy, default as makeCompanyCopy, tidyCompanyCopies } from './make';
export { default as companyCopyEmailFor } from './notice';
