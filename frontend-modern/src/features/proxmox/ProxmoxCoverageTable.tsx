import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  type Accessor,
  type JSX,
} from 'solid-js';

import {
  InlineDetailPanel,
  DetailSectionTable,
  compactDetailRows,
  compactDetailSections,
  makeDetailRow,
  type DetailSection,
  type DetailValueTone,
} from '@/components/shared/DetailSectionTable';
import { ResourceDetailDrawerSupportDisclosure } from '@/components/Infrastructure/ResourceDetailDrawerSupportDisclosure';
import { InlineDetailTableRow } from '@/components/shared/InlineDetailTableRow';
import { InlineNotice } from '@/components/shared/InlineNotice';
import { StatusDot } from '@/components/shared/StatusDot';
import { TableCell, TableHead, TableRow } from '@/components/shared/Table';
import {
  formatPlatformTableBytesValue,
  formatPlatformTableDateTimeValue,
  getPlatformTableCellClassForKind,
  getPlatformTableHeadClassForKind,
  PlatformDetailTable,
  PlatformDetailTableBody,
  PlatformDetailTableHeader,
  PlatformTableEmptyState,
  PlatformTableShell,
} from '@/features/platformPage/sharedPlatformPage';
import {
  getPlatformResourceDetailRowInteractionProps,
  PlatformResourceDetailToggleButton,
} from '@/features/platformPage/PlatformResourceDetailTableRow';
import { RecordOwnerLink } from '@/features/platformPage/RecordOwnerLink';
import type { StatusIndicatorVariant } from '@/utils/status';
import { useObservedElementWidth } from '@/hooks/useObservedElementWidth';
import { parseBackupTimestampMs } from '@/utils/backupTimestamp';

import {
  getWorkloadRecoveryPostureLabel,
  type WorkloadCoverageRow,
  type CoverageTask,
  type RecoverableArtifact,
} from './proxmoxBackupRecoveryModel';
import { proxmoxBackupWorkloadSubject } from './proxmoxBackupWorkloadSubject';
import { formatDurationFromSeconds, type CoverageSortKey } from './proxmoxBackupsTableModel';
import {
  ArtifactSourceIdentity,
  ArtifactStateBadge,
  BackupStaleDrawerNotice,
  BackupStaleRowCue,
  getProxmoxBackupColumnLabels,
  noUsableSizeNote,
  sizeInProgressNote,
  ProxmoxBackupAgeText,
  ProxmoxBackupWorkloadTypeBadge,
  SortableHead,
  retainBackupTableFocus,
  artifactDateRows,
  artifactStateLabel,
  getBackupWorkloadPVEConnection,
  hasMultipleConnections,
  getBackupWorkloadNodeLabel,
  getBackupWorkloadDisclosureLabel,
} from './proxmoxBackupsTableShared';
import {
  getCoverageColumns,
  getCoverageColumnWidthStyle,
  getCoverageLayoutForContainer,
  isCoverageEvidenceColumnVisible,
  selectCoverageRestoreEvidence,
  selectCoverageTaskEvidence,
  COVERAGE_TASK_EVIDENCE_PAGE_SIZE,
  COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE,
  type CoverageColumnId,
} from './proxmoxBackupsTablePresentation';
import { compactBackupReasonLabel } from './proxmoxBackupVerdict';
import type { BackupStaleNotice } from './proxmoxBackupStaleness';
import { PlatformWindowedRows } from '@/features/platformPage/PlatformWindowedRows';
import { t } from '@/i18n';

// Each evidence column is already named by its header, so an empty cell says
// "None" instead of restating the source ("No PVE backup file"). The long form
// truncated at most widths and stays available as the hover title.
const COVERAGE_EMPTY_LABEL = (): string => t('proxcov.none');
const COVERAGE_NO_BACKUP_TITLE = (): string => t('proxcov.noBackupTitle');
// Matches the posture engine's own wording for a snapshot-only subject.
const COVERAGE_SNAPSHOT_ONLY_TITLE = (): string => t('proxcov.snapshotOnlyTitle');
const COVERAGE_HISTORY_UNKNOWN_TITLE = (): string => t('proxcov.historyUnknownTitle');

// Provider quality supports the backup-age fallback, not absence of every
// restore point. In particular, complete PVE backup enumeration says nothing
// about an unread snapshot list or the posture's retained snapshot evidence.
// A fulfilled raw request and the posture colour cannot establish that either.
const hasCompleteBackupHistory = (row: WorkloadCoverageRow): boolean => {
  const posture = row.protectionPosture;
  const providers = posture?.providerStates ?? [];
  return (
    (posture?.coverage === 'complete' || posture?.coverage === 'none') &&
    providers.length > 0 &&
    providers.every(
      (provider) =>
        provider.historyCompleteness === 'complete' && provider.permissions === 'sufficient',
    )
  );
};

function CoverageAgeFallback(props: {
  unknown?: boolean;
  historyUnknown?: boolean;
  emptyTitle: string;
  compact?: boolean;
}) {
  const unknown = () => props.unknown || props.historyUnknown;
  const title = () =>
    props.unknown
      ? t('proxcov.ageUnknownTitle')
      : props.historyUnknown
        ? COVERAGE_HISTORY_UNKNOWN_TITLE()
        : props.emptyTitle;
  return (
    <span
      class={unknown() ? 'font-semibold text-amber-600 dark:text-amber-300' : 'text-muted'}
      classList={{ 'text-[10px]': unknown() && props.compact }}
      title={title()}
      aria-label={unknown() ? t('proxsh.unknownAge', { title: title() }) : undefined}
    >
      {unknown() ? t('proxsh.unknown') : COVERAGE_EMPTY_LABEL()}
    </span>
  );
}

const coveragePostureVariant = (
  posture: WorkloadCoverageRow['posture'],
): StatusIndicatorVariant => {
  if (posture === 'protected') return 'success';
  if (posture === 'unprotected') return 'danger';
  if (posture === 'attention') return 'warning';
  if (posture === 'checking') return 'info';
  return 'muted';
};

// Colour marks the exception, not the baseline: healthy rows keep neutral text
// (the green dot already signals "fine"), while attention/danger words take an
// amber/red tone so a mixed fleet is scannable at a glance. Matches the
// datastore-usage tones on the Backup servers table and the status-word colour
// pattern in the Replication table.
const statusWordToneClass = (variant: StatusIndicatorVariant): string => {
  if (variant === 'danger') return 'text-red-600 dark:text-red-300';
  if (variant === 'warning') return 'text-amber-600 dark:text-amber-300';
  return 'text-base-content';
};

