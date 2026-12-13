/**
 * @file The dialog that uploads the logo (decision 0052), with a preview of
 * it on the light and the dark palette. Its text comes from `admin.settings.appearance.logo`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useMemo } from 'react';

import SettingDialog from '@/components/ui/setting-dialog';
import {
  type BrandColours,
  type BrandLogo,
  derivePalette,
  LOGO_RATIO,
  paletteVariables,
  THEME_MODES,
  type ThemeMode,
} from '@/lib/branding';
import { BRAND_IMAGE_MAX_MB, BRAND_LOGO_MIN_HEIGHT } from '@/lib/input-rules';
import type { ForcedTheme } from '@/lib/theme';

import { BrandImageField, useChosenImage, useUploadBrandImage } from './brand-image-field';

/** Adiutor's logo in each mode: dark text on light, light text on dark. */
const ADIUTOR_LOGOS: Readonly<Record<ThemeMode, string>> = {
  light: '/brand/logo.svg',
  dark: '/brand/logo-on-dark.svg',
};

/**
 * The logo on a page of each mode, in the brand's palette: the chosen image
 * before it's uploaded, else the uploaded logo, else Adiutor's. Only to
 * look at (`inert`).
 *
 * @param props - Preview props.
 * @param props.src - The image to show, or `null` for Adiutor's.
 * @param props.colours - The saved brand colours, for each mode's page.
 * @param props.modes - The modes to show: both, or the one every page is kept in.
 */
function LogoPreview({
  src,
  colours,
  modes,
}: {
  src: string | null;
  colours: BrandColours;
  modes: readonly ThemeMode[];
}) {
  const t = useTranslations('admin.settings.appearance.logo');
  const brand = useMemo(() => derivePalette(colours), [colours]);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {modes.map((mode) => (
        <figure key={mode} className="flex flex-col gap-2">
          <div
            inert
            data-testid={`logo-${mode}`}
            style={{ ...paletteVariables(brand, mode), colorScheme: mode }}
            className="flex h-20 items-center rounded-xl border border-border bg-surface px-5"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- A blob: preview or Adiutor's own file; the image optimizer can't fetch the first and needn't copy the others. */}
            <img
              src={src ?? ADIUTOR_LOGOS[mode]}
              alt=""
              className="h-8 w-auto max-w-full object-contain object-left"
            />
          </div>
          <figcaption className="text-xs font-medium text-foreground">{t(mode)}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Props for {@link LogoDialog}. */
interface LogoDialogProps {
  /** The uploaded logo, or `null` while it's Adiutor's. */
  logo: BrandLogo | null;
  /** The saved brand colours, for the preview. */
  colours: BrandColours;
  /** The mode every page is kept in, which alone is previewed; `null` for both. */
  forced?: ForcedTheme | null;
}

/**
 * The logo's preview, which shows a chosen file before it's uploaded, and
 * the file field.
 *
 * @param props - Component props.
 * @param props.logo - The uploaded logo, or `null` while it's Adiutor's.
 * @param props.colours - The saved brand colours, for the preview.
 * @param props.forced - The mode every page is kept in, if any.
 * @param props.input - The file input's ref.
 */
function LogoFields({
  logo,
  colours,
  forced = null,
  input,
}: LogoDialogProps & { input: RefObject<HTMLInputElement | null> }) {
  const t = useTranslations('admin.settings.appearance.logo');
  const [chosen, choose] = useChosenImage();
  let caption = t('adiutors');
  if (chosen) {
    caption = t('chosen');
  } else if (logo) {
    caption = '';
  }
  return (
    <>
      <input type="hidden" name="kind" value="logo" />
      <section aria-label={t('preview')} className="flex flex-col gap-2">
        <LogoPreview
          src={chosen?.url ?? logo?.src ?? null}
          colours={colours}
          modes={forced ? [forced] : THEME_MODES}
        />
        {caption ? <p className="text-xs text-muted-foreground">{caption}</p> : null}
      </section>
      <BrandImageField
        inputRef={input}
        label={t('field')}
        description={t('fieldDescription', {
          maximum: BRAND_IMAGE_MAX_MB,
          minimum: BRAND_LOGO_MIN_HEIGHT,
          widest: LOGO_RATIO.widest,
        })}
        chosenName={chosen?.file.name}
        onChoose={choose}
      />
    </>
  );
}

/**
 * The Logo row's Edit button and its dialog. A chosen file is checked in the
 * browser first (a PNG or JPEG, not too large); the server checks the rest.
 *
 * @param props - Component props.
 * @param props.logo - The uploaded logo, or `null` while it's Adiutor's.
 * @param props.colours - The saved brand colours, for the preview.
 * @param props.forced - The mode every page is kept in, if any.
 */
export default function LogoDialog({ logo, colours, forced = null }: LogoDialogProps) {
  const t = useTranslations('admin.settings.appearance.logo');
  const { input, upload } = useUploadBrandImage();
  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={upload}
      saveLabel={t('upload')}
    >
      <LogoFields logo={logo} colours={colours} forced={forced} input={input} />
    </SettingDialog>
  );
}
