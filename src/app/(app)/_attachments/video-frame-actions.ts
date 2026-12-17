/**
 * @file Sends the frame a browser drew of a video it uploaded, as the
 * video's preview (decision 0057, `setVideoFrame`), for a request's text or
 * a task's. It's part of an unsent upload, as uploading is: allowed while a
 * staff member is signed in as a user (decision 0028), though only a
 * request's text then takes the file (a task's refuses, decision 0089). A
 * frame that isn't taken changes nothing the uploader sees but the tile:
 * the video keeps its icon, so nothing is said.
 */
'use server';

import { VIDEO_FRAME_MAX_BYTES } from '@/lib/requests';
import appContext from '@/server/app-context';
import { setVideoFrame } from '@/server/attachments';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';

/**
 * Takes a video's frame: the form's `attachment` (the video's ID) and
 * `frame` (the image).
 *
 * @param form - The video's ID and its frame.
 * @returns Whether the preview was set.
 */
export async function videoFrameAction(form: FormData): Promise<boolean> {
  const attachment = form.get('attachment');
  const frame = form.get('frame');
  if (
    typeof attachment !== 'string' ||
    !(frame instanceof File) ||
    frame.size > VIDEO_FRAME_MAX_BYTES
  ) {
    return false;
  }
  const actor = await getActor();
  try {
    const result = await setVideoFrame(appContext, actor, {
      attachment,
      frame: new Uint8Array(await frame.arrayBuffer()),
    });
    return result.preview;
  } catch (error) {
    if (error instanceof ServiceError) {
      return false;
    }
    throw error;
  }
}
