/**
 * @file The Branding card on Settings' General tab: the logo and the browser
 * tab icon (decision 0052) and the brand colours (decision 0049) every page
 * and email shows, each a row with its dialog (decision 0083). Light and dark
 * mode (decision 0053) is a row of the Basics card (`../page.tsx`).
 */
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Logo from '@/components/brand/logo';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import {
  ADIUTOR_COLOURS,
  brandIconPath,
  type BrandColours,
  followedDarkAccent,
  type HexColour,
} from '@/lib/branding';
import ClientMessages from '@/lib/i18n/client-messages';
import type { ForcedTheme } from '@/lib/theme';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getBrandColours, getBrandImageSettings } from '@/server/branding';

import { removeBrandImageAction } from './actions';
import ColoursDialog from './colours-dialog';
import IconDialog from './icon-dialog';
import LogoDialog from './logo-dialog';

/** Adiutor's own icon. */
const ADIUTOR_ICON = '/brand/icon.svg';

/**
 * A colour as a small square, with its name beside it.
 *
 * @param props - Component props.
 * @param props.colour - The colour.
 * @param props.label - What it's for.
 */
function Swatch({ colour, label }: { colour: HexColour; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        style={{ backgroundColor: colour }}
        className="size-5 shrink-0 rounded-md border border-border-strong"
      />
      {label}
    </span>
  );
}

/**
 * The brand colours in use, as swatches: without the dark accent while every
 * page is kept in light mode, as its dialog leaves it out too.
 *
 * @param props - Component props.
 * @param props.colours - The saved colours.
 * @param props.forced - The mode every page is kept in, or `null` for both.
 */
async function Swatches({
  colours,
  forced,
}: {
  colours: BrandColours;
  forced: ForcedTheme | null;
}) {
  const t = await getTranslations('admin.settings.appearance.colours');
  return (
    <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <Swatch colour={colours.accent ?? ADIUTOR_COLOURS.accent} label={t('accent.label')} />
      {forced !== 'light' && (
        <Swatch
          colour={colours.accentDark ?? followedDarkAccent(colours.accent)}
          label={t('accentDark.label')}
        />
      )}
      <Swatch colour={colours.tint ?? ADIUTOR_COLOURS.tint} label={t('tint.label')} />
    </span>
  );
}

/**
 * Loads and shows the Branding card. An uploaded logo or icon has a Remove
 * button beside Edit. Its text comes from `admin.settings.appearance`, which
 * the dialogs also get through `ClientMessages`, with `errors.branding` for
 * the files the browser refuses.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin who reads it (`staff:manage`, checked by the page).
 * @param props.forced - The mode every page is kept in, which alone is previewed; `null` for both.
 * @param props.staff - The staff's name, whose initials an icon may show.
 * @param props.id - The card's section ID; `branding` by default.
 * @param props.children - Extra rows, shown after the last one.
 */
export default async function BrandingCard({
  actor,
  forced,
  staff,
  id = 'branding',
  children = undefined,
}: {
  actor: Actor;
  forced: ForcedTheme | null;
  staff: string;
  id?: string;
  children?: ReactNode;
}) {
  const t = await getTranslations('admin.settings.appearance');
  const tActions = await getTranslations('common.actions');
  const [colours, images] = await Promise.all([
    getBrandColours(appContext, actor),
    getBrandImageSettings(appContext, actor),
  ]);
  const { icon } = images;
  const noColours = !colours.accent && !colours.accentDark && !colours.tint;
  return (
    <ClientMessages namespaces={['admin.settings.appearance', 'errors.branding']}>
      <Card id={id} title={t('card.title')} description={t('card.description')} flush>
        <SettingList>
          <SettingRow
            name={t('logo.title')}
            value={<Logo height={28} />}
            note={images.logo ? t('logo.own') : t('logo.adiutorsOwn')}
          >
            <LogoDialog logo={images.logo} colours={colours} forced={forced} />
            {images.logo && (
              <RowAction
                action={removeBrandImageAction}
                fields={{ kind: 'logo' }}
                label={tActions('remove')}
                ariaLabel={t('logo.remove')}
                variant="danger-subtle"
                confirm={{
                  title: t('logo.removeTitle'),
                  description: t('logo.removeDescription'),
                  confirmLabel: t('logo.remove'),
                }}
              />
            )}
          </SettingRow>
          <SettingRow
            name={t('icon.title')}
            value={
              // eslint-disable-next-line @next/next/no-img-element -- Adiutor's own icon or one Adiutor drew at its versioned address; nothing for the image optimizer.
              <img
                src={icon ? brandIconPath(icon.version, 32) : ADIUTOR_ICON}
                alt=""
                width={28}
                height={28}
                className="size-7 object-contain"
              />
            }
            note={t(`icon.source.${icon?.source ?? 'adiutor'}`, { staff })}
          >
            <IconDialog icon={icon} />
            {images.ownIcon && (
              <RowAction
                action={removeBrandImageAction}
                fields={{ kind: 'icon' }}
                label={tActions('remove')}
                ariaLabel={t('icon.remove')}
                variant="danger-subtle"
                confirm={{
                  title: t('icon.removeTitle'),
                  description: t('icon.removeDescription'),
                  confirmLabel: t('icon.remove'),
                }}
              />
            )}
          </SettingRow>
          <SettingRow
            name={t('colours.title')}
            value={<Swatches colours={colours} forced={forced} />}
            note={noColours ? t('colours.adiutors') : null}
          >
            <ColoursDialog saved={colours} forced={forced} />
          </SettingRow>
          {children}
        </SettingList>
      </Card>
    </ClientMessages>
  );
}
