/**
 * @file A company's level in a project (decision 0088), as a badge: Work in
 * the highlight colour, Follow quieter. Its text comes from
 * `projects.levels`.
 */
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import type { ProjectLevel } from '@/lib/projects';

/**
 * "Work" or "Follow", by the level's key.
 *
 * @param props - Component props.
 * @param props.level - The company's level.
 */
export default function LevelBadge({ level }: { level: ProjectLevel }) {
  const t = useTranslations('projects.levels');
  return <Badge tone={level === 'work' ? 'accent' : 'neutral'}>{t(`${level}.label`)}</Badge>;
}
