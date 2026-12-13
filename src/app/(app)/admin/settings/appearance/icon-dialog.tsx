/**
 * @file The dialog for the browser tab icon (decision 0052): what it is now
 * and where it comes from, at a tab's size and as on a phone's home screen,
 * and a field to upload an own icon instead. Its text comes from `admin.settings.appearance.icon`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import type { RefObject } from 'react';

import { useStaffName } from '@/components/brand/staff-name';
import SettingDialog from '@/components/ui/setting-dialog';
import { brandIconPath, type BrandIconSource } from '@/lib/branding';
import { BRAND_ICON_MIN_SIDE, BRAND_IMAGE_MAX_MB } from '@/lib/input-rules';

import { BrandImageField, useChosenImage, useUploadBrandImage } from './brand-image-field';

/** The icon made from the brand, as the page passes it. */
export interface ShownIcon {
  /** Its version, for its address. */
  version: string;
  /** What it's drawn from. */
  source: BrandIconSource['kind'];
}

/** Adiutor's own icon. */
const ADIUTOR_ICON = '/brand/icon.svg';

/**
 * The icon at a browser tab's size and as on a phone's home screen (the
 * touch icon at half its size), each with what it is. The pictures are only
 * to look at (`inert`); their captions stay for screen readers.
 *
 * @param props - Preview props.
 * @param props.tab - The tab icon's address.
 * @param props.touch - The touch icon's address.
 */
function IconPreview({ tab, touch }: { tab: string; touch: string }) {
  const t = useTranslations('admin.settings.appearance.icon');
  return (
    <div className="flex flex-wrap items-end gap-6">
      <figure className="flex flex-col items-start gap-2">
        <div
          inert
          className="flex size-14 items-center justify-center rounded-lg border border-border bg-muted"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Adiutor's own icon, a blob: preview or one Adiutor drew at its versioned address; nothing for the image optimizer. */}
          <img src={tab} alt="" width={32} height={32} className="size-8 object-contain" />
        </div>
        <figcaption className="text-xs font-medium text-foreground">{t('tab')}</figcaption>
      </figure>
      <figure className="flex flex-col items-start gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- As above. */}
        <img
          inert
          src={touch}
          alt=""
          width={90}
          height={90}
          className="size-[90px] rounded-[20px] border border-border object-contain"
        />
        <figcaption className="text-xs font-medium text-foreground">{t('touch')}</figcaption>
      </figure>
    </div>
  );
}

/**
 * The icon's preview, which shows a chosen file before it's uploaded, where
 * it comes from, and a field for an own icon.
 *
 * @param props - Component props.
 * @param props.icon - The icon made from the brand, or `null` while it's Adiutor's.
 * @param props.input - The file input's ref.
 */
function IconFields({
  icon,
  input,
}: {
  icon: ShownIcon | null;
  input: RefObject<HTMLInputElement | null>;
}) {
  const t = useTranslations('admin.settings.appearance.icon');
  const staff = useStaffName();
  const [chosen, choose] = useChosenImage();
  const tab = chosen?.url ?? (icon ? brandIconPath(icon.version, 32) : ADIUTOR_ICON);
  const touch = chosen?.url ?? (icon ? brandIconPath(icon.version, 180) : ADIUTOR_ICON);
  const source = chosen ? t('chosen') : t(`source.${icon?.source ?? 'adiutor'}`, { staff });
  return (
    <>
      <input type="hidden" name="kind" value="icon" />
      <div className="flex flex-col gap-2">
        <IconPreview tab={tab} touch={touch} />
        <p className="text-xs text-muted-foreground">{source}</p>
      </div>
      <BrandImageField
        inputRef={input}
        label={t('field')}
        description={t('fieldDescription', {
          maximum: BRAND_IMAGE_MAX_MB,
          minimum: BRAND_ICON_MIN_SIDE,
        })}
        chosenName={chosen?.file.name}
        onChoose={choose}
      />
    </>
  );
}

/**
 * The Browser tab icon row's Edit button and its dialog.
 *
 * @param props - Component props.
 * @param props.icon - The icon made from the brand, or `null` while it's Adiutor's.
 */
export default function IconDialog({ icon }: { icon: ShownIcon | null }) {
  const t = useTranslations('admin.settings.appearance.icon');
  const { input, upload } = useUploadBrandImage();
  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={upload}
      saveLabel={t('upload')}
    >
      <IconFields icon={icon} input={input} />
    </SettingDialog>
  );
}
