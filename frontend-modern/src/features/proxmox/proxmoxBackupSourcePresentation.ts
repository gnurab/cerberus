import type { MetadataBadgeTone } from '@/components/shared/MetadataBadge';
import { t } from '@/i18n';

export const PROXMOX_BACKUP_SOURCE_KINDS = ['pbs', 'archive', 'snapshot'] as const;

export type ProxmoxBackupSourceKind = (typeof PROXMOX_BACKUP_SOURCE_KINDS)[number];

export interface ProxmoxBackupSourcePresentation {
  badgeTone: MetadataBadgeTone;
  badgeLabel: string;
  compactFilterLabel: string;
  coverageColumnLabel: string;
  coverageFallbackLabel: string;
  detailFallbackLabel: string;
  filterAriaLabel: string;
  filterLabel: string;
  filterTitle: string;
  sourceTitle: string;
  stateFallbackLabel: string;
  timelineLabel: string;
  timelineSegmentClassName: string;
  timelineSwatchClassName: string;
}

// "Snapshot" means one thing on the Backups page: a guest snapshot, which is
// not a separate backup and never counts as protection. PBS calls its own
// restore points snapshots too, but beside guest snapshots that reads as the
// same thing, so PBS items are named PBS backups here.
// Non-translatable styling (badge tone, timeline colours) stays static; the
// text fields are built per call so they track the active locale.
const SOURCE_STYLE: Record<
  ProxmoxBackupSourceKind,
  Pick<
    ProxmoxBackupSourcePresentation,
    'badgeTone' | 'timelineSegmentClassName' | 'timelineSwatchClassName'
  >
> = {
  pbs: { badgeTone: 'sky', timelineSegmentClassName: 'bg-cyan-500', timelineSwatchClassName: 'bg-cyan-500' },
  archive: { badgeTone: 'info', timelineSegmentClassName: 'bg-blue-500', timelineSwatchClassName: 'bg-blue-500' },
  snapshot: { badgeTone: 'indigo', timelineSegmentClassName: 'bg-violet-500', timelineSwatchClassName: 'bg-violet-500' },
};

const SOURCE_TEXT_KEYS = {
  pbs: {
    badgeLabel: 'proxsrc.pbsBadge',
    compactFilterLabel: 'proxsrc.pbsCompact',
    coverageColumnLabel: 'proxsrc.pbsCovCol',
    coverageFallbackLabel: 'proxsrc.pbsCovFallback',
    detailFallbackLabel: 'proxsrc.pbsDetail',
    filterAriaLabel: 'proxsrc.pbsAria',
    filterLabel: 'proxsrc.pbsFilter',
    filterTitle: 'proxsrc.pbsTitle',
    sourceTitle: 'proxsrc.pbsSource',
    stateFallbackLabel: 'proxsrc.pbsState',
    timelineLabel: 'proxsrc.pbsTimeline',
  },
  archive: {
    badgeLabel: 'proxsrc.archiveBadge',
    compactFilterLabel: 'proxsrc.archiveCompact',
    coverageColumnLabel: 'proxsrc.archiveCovCol',
    coverageFallbackLabel: 'proxsrc.archiveCovFallback',
    detailFallbackLabel: 'proxsrc.archiveDetail',
    filterAriaLabel: 'proxsrc.archiveAria',
    filterLabel: 'proxsrc.archiveFilter',
    filterTitle: 'proxsrc.archiveTitle',
    sourceTitle: 'proxsrc.archiveSource',
    stateFallbackLabel: 'proxsrc.archiveState',
    timelineLabel: 'proxsrc.archiveTimeline',
  },
  snapshot: {
    badgeLabel: 'proxsrc.snapshotBadge',
    compactFilterLabel: 'proxsrc.snapshotCompact',
    coverageColumnLabel: 'proxsrc.snapshotCovCol',
    coverageFallbackLabel: 'proxsrc.snapshotCovFallback',
    detailFallbackLabel: 'proxsrc.snapshotDetail',
    filterAriaLabel: 'proxsrc.snapshotAria',
    filterLabel: 'proxsrc.snapshotFilter',
    filterTitle: 'proxsrc.snapshotTitle',
    sourceTitle: 'proxsrc.snapshotSource',
    stateFallbackLabel: 'proxsrc.snapshotState',
    timelineLabel: 'proxsrc.snapshotTimeline',
  },
} as const;

export function getProxmoxBackupSourcePresentation(
  kind: ProxmoxBackupSourceKind,
): ProxmoxBackupSourcePresentation {
  const keys = SOURCE_TEXT_KEYS[kind];
  return {
    ...SOURCE_STYLE[kind],
    badgeLabel: t(keys.badgeLabel),
    compactFilterLabel: t(keys.compactFilterLabel),
    coverageColumnLabel: t(keys.coverageColumnLabel),
    coverageFallbackLabel: t(keys.coverageFallbackLabel),
    detailFallbackLabel: t(keys.detailFallbackLabel),
    filterAriaLabel: t(keys.filterAriaLabel),
    filterLabel: t(keys.filterLabel),
    filterTitle: t(keys.filterTitle),
    sourceTitle: t(keys.sourceTitle),
    stateFallbackLabel: t(keys.stateFallbackLabel),
    timelineLabel: t(keys.timelineLabel),
  };
}

export function getProxmoxArchiveSourceTitle(isPbsStorage: boolean): string {
  if (isPbsStorage) {
    return t('proxsrc.archiveVolumeTitle');
  }
  return t('proxsrc.archiveSource');
}