const statusDetailTone = (variant: StatusIndicatorVariant): DetailValueTone | undefined => {
  if (variant === 'danger') return 'danger';
  if (variant === 'warning') return 'warning';
  return undefined;
};

// The fallback for a row with no reason this build can name.
const compactPostureLabel = (posture: WorkloadCoverageRow['posture']): string => {
  switch (posture) {
    case 'protected':
      return t('proxsh.filterProtected');
    case 'attention':
      return t('proxcov.attnShort');
    case 'unprotected':
      return t('proxcov.unprotShort');
    case 'checking':
      return t('proxcov.checkShort');
    case 'not-evaluated':
      return 'N/A';
    default:
      return t('proxsh.unknown');
  }
};

const taskWordVariant = (label: string): StatusIndicatorVariant => {
  if (label === 'Failed') return 'danger';
  if (label === 'OK') return 'success';
  return 'warning';
};

const providerLabel = (provider: string): string => {
  if (provider === 'proxmox-pbs') return 'Proxmox Backup Server';
  if (provider === 'proxmox-pve') return 'Proxmox VE';
  return provider;
};

const evidenceQualityLabel = (value: string): string => {
  if (!value) return t('proxsh.unknown');
  return value.charAt(0).toUpperCase() + value.slice(1);
};

const providerEvidenceSourceLabel = (source: string | undefined): string => {
  switch (source?.trim()) {
    case 'pbs-backup-enumeration':
      return t('proxcov.pbsInventory');
    case 'pve-backup-enumeration':
      return t('proxcov.pveInventory');
    case 'legacy-recovery-point':
      return t('proxcov.retainedPoint');
    default:
      return source?.trim() || t('proxsh.unknown');
  }
};

const unmatchedBackupsNote = (count: number): string =>
  count === 1 ? t('proxcov.unmatchedVmidSg') : t('proxcov.unmatchedVmidPl', { count });

const postureExplanation = (
  row: WorkloadCoverageRow,
  guestMatchingUnavailable: boolean | undefined,
): string => {
  const unmatched = row.unmatchedPBSEntries
    ? ` ${unmatchedBackupsNote(row.unmatchedPBSEntries)}`
    : '';
  if (row.protectionPosture?.explanation) return `${row.protectionPosture.explanation}${unmatched}`;
  if (row.posture === 'checking') return t('proxcov.checkingBackups');
  if (row.posture === 'not-evaluated') {
    if (guestMatchingUnavailable && row.isOrphaned)
      return t('proxcov.couldNotCheckMatch');
    const guests = row.sameVmidGuestLabels ?? [];
    return guests.length > 0
      ? t('proxcov.guestsWithVmid', { guests: guests.join(', ') })
      : t('proxcov.noMatchNotRated');
  }
  return `${t('proxcov.cannotTellYet')}${unmatched}`;
};

const taskOrderNotice = (): string => t('proxcov.taskOrderNotice');

function CompactCoverageJob(props: { task?: CoverageTask }) {
  const reported = () => props.task?.label.trim() || 'Unknown';
  const label = () => {
    if (!props.task) return t('proxcov.orderUnclear');
    switch (reported()) {
      case 'Failed':
      case 'OK':
        return reported();
      case 'Running':
        return t('proxcov.inFlight');
      default:
        return reported().toLowerCase() === 'unknown' ? t('proxcov.stateUnclear') : t('proxcov.other');
    }
  };
  const tone = () => {
    switch (taskWordVariant(reported())) {
      case 'danger':
        return 'text-red-700 dark:text-red-300';
      case 'success':
        return 'text-emerald-700 dark:text-emerald-300';
      default:
        return 'text-amber-800 dark:text-amber-300';
    }
  };
  // The existing narrow Job column fits short words on two lines without
  // borrowing from the adjacent workload name or independent backup age.
  return (
    <span
      class={`block text-center text-[10px] font-medium leading-tight tracking-tight whitespace-normal ${tone()}`}
      title={props.task ? `Latest task: ${reported()}` : taskOrderNotice()}
    >
      <span class="sr-only">
        Latest task: {reported()}
        {!props.task ? `. ${taskOrderNotice()}` : ''}
      </span>
      <span aria-hidden="true">{label()}</span>
    </span>
  );
}

// Keep the assessment's clocks independent of the currently visible artifacts.
// Use explicit UTC instants, not relative ages which could imply a fresh read
// or turn the evaluation time into a backup completion time.
const assessmentTimeRow = (label: string, value: string | null | undefined) => {
  const ms = parseBackupTimestampMs(value ?? undefined);
  const display =
    ms === undefined
      ? value
        ? 'Unknown'
        : 'Not reported'
      : formatPlatformTableDateTimeValue(ms, {
          dateTimeFormat: {
            year: 'numeric',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            timeZone: 'UTC',
            timeZoneName: 'short',
          },
        });
  return makeDetailRow(label, display, {
    layout: 'stacked',
    wrap: true,
    tone: ms === undefined ? 'muted' : undefined,
    valueContent:
      ms === undefined ? undefined : (
        <time dateTime={value!} class="block whitespace-normal text-left tabular-nums">
          {display}
        </time>
      ),
  });
};

function coverageTaskStatusDetail(task: CoverageTask): string {
  const reported = task.status.trim();
  const word = reported.toLowerCase();
  if (task.label === 'Running' && !reported) return t('proxcov.runningNoVerdict');
  if (task.label === 'Unknown' && (word === 'running' || word === 'active')) {
    return t('proxcov.unknownLast', { reported });
  }
  if (task.label === 'Running' && word === 'active') return t('proxcov.runningReported', { reported });
  return task.label;
}

const buildCoverageTaskSection = (task: CoverageTask, label: string): DetailSection => ({
  label,
  rows: compactDetailRows([
    makeDetailRow(t('proxcov.status'), coverageTaskStatusDetail(task), {
      tone: statusDetailTone(taskWordVariant(task.label)),
      wrap: true,
    }),
    makeDetailRow(
      t('proxcov.started'),
      task.startedMs === undefined ? t('proxsh.unknown') : formatPlatformTableDateTimeValue(task.startedMs),
      { tone: task.startedMs === undefined ? 'warning' : undefined },
    ),
    makeDetailRow(
      t('proxcov.duration'),
      task.durationUnknown
        ? t('proxsh.unknown')
        : task.durationSeconds === undefined
          ? t('proxsh.notReported')
          : task.durationSeconds === 0
            ? '0s'
            : formatDurationFromSeconds(task.durationSeconds),
      { tone: task.durationUnknown ? 'warning' : undefined },
    ),
    makeDetailRow(
      t('proxcov.error'),
      task.error?.trim() || (task.label === 'Failed' ? t('proxsh.notReported') : undefined),
      {
        tone: 'danger',
        valueContent: (
          <span class="block whitespace-pre-wrap text-left font-normal leading-snug wrap-anywhere">
            {task.error?.trim() || t('proxsh.notReported')}
          </span>
        ),
      },
    ),
    makeDetailRow(t('proxcov.taskConnection'), task.instance || t('proxsh.notReported'), { wrap: true }),
    makeDetailRow(t('proxcov.taskNode'), task.node || t('proxsh.notReported'), { wrap: true }),
    makeDetailRow(t('proxcov.taskId'), task.id, { wrap: true }),
  ]),
  footerContent: (
    <>
      <Show when={task.durationUnknown}>
        <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
          {t('proxcov.durationNote')}
        </p>
      </Show>
      <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
        {t('proxcov.connectionNodeNote')}
      </p>
      <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
        {t('proxcov.taskResultNote')}
      </p>
    </>
  ),
});

