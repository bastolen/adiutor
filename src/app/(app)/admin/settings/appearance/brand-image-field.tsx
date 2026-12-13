/**
 * @file The file field of the logo and icon dialogs on the General tab
 * (decision 0052), with the image chosen in it before it's uploaded and the
 * checks the browser can make first: a file is chosen, it's a PNG or JPEG
 * and it isn't too large. Its size and shape are the server's to check. Its
 * text comes from `admin.settings.appearance` and `errors.branding`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { ImageUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';

import Button from '@/components/ui/button';
import type { ActionResult } from '@/lib/action-result';
import { IMAGE_CONTENT_TYPES } from '@/lib/branding';
import { BRAND_IMAGE_ACCEPT, BRAND_IMAGE_MAX_MB } from '@/lib/input-rules';

import { uploadBrandImageAction } from './actions';

/** The image chosen in a field, and an address for its preview. */
export interface ChosenImage {
  /** The file. */
  file: File;
  /** A `blob:` address showing it, until another is chosen or the form goes. */
  url: string;
}

/**
 * The image chosen in a field, with an address to preview it that's let go
 * when another is chosen, the field is emptied or the form goes.
 *
 * @returns The chosen image, if any, and the function that changes it.
 */
export function useChosenImage(): [ChosenImage | null, (file: File | null) => void] {
  const [chosen, setChosen] = useState<ChosenImage | null>(null);
  const shown = useRef<string | null>(null);
  const choose = useCallback((file: File | null) => {
    if (shown.current) {
      URL.revokeObjectURL(shown.current);
    }
    const url = file ? URL.createObjectURL(file) : null;
    shown.current = url;
    setChosen(file && url ? { file, url } : null);
  }, []);
  useEffect(
    () => () => {
      if (shown.current) {
        URL.revokeObjectURL(shown.current);
      }
    },
    [],
  );
  return [chosen, choose];
}

/**
 * The action that uploads a brand image, with what the browser can check
 * first, so a file too large never reaches the server: a refusal is the
 * action's result, and shows where the server's would.
 *
 * @returns The image field's ref, which the checks read the file from, and the action.
 */
export function useUploadBrandImage(): {
  input: RefObject<HTMLInputElement | null>;
  upload: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
} {
  const t = useTranslations('admin.settings.appearance');
  const tErrors = useTranslations('errors.branding');
  const input = useRef<HTMLInputElement>(null);
  /**
   * Why a file can't be uploaded, as far as the browser can tell.
   *
   * @param file - The file chosen, if any.
   * @returns The refusal's text, or `null` when it may be sent.
   */
  const refusalOf = (file: File | undefined): string | null => {
    if (!file) {
      return t('chooseFirst');
    }
    if (file.size === 0) {
      return tErrors('empty');
    }
    if (file.size > BRAND_IMAGE_MAX_MB * 1024 * 1024) {
      return tErrors('tooLarge', { maximum: BRAND_IMAGE_MAX_MB });
    }
    return Object.values(IMAGE_CONTENT_TYPES).includes(file.type)
      ? null
      : tErrors('typeNotAllowed');
  };
  return {
    input,
    /**
     * Uploads the form's image, unless the browser refuses it.
     *
     * @param previous - The previous result.
     * @param formData - Fields `kind` and `file`.
     * @returns The refusal, or the server's result.
     */
    upload: async (previous, formData) => {
      const refusal = refusalOf(input.current?.files?.[0]);
      return refusal ? { ok: false, message: refusal } : uploadBrandImageAction(previous, formData);
    },
  };
}

/** Props for {@link BrandImageField}. */
interface BrandImageFieldProps {
  /** Visible label text. */
  label: string;
  /** Help text under the field: what an image may be. */
  description: string;
  /** The file input, for the checks before an upload (`useUploadBrandImage`). */
  inputRef: RefObject<HTMLInputElement | null>;
  /** The name of the file chosen, if any, shown next to the button. */
  chosenName?: string;
  /** Called with the file chosen, or `null` when the choice is emptied. */
  onChoose: (file: File | null) => void;
}

/**
 * A labelled field for one PNG or JPEG, submitted as `file`: a "Choose
 * image" button that opens the browser's file chooser (its own file input
 * is hidden, as its button would speak the browser's language rather than
 * Adiutor's), and the chosen file's name. The button's name holds the
 * field's label too, so the logo's and the icon's are told apart.
 *
 * @param props - Field props.
 * @param props.label - Visible label text.
 * @param props.description - Help text under the field.
 * @param props.inputRef - The file input's ref.
 * @param props.chosenName - The chosen file's name, if any.
 * @param props.onChoose - Called with the file chosen, or `null`.
 */
export function BrandImageField({
  label,
  description,
  inputRef,
  chosenName = undefined,
  onChoose,
}: BrandImageFieldProps) {
  const t = useTranslations('admin.settings.appearance');
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label id={`${id}-label`} htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          id={`${id}-choose`}
          variant="secondary"
          size="sm"
          aria-labelledby={`${id}-choose ${id}-label`}
          aria-describedby={`${id}-description`}
          onClick={() => inputRef.current?.click()}
        >
          <ImageUp aria-hidden="true" />
          {t('choose')}
        </Button>
        <span className="text-sm wrap-anywhere text-muted-foreground">
          {chosenName ?? t('noneChosen')}
        </span>
        <input
          ref={inputRef}
          id={id}
          type="file"
          name="file"
          accept={BRAND_IMAGE_ACCEPT}
          hidden
          onChange={(event) => onChoose(event.target.files?.[0] ?? null)}
        />
      </div>
      <p id={`${id}-description`} className="text-xs text-muted-foreground">
        {description}
      </p>
    </div>
  );
}