function CoverageTaskCandidates(props: { tasks: readonly CoverageTask[] }) {
  const [limit, setLimit] = createSignal(COVERAGE_TASK_EVIDENCE_PAGE_SIZE);
  const [retainControl, setRetainControl] = createSignal(false);
  createEffect(() => {
    if (props.tasks.length > COVERAGE_TASK_EVIDENCE_PAGE_SIZE) setRetainControl(true);
  });
  const preview = createMemo(() => selectCoverageTaskEvidence(props.tasks, limit()));
  const counts = createMemo(() => {
    const tasks = props.tasks;
    return [
      [t('proxcov.cntFailed'), tasks.filter((task) => task.label === 'Failed').length],
      [t('proxcov.cntRunning'), tasks.filter((task) => task.label === 'Running').length],
      [t('proxcov.cntOk'), tasks.filter((task) => task.label === 'OK').length],
      [
        t('proxcov.otherStatus'),
        tasks.filter((task) => !['Failed', 'Running', 'OK'].includes(task.label)).length,
      ],
      [t('proxcov.withErrorText'), tasks.filter((task) => task.error?.trim()).length],
      [t('proxcov.unknownStart'), tasks.filter((task) => task.startedMs === undefined).length],
    ]
      .filter(([, count]) => count)
      .map(([label, count]) => `${label}: ${count}`)
      .join(' · ');
  });
  return (
    <Show when={props.tasks.length > 0 || retainControl()}>
      <div class="@container/task-evidence min-w-0 space-y-2" data-coverage-task-candidates>
        <p class="text-[11px] text-muted whitespace-normal wrap-anywhere" role="status">
          {t('proxcov.showingTasks', { shown: preview().length, total: props.tasks.length })}
          <Show when={props.tasks.length === 0}> {t('proxcov.noUncertainTasks')}</Show>
        </p>
        <Show when={props.tasks.length > 0}>
          <p class="text-[11px] text-muted whitespace-normal wrap-anywhere">{counts()}</p>
          <Show when={props.tasks.length > preview().length}>
            <p class="text-[11px] text-muted whitespace-normal wrap-anywhere">
              {t('proxcov.previewSamplesNote')}
            </p>
          </Show>
        </Show>
        {/* Outside rebuilt detail sections: the same control keeps keyboard focus
            through expansion, polling, exhaustion and candidate withdrawal. */}
        <Show when={retainControl()}>
          <button
            type="button"
            class={`min-h-10 rounded-sm px-2 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
              preview().length < props.tasks.length
                ? 'text-blue-600 hover:bg-surface-hover dark:text-blue-400'
                : 'cursor-default text-muted'
            }`}
            aria-disabled={preview().length >= props.tasks.length}
            onClick={() => {
              if (preview().length < props.tasks.length)
                setLimit(preview().length + COVERAGE_TASK_EVIDENCE_PAGE_SIZE);
            }}
          >
            <Show
              when={preview().length < props.tasks.length}
              fallback={<>{t('proxcov.allTasksShown', { count: preview().length })}</>}
            >
              {t('proxcov.showMoreTasks', {
                count: Math.min(
                  COVERAGE_TASK_EVIDENCE_PAGE_SIZE,
                  props.tasks.length - preview().length,
                ),
              })}
            </Show>
          </button>
        </Show>
        <Show when={props.tasks.length > 0}>
          <DetailSectionTable
            wrapValues
            sections={[
              {
                label: t('proxcov.taskOrder'),
                // The literal Unknown value is always a renderable detail row.
                rows: [makeDetailRow(t('proxcov.latestTask'), t('proxsh.unknown'), { tone: 'warning' })!],
                footerContent: (
                  <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
                    {taskOrderNotice()}
                  </p>
                ),
              },
            ]}
          />
          {/* Keep existing cards when another page is revealed. Rebuilding one
              large sections array would recreate every previous task as well. */}
          <div class="grid min-w-0 grid-cols-1 gap-2 @min-[48rem]/task-evidence:grid-cols-2 @min-[64rem]/task-evidence:grid-cols-3">
            <For each={preview()}>
              {(task) => (
                <div class="min-w-0" data-coverage-task-card={task.id}>
                  <DetailSectionTable
                    wrapValues
                    sections={[
                      buildCoverageTaskSection(
                        task,
                        t('proxcov.possibleLatestTask', { n: props.tasks.indexOf(task) + 1 }),
                      ),
                    ]}
                  />
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  );
}

// Provider outcomes can come from an inventory observation or a retained point.
// The rollup may keep a newer point's outcome beside an older observation's
// source, so neither "Job" nor "Collection" accurately names every outcome.
// Keep its reported value, identify the source, and leave actual task/point
// states in their own sections. Provider quality explains a posture, not a job.
const buildCoverageDetailSections = (row: WorkloadCoverageRow): DetailSection[] =>
  compactDetailSections([
    {
      label: t('proxrec.workload'),
      rows: compactDetailRows([
        makeDetailRow(t('proxrec.type'), row.workload.typeLabel),
        makeDetailRow(getProxmoxBackupColumnLabels().targetId, row.workload.vmid),
        makeDetailRow(t('proxrec.node'), getBackupWorkloadNodeLabel(row.workload)),
        makeDetailRow(t('proxrec.pveConnectionLabel'), getBackupWorkloadPVEConnection(row.workload), {
          wrap: true,
        }),
      ]),
    },
    row.protectionPosture
      ? {
          label: t('proxcov.protectionAssessment'),
          rows: compactDetailRows([
            assessmentTimeRow(t('proxcov.evaluated'), row.protectionPosture.evaluatedAt),
            assessmentTimeRow(
              t('proxcov.latestSuccessfulPoint'),
              row.protectionPosture.lastSuccessfulPointAt,
            ),
            assessmentTimeRow(t('proxcov.lastVerified'), row.protectionPosture.lastVerifiedAt),
          ]),
          footerContent: (
            <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
              {t('proxcov.assessmentNote')}
            </p>
          ),
        }
      : null,
    row.latestTask ? buildCoverageTaskSection(row.latestTask, t('proxcov.latestTask')) : null,
    {
      label: t('proxcov.providerEvidence'),
      rows: compactDetailRows(
        (row.protectionPosture?.providerStates ?? []).map((provider) =>
          makeDetailRow(
            providerLabel(provider.provider),
            [
              t('proxcov.scope', { value: provider.scope?.trim() || t('proxsh.unknown') }),
              t('proxcov.sourcePrefix', { value: providerEvidenceSourceLabel(provider.source) }),
              t('proxcov.reportedOutcome', { value: evidenceQualityLabel(provider.jobState) }),
              t('proxcov.history', { value: evidenceQualityLabel(provider.historyCompleteness) }),
              t('proxcov.access', { value: evidenceQualityLabel(provider.permissions) }),
            ].join(' · '),
            {
              layout: 'stacked',
              valueContent: (
                <span class="block space-y-1 text-left font-normal leading-snug">
                  <span class="block whitespace-normal wrap-anywhere">
                    {t('proxcov.scope', { value: provider.scope?.trim() || t('proxsh.unknown') })}
                  </span>
                  <span class="block whitespace-normal wrap-anywhere">
                    {t('proxcov.sourcePrefix', { value: providerEvidenceSourceLabel(provider.source) })}
                  </span>
                  <span class="flex flex-wrap gap-x-3">
                    <span>{t('proxcov.reportedOutcome', { value: evidenceQualityLabel(provider.jobState) })}</span>
                    <span>{t('proxcov.history', { value: evidenceQualityLabel(provider.historyCompleteness) })}</span>
                    <span>{t('proxcov.access', { value: evidenceQualityLabel(provider.permissions) })}</span>
                  </span>
                </span>
              ),
            },
          ),
        ),
      ),
      footerContent: row.protectionPosture?.providerStates.length ? (
        <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
          {t('proxcov.providerEvidenceNote')}
        </p>
      ) : undefined,
    },
  ]);

// Several points can share a reader, location and rounded age. Tapping a point
// shows what tells it apart, in the same shape as its By date record.
function coverageRestorePointDetails(artifact: RecoverableArtifact) {
  const hasSize = () => Boolean(artifact.size && artifact.size > 0);
  return (
    <div class="min-w-0 whitespace-normal" data-coverage-evidence-detail>
      <DetailSectionTable
        wrapValues
        sections={[
          {
            label: t('proxrec.restorePoint'),
            rows: compactDetailRows([
              makeDetailRow(t('proxrec.connection'), artifact.locationConnection || t('proxsh.notReported'), {
                wrap: true,
                valueContent: (
                  <span class="wrap-anywhere" data-backup-source-connection>
                    {artifact.locationConnection || t('proxsh.notReported')}
                  </span>
                ),
              }),
              makeDetailRow(t('proxrec.location'), artifact.location, { wrap: true }),
              ...artifactDateRows(artifact),
              makeDetailRow(
                t('proxrec.size'),
                hasSize()
                  ? formatPlatformTableBytesValue(artifact.size)
                  : artifact.running
                    ? t('proxrec.inProgress')
                    : t('proxrec.unknownSize'),
                {
                  tone: hasSize() ? undefined : 'muted',
                },
              ),
              makeDetailRow(t('proxrec.identifier'), artifact.nativeId, { wrap: true }),
              makeDetailRow(t('proxrec.metadata'), artifact.detailTitle || artifact.detail, { wrap: true }),
            ]),
            footerContent: hasSize() ? undefined : (
              <p class="whitespace-normal text-[11px] leading-snug text-muted wrap-anywhere">
                {artifact.running ? sizeInProgressNote() : noUsableSizeNote()}
              </p>
            ),
          },
        ]}
      />
    </div>
  );
}

// "Workload coverage" table: one row per workload answering "does this have a
// backup?" across PBS snapshots / PVE backup files / guest snapshots, each
// expanding to its restore evidence. Presentational — the parent owns the
// filtered+sorted memo, shared filters, and the expansion set. table-fixed + a
// colgroup keeps the columns from ballooning; the inner evidence table stays
// content-sized. The name cell retains the guest's connection at every width;
// Type / Target ID fold beside the name when their columns are hidden. The
// guest's connection is independent of its restore-evidence reader below.
export function ProxmoxCoverageTable(props: {
  rows: WorkloadCoverageRow[];
  // Every row before search and filters, to tell namesakes apart. A filter
  // that leaves one of two namesakes must not change how that row is named.
  identityRows?: readonly WorkloadCoverageRow[];
  hasAnyRows: boolean;
  emptyIcon: JSX.Element;
  emptyTitle: string;
  emptyDescription: string;
  sortKey: Accessor<CoverageSortKey>;
  sortDirection: Accessor<'asc' | 'desc'>;
  onSort: (key: CoverageSortKey) => void;
  /** The one workload whose drawer is open, across the live and unmatched tables. */
  expandedKey: string | null;
  onToggleExpand: (key: string) => void;
  // The task column auto-hides when no workload has task history. Per-source
  // ages (PBS snapshot, PVE file, guest snapshot) live in the row expansion.
  showTaskColumn: boolean;
  /** A pending/failed inventory or posture read cannot establish the latest point or absence. */
  historyReadIncomplete?: boolean;
  /** An unread workload inventory cannot establish that a backup has no matching guest. */
  guestMatchingUnavailable?: boolean;
  /** Resolved restore-evidence filter; assessments and tasks remain workload-wide. */
  evidenceLocationLabel?: string;
  layoutWidth?: Accessor<number | null | undefined>;
  /** Name each row's PVE connection; defaults to whether the rows span several. */
  showWorkloadConnection?: boolean;
  /** Register focus retention with each row/detail's own cleanup owner. */
  retainInspectionFocus?: (content: HTMLElement) => void;
  /** Backend-authoritative stale PVE/PBS notice affecting this workload row. */
  staleNoticeForRow?: (row: WorkloadCoverageRow) => BackupStaleNotice | null;
}) {
  const [evidenceLimit, setEvidenceLimit] = createSignal(COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE);
  // There is one open workload. Keep its deliberate preview expansion across
  // polling, but start bounded again when a different row is opened or closed.
  const [openPoints, setOpenPoints] = createSignal<ReadonlySet<string>>(new Set());
  const [moreDetails, setMoreDetails] = createSignal(false);
  const togglePoint = (id: string) =>
    setOpenPoints((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  createEffect(
    on(
      () => props.expandedKey,
      () => {
        setEvidenceLimit(COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE);
        setOpenPoints(new Set<string>());
        setMoreDetails(false);
      },
    ),
  );
  let coverageElement: HTMLDivElement | undefined;
  // Keyed rendering retains the same row nodes, but moving those nodes in the
  // native DOM can still blur a disclosure or detail link to BODY. Capture only
  // this table's owned focus before the sorted list reconciles. Never replace
  // the sort order or refocus a removed row, another route, or a user choice.
  const renderedRows = createMemo<readonly WorkloadCoverageRow[]>((previous) => {
    const rows = props.rows;
    if (previous.some((row, index) => row.key !== rows[index]?.key)) {
      retainBackupTableFocus(coverageElement);
    }
    return rows;
  }, []);
  const observedWidth = useObservedElementWidth();
  const containerWidth = () => props.layoutWidth?.() ?? observedWidth.width();
  const layoutMode = createMemo(() => {
    const width = containerWidth();
    return typeof width === 'number' && width > 0 ? getCoverageLayoutForContainer(width) : 'full';
  });
  // Rows stay on one line at every width. The PVE connection is named inline
  // only when the rows span more than one, where it tells namesakes apart;
  // the drawer always shows it in full.
  const showWorkloadConnection = createMemo(
    () =>
      props.showWorkloadConnection ??
      hasMultipleConnections(props.rows.map((row) => getBackupWorkloadPVEConnection(row.workload))),
  );
  // On a phone the name column is narrow; the VM id and connection beside the
  // name cut it to a few letters. There they stay only for namesakes, the rows
  // they tell apart; the disclosure label and the drawer always carry both.
  const sharedNames = createMemo(() => {
    const counts = new Map<string, number>();
    for (const row of props.identityRows ?? props.rows) {
      const name = (row.workload.name || row.workload.label).trim().toLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name));
  });
  const showIdentityBesideName = (row: WorkloadCoverageRow): boolean =>
    layoutMode() !== 'compact' ||
    sharedNames().has((row.workload.name || row.workload.label).trim().toLowerCase());
  const visibleColumns = createMemo(() =>
    getCoverageColumns(layoutMode(), {
      task: props.showTaskColumn,
    }),
  );
  const visibleColumnIds = createMemo(() => visibleColumns().map((column) => column.id));
  const columnVisible = (column: CoverageColumnId) => visibleColumnIds().includes(column);
  const columnCount = () => visibleColumns().length;
  // Full uncertainty words must fit even beside a Job column at 320px. Numeric
  // ages were short enough for the usual gutters; compact ages use that space.
  const ageCellClass = (kind: 'text' | 'numeric-value') =>
    `${layoutMode() === 'compact' ? `px-0.5 py-1 ${kind === 'numeric-value' ? 'text-right' : ''}` : getPlatformTableCellClassForKind(kind)} text-base-content`;

  return (
    <Show
      when={props.rows.length > 0}
      fallback={
        <PlatformTableEmptyState
          icon={props.emptyIcon}
          title={
            !props.hasAnyRows ? props.emptyTitle : t('proxcov.emptyFiltered')
          }
          description={
            !props.hasAnyRows
              ? props.emptyDescription
              : t('proxcov.emptyFilteredDesc')
          }
        />
      }
    >
      <div
        ref={(element) => {
          coverageElement = element;
          observedWidth.setElement(element);
        }}
        data-proxmox-backups-table="coverage"
        data-proxmox-backups-layout={layoutMode()}
      >
        <PlatformTableShell
          tableClass="min-w-0 table-fixed text-xs"
          colgroup={
            <colgroup>
              <For each={visibleColumns()}>
                {(column) => (
                  <col
                    style={getCoverageColumnWidthStyle(
                      column.id,
                      layoutMode(),
                      visibleColumnIds(),
                      containerWidth() ?? undefined,
                    )}
                    data-proxmox-backups-column={column.id}
                  />
                )}
              </For>
            </colgroup>
          }
          header={
            <>
              <SortableHead
                label={t('proxrec.workload')}
                sortKey="workload"
                currentSort={props.sortKey}
                direction={props.sortDirection}
                onSort={props.onSort}
                align="left"
                headClass={`${getPlatformTableHeadClassForKind('name')} platform-table-mobile-w-30`}
              />
              <Show when={columnVisible('type')}>
                <TableHead class={getPlatformTableHeadClassForKind('text')}>{t('proxrec.type')}</TableHead>
              </Show>
              <Show when={columnVisible('targetId')}>
                <TableHead class={getPlatformTableHeadClassForKind('text')}>
                  {getProxmoxBackupColumnLabels().targetId}
                </TableHead>
              </Show>
              <Show when={columnVisible('node')}>
                <TableHead class={getPlatformTableHeadClassForKind('text')}>{t('proxrec.node')}</TableHead>
              </Show>
              <SortableHead
                label={layoutMode() === 'compact' ? t('proxrec.state') : t('proxbak.filterProtection')}
                sortKey="posture"
                currentSort={props.sortKey}
                direction={props.sortDirection}
                onSort={props.onSort}
                align="left"
                headClass={getPlatformTableHeadClassForKind('text')}
              />
              <SortableHead
                label={
                  layoutMode() === 'compact'
                    ? t('proxrec.ageShort')
                    : layoutMode() === 'basic'
                      ? t('proxcov.backupShort')
                      : t('proxcov.lastBackup')
                }
                sortKey="latest"
                currentSort={props.sortKey}
                direction={props.sortDirection}
                onSort={props.onSort}
                align="right"
                headClass={getPlatformTableHeadClassForKind('numeric-value')}
              />
              <Show when={columnVisible('task')}>
                <SortableHead
                  label={layoutMode() === 'compact' ? t('proxcov.taskHeaderShort') : t('proxcov.taskHeader')}
                  sortKey="task"
                  currentSort={props.sortKey}
                  direction={props.sortDirection}
                  onSort={props.onSort}
                  align="left"
                  headClass={getPlatformTableHeadClassForKind('text')}
                />
              </Show>
            </>
          }
          body={
            <>
              <PlatformWindowedRows
                items={renderedRows}
                keyExtractor={(row) => row.key}
                colSpan={columnCount()}
                estimatedRowHeight={44}
                reserveScrollExtent
              >
                {(row) => {
                  const isExpanded = () => props.expandedKey === row.key;
                  const staleNotice = () => props.staleNoticeForRow?.(row) ?? null;
                  const effectivePostureVariant = (): StatusIndicatorVariant => {
                    const base = coveragePostureVariant(row.posture);
                    return staleNotice() && base === 'success' ? 'warning' : base;
                  };
                  const explanation = () => postureExplanation(row, props.guestMatchingUnavailable);
                  const evidence = createMemo(() =>
                    selectCoverageRestoreEvidence(row.artifacts, evidenceLimit()),
                  );
                  const undatedCount = () =>
                    row.artifacts.filter((artifact) => artifact.createdMs === undefined).length;
                  const backupHistoryComplete = () =>
                    !props.historyReadIncomplete && hasCompleteBackupHistory(row);
                  // Keep the observed age when evidence is missing or narrowed,
                  // without calling it the latest backup across all locations.
                  const backupAgeIsListedOnly = () =>
                    Boolean(props.evidenceLocationLabel) || !backupHistoryComplete();
                  const detailRowId = () => `proxmox-coverage-evidence-${row.key}`;
                  const evidenceColumnCount = () =>
                    3 +
                    (isCoverageEvidenceColumnVisible(layoutMode(), 'location') ? 1 : 0) +
                    (isCoverageEvidenceColumnVisible(layoutMode(), 'size') ? 1 : 0);
                  return (
                    <>
                      <TableRow
                        ref={(row) => props.retainInspectionFocus?.(row)}
                        {...getPlatformResourceDetailRowInteractionProps({
                          expanded: isExpanded(),
                          onToggle: () => props.onToggleExpand(row.key),
                        })}
                        data-proxmox-backup-row="coverage"
                      >
                        <TableCell
                          class={`${getPlatformTableCellClassForKind('name')} text-base-content`}
                        >
                          <div class="flex min-w-0 items-center gap-2">
                            <PlatformResourceDetailToggleButton
                              expanded={isExpanded()}
                              resourceLabel={getBackupWorkloadDisclosureLabel(row.workload)}
                              controlsId={detailRowId()}
                              hideWhenRowTappableOnMobile={false}
                              onToggle={() => props.onToggleExpand(row.key)}
                            />
                            <div class="min-w-0 flex-1">
                              <div class="flex min-w-0 items-baseline gap-1.5">
                                <span class="truncate font-semibold" title={row.workload.label}>
                                  {row.workload.name || row.workload.label}
                                </span>
                                <Show
                                  when={
                                    showIdentityBesideName(row) &&
                                    !columnVisible('targetId') &&
                                    row.workload.name &&
                                    row.workload.name.trim() !==
                                      `${row.workload.typeLabel} ${row.workload.vmid}` &&
                                    (row.workload.type === 'vm' || row.workload.type === 'ct')
                                  }
                                >
                                  <span class="shrink-0 text-[10px] text-muted">
                                    {row.workload.typeLabel} {row.workload.vmid}
                                  </span>
                                </Show>
                                <Show
                                  when={
                                    showIdentityBesideName(row) &&
                                    showWorkloadConnection() &&
                                    getBackupWorkloadPVEConnection(row.workload)
                                  }
                                >
                                  {(connection) => (
                                    <span
                                      class="min-w-0 truncate text-[10px] text-muted"
                                      title={`PVE connection: ${connection()}`}
                                      data-backup-workload-connection
                                    >
                                      <span class="sr-only">PVE: </span>
                                      {connection()}
                                    </span>
                                  )}
                                </Show>
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <Show when={columnVisible('type')}>
                          <TableCell
                            class={`${getPlatformTableCellClassForKind('text')} text-base-content`}
                          >
                            <ProxmoxBackupWorkloadTypeBadge
                              type={row.workload.type}
                              label={row.workload.typeLabel}
                            />
                          </TableCell>
                        </Show>
                        <Show when={columnVisible('targetId')}>
                          <TableCell
                            class={`${getPlatformTableCellClassForKind('text')} text-muted font-mono text-[11px] tabular-nums`}
                          >
                            {row.workload.vmid || '—'}
                          </TableCell>
                        </Show>
                        <Show when={columnVisible('node')}>
                          <TableCell
                            class={`${getPlatformTableCellClassForKind('text')} text-base-content`}
                          >
                            <Show
                              when={row.workload.node}
                              fallback={<span class="text-muted">—</span>}
                            >
                              {(node) => (
                                <span class="block truncate" title={node()}>
                                  {node()}
                                </span>
                              )}
                            </Show>
                          </TableCell>
                        </Show>
                        <TableCell
                          class={`${getPlatformTableCellClassForKind('text')} ${
                            layoutMode() === 'compact' ? '!pl-1.5 !pr-0.5' : ''
                          }`}
                        >
                          <div
                            class={`flex items-center ${
                              layoutMode() === 'compact' ? 'gap-1.5' : 'gap-2'
                            }`}
                          >
                            <StatusDot
                              size="sm"
                              variant={effectivePostureVariant()}
                              title={staleNotice()?.detail ?? explanation()}
                              ariaHidden
                            />
                            <div class="min-w-0">
                              <span
                                title={explanation()}
                                class={`block truncate text-[11px] font-medium ${statusWordToneClass(
                                  effectivePostureVariant(),
                                )}`}
                              >
                                <Show
                                  when={layoutMode() === 'compact'}
                                  fallback={getWorkloadRecoveryPostureLabel(row.posture)}
                                >
                                  <span class="sr-only">
                                    {getWorkloadRecoveryPostureLabel(row.posture)}: {explanation()}
                                  </span>
                                  <span aria-hidden="true">
                                    {compactBackupReasonLabel(row) ??
                                      compactPostureLabel(row.posture)}
                                  </span>
                                </Show>
                              </span>
                              <BackupStaleRowCue
                                notice={staleNotice()}
                                compact={layoutMode() === 'compact'}
                                attr="coverage"
                              />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell class={ageCellClass('numeric-value')}>
                          <Show
                            when={row.latestBackup}
                            fallback={
                              <CoverageAgeFallback
                                unknown={row.ageUnknown?.backup}
                                historyUnknown={
                                  !backupHistoryComplete() ||
                                  Boolean(row.protectionPosture?.lastSuccessfulPointAt)
                                }
                                compact={layoutMode() === 'compact'}
                                emptyTitle={
                                  row.snapshotCount > 0
                                    ? COVERAGE_SNAPSHOT_ONLY_TITLE()
                                    : COVERAGE_NO_BACKUP_TITLE()
                                }
                              />
                            }
                          >
                            {(artifact) => (
                              <>
                                <ProxmoxBackupAgeText
                                  artifact={artifact()}
                                  compact={layoutMode() === 'compact'}
                                />
                                <Show when={backupAgeIsListedOnly()}>
                                  <span class="block text-[10px] leading-tight text-muted">
                                    <span aria-hidden="true">{t('proxcov.listedOnly')}</span>
                                    <span class="sr-only">{t('proxcov.listedOnlySr')}</span>
                                  </span>
                                </Show>
                              </>
                            )}
                          </Show>
                        </TableCell>
                        <Show when={columnVisible('task')}>
                          <TableCell
                            class={`${
                              layoutMode() === 'compact'
                                ? 'px-0 py-1'
                                : getPlatformTableCellClassForKind('text')
                            } text-base-content`}
                          >
                            <Show
                              when={layoutMode() !== 'compact'}
                              fallback={
                                <Show
                                  when={row.latestTask || row.taskCandidates?.length}
                                  fallback={<span class="block text-center text-muted">—</span>}
                                >
                                  <CompactCoverageJob task={row.latestTask} />
                                </Show>
                              }
                            >
                              <Show
                                when={row.latestTask}
                                fallback={
                                  <Show
                                    when={!row.taskCandidates?.length}
                                    fallback={
                                      <div
                                        class="flex items-center justify-center gap-2 sm:justify-start"
                                        title={taskOrderNotice()}
                                      >
                                        <StatusDot size="sm" variant="warning" ariaHidden />
                                        <span class="text-amber-600 dark:text-amber-300">
                                          <span class="sr-only">{t('proxcov.latestTaskSr')}</span>{t('proxsh.unknown')}
                                        </span>
                                      </div>
                                    }
                                  >
                                    <span class="text-muted" title={t('proxcov.noRecentTask')}>
                                      {COVERAGE_EMPTY_LABEL()}
                                    </span>
                                  </Show>
                                }
                              >
                                {(task) => (
                                  <div class="flex items-center gap-2">
                                    <StatusDot
                                      size="sm"
                                      variant={taskWordVariant(task().label)}
                                      title={task().label}
                                      ariaHidden
                                    />
                                    <span
                                      class={`truncate ${statusWordToneClass(
                                        taskWordVariant(task().label),
                                      )}`}
                                    >
                                      {task().label}
                                    </span>
                                  </div>
                                )}
                              </Show>
                            </Show>
                          </TableCell>
                        </Show>
                      </TableRow>
                      <Show when={isExpanded()}>
                        <InlineDetailTableRow
                          ref={(row) => props.retainInspectionFocus?.(row)}
                          cellId={detailRowId()}
                          class=""
                          colspan={columnCount()}
                          data-inline-detail-for={row.key}
                        >
                          <InlineDetailPanel
                            testId="proxmox-coverage-detail"
                            detailFor={row.key}
                            title={row.workload.name || row.workload.label}
                            status={{
                              variant: effectivePostureVariant(),
                              label: staleNotice()
                                ? `${getWorkloadRecoveryPostureLabel(row.posture)} · ${staleNotice()!.badge}`
                                : getWorkloadRecoveryPostureLabel(row.posture),
                            }}
                            summary={explanation()}
                            actions={
                              <RecordOwnerLink
                                subject={proxmoxBackupWorkloadSubject(row.workload)}
                              />
                            }
                            sections={[]}
                            onClose={() => props.onToggleExpand(row.key)}
                          >
                            <BackupStaleDrawerNotice
                              notice={staleNotice()}
                              lead={t('proxcov.readingsStale')}
                              attr="coverage"
                            />
                            <Show when={row.latestTask?.label === 'Failed'}>
                              <InlineNotice
                                tone="warning"
                                role="status"
                                class="text-xs whitespace-normal wrap-anywhere"
                                data-coverage-failed-task
                              >
                                {t('proxcov.lastJobFailed', {
                                  error: row.latestTask?.error?.trim() || t('proxcov.noErrorReported'),
                                })}
                              </InlineNotice>
                            </Show>
                            <Show when={row.latestBackup}>
                              {(backup) => (
                                <p
                                  class="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-muted"
                                  data-coverage-newest-backup
                                >
                                  <span>
                                    {backupAgeIsListedOnly()
                                      ? t('proxcov.newestListedBackup')
                                      : t('proxcov.newestBackup')}
                                  </span>
                                  <ProxmoxBackupAgeText artifact={backup()} />
                                  <span class="min-w-0 text-base-content wrap-anywhere">
                                    {backup().location}
                                  </span>
                                </p>
                              )}
                            </Show>
                            <Show when={props.evidenceLocationLabel}>
                              {(label) => (
                                <InlineNotice
                                  tone="info"
                                  role="note"
                                  aria-label={t('proxcov.restorePointScope')}
                                  class="text-xs whitespace-normal wrap-anywhere"
                                >
                                  {t('proxcov.restorePointsScopeNote', { label: label() })}
                                </InlineNotice>
                              )}
                            </Show>
                            <div class="overflow-hidden rounded-sm border border-border bg-surface">
                              <Show
                                when={evidence().length > 0}
                                fallback={
                                  <InlineNotice
                                    tone={
                                      row.posture === 'unprotected' || row.posture === 'attention'
                                        ? 'warning'
                                        : 'info'
                                    }
                                    role="status"
                                    class="text-xs"
                                  >
                                    {!backupHistoryComplete()
                                      ? t('proxcov.historyNotConfirmed')
                                      : t('proxcov.noRestorePointDetails')}
                                  </InlineNotice>
                                }
                              >
                                <div class="flex items-center justify-between gap-2 bg-surface-alt px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
                                  <span>{t('proxcov.restorePoints')}</span>
                                  <Show when={row.artifacts.length > evidence().length}>
                                    <span class="normal-case tracking-normal">
                                      {t('proxcov.showingOf', { shown: evidence().length, total: row.artifacts.length })}
                                    </span>
                                  </Show>
                                </div>
                                <Show when={undatedCount() > 0}>
                                  <p class="px-2 py-2 text-[11px] leading-snug text-amber-700 dark:text-amber-300 whitespace-normal wrap-anywhere">
                                    {undatedCount() === 1
                                      ? t('proxcov.undatedEntriesSg', { count: undatedCount() })
                                      : t('proxcov.undatedEntriesPl', { count: undatedCount() })}
                                    <Show when={row.artifacts.length > evidence().length}>
                                      {' '}
                                      {t('proxcov.previewSample')}
                                    </Show>
                                  </p>
                                </Show>
                                <PlatformDetailTable class="table-fixed text-[11px]">
                                  <PlatformDetailTableHeader>
                                    <TableHead class={getPlatformTableHeadClassForKind('name')}>
                                      {t('proxrec.source')}
                                    </TableHead>
                                    <Show
                                      when={isCoverageEvidenceColumnVisible(
                                        layoutMode(),
                                        'location',
                                      )}
                                    >
                                      <TableHead class={getPlatformTableHeadClassForKind('text')}>
                                        {t('proxrec.location')}
                                      </TableHead>
                                    </Show>
                                    <TableHead
                                      class={getPlatformTableHeadClassForKind('numeric-value')}
                                    >
                                      {getProxmoxBackupColumnLabels().created}
                                    </TableHead>
                                    <Show
                                      when={isCoverageEvidenceColumnVisible(layoutMode(), 'size')}
                                    >
                                      <TableHead
                                        class={getPlatformTableHeadClassForKind('numeric-value')}
                                      >
                                        {t('proxrec.size')}
                                      </TableHead>
                                    </Show>
                                    <TableHead class={getPlatformTableHeadClassForKind('badge')}>
                                      {t('proxrec.state')}
                                    </TableHead>
                                  </PlatformDetailTableHeader>
                                  <PlatformDetailTableBody class="divide-border-subtle">
                                    <For each={evidence()}>
                                      {(artifact) => {
                                        const open = () => openPoints().has(artifact.id);
                                        return (
                                          <>
                                            <TableRow
                                              {...getPlatformResourceDetailRowInteractionProps({
                                                expanded: open(),
                                                onToggle: () => togglePoint(artifact.id),
                                              })}
                                              data-coverage-evidence-point={artifact.id}
                                            >
                                              <TableCell
                                                class={getPlatformTableCellClassForKind('name')}
                                              >
                                                <div class="flex min-w-0 items-center gap-1.5">
                                                  <PlatformResourceDetailToggleButton
                                                    expanded={open()}
                                                    resourceLabel={`${artifact.sourceLabel} ${artifact.nativeId}`}
                                                    hideWhenRowTappableOnMobile={false}
                                                    onToggle={() => togglePoint(artifact.id)}
                                                  />
                                                  <div class="shrink-0">
                                                    <ArtifactSourceIdentity artifact={artifact} />
                                                  </div>
                                                </div>
                                              </TableCell>
                                              <Show
                                                when={isCoverageEvidenceColumnVisible(
                                                  layoutMode(),
                                                  'location',
                                                )}
                                              >
                                                <TableCell
                                                  class={`${getPlatformTableCellClassForKind('text')} text-base-content`}
                                                >
                                                  <span
                                                    class="block truncate"
                                                    title={artifact.location}
                                                    data-coverage-evidence-location
                                                  >
                                                    {artifact.location}
                                                  </span>
                                                </TableCell>
                                              </Show>
                                              <TableCell
                                                class={`${getPlatformTableCellClassForKind('numeric-value')} text-base-content`}
                                              >
                                                <ProxmoxBackupAgeText artifact={artifact} />
                                              </TableCell>
                                              <Show
                                                when={isCoverageEvidenceColumnVisible(
                                                  layoutMode(),
                                                  'size',
                                                )}
                                              >
                                                <TableCell
                                                  class={`${getPlatformTableCellClassForKind('numeric-value')} tabular-nums text-base-content`}
                                                >
                                                  {artifact.size && artifact.size > 0
                                                    ? formatPlatformTableBytesValue(artifact.size)
                                                    : artifact.running
                                                      ? t('proxrec.inProgress')
                                                      : t('proxrec.unknownSize')}
                                                </TableCell>
                                              </Show>
                                              <TableCell
                                                class={getPlatformTableCellClassForKind('badge')}
                                              >
                                                <ArtifactStateBadge
                                                  artifact={artifact}
                                                  label={artifactStateLabel(artifact)}
                                                />
                                              </TableCell>
                                            </TableRow>
                                            <Show when={open()}>
                                              <TableRow>
                                                <TableCell
                                                  class="whitespace-normal"
                                                  colspan={evidenceColumnCount()}
                                                >
                                                  {coverageRestorePointDetails(artifact)}
                                                </TableCell>
                                              </TableRow>
                                            </Show>
                                          </>
                                        );
                                      }}
                                    </For>
                                  </PlatformDetailTableBody>
                                </PlatformDetailTable>
                              </Show>
                              <Show
                                when={
                                  row.artifacts.length > COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE ||
                                  evidenceLimit() > COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE
                                }
                              >
                                <div class="border-t border-border px-2 py-2">
                                  <button
                                    type="button"
                                    class={`min-h-10 rounded-sm px-2 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                                      evidence().length < row.artifacts.length
                                        ? 'text-blue-600 hover:bg-surface-hover dark:text-blue-400'
                                        : 'cursor-default text-muted'
                                    }`}
                                    aria-disabled={evidence().length >= row.artifacts.length}
                                    onClick={() => {
                                      if (evidence().length < row.artifacts.length)
                                        setEvidenceLimit(
                                          evidence().length + COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE,
                                        );
                                    }}
                                  >
                                    <Show
                                      when={evidence().length < row.artifacts.length}
                                      fallback={
                                        <>
                                          {evidence().length === 1
                                            ? t('proxcov.allPointsShownSg', { count: evidence().length })
                                            : t('proxcov.allPointsShownPl', { count: evidence().length })}
                                        </>
                                      }
                                    >
                                      {t('proxcov.showMorePoints', {
                                        count: Math.min(
                                          COVERAGE_RESTORE_EVIDENCE_PAGE_SIZE,
                                          row.artifacts.length - evidence().length,
                                        ),
                                      })}
                                    </Show>
                                  </button>
                                </div>
                              </Show>
                            </div>
                            <ResourceDetailDrawerSupportDisclosure
                              title={t('proxcov.moreDetails')}
                              expanded={moreDetails()}
                              onToggle={() => setMoreDetails((value) => !value)}
                              showLabel={t('proxcov.show')}
                              hideLabel={t('proxcov.hide')}
                              contentClass="mt-2 space-y-3"
                              dataTestId="coverage-more-details"
                              accessibleSubject={t('proxcov.moreDetailsSubject')}
                              contentId={`${detailRowId()}-more`}
                            >
                              <DetailSectionTable
                                sections={buildCoverageDetailSections(row)}
                                wrapValues
                              />
                              <CoverageTaskCandidates tasks={row.taskCandidates ?? []} />
                            </ResourceDetailDrawerSupportDisclosure>
                          </InlineDetailPanel>
                        </InlineDetailTableRow>
                      </Show>
                    </>
                  );
                }}
              </PlatformWindowedRows>
            </>
          }
        />
      </div>
    </Show>
  );
}
