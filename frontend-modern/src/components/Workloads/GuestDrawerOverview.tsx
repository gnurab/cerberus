import { t } from '@/i18n';
import { useRelativeTimeNow } from '@/utils/relativeTimeClock';
import { For, Show, Suspense, createMemo, lazy } from 'solid-js';

import {
  compactDetailRows,
  compactDetailSections,
  makeDetailRow,
} from '@/components/shared/DetailSectionTable';
import {
  TechnicalDetailsDisclosure,
  TechnicalDetailsSection,
} from '@/components/shared/TechnicalDetailsDisclosure';
import { DrawerAttentionSection } from '@/components/shared/DrawerAttentionSection';
import { DrawerExceptionList } from './DrawerExceptionList';
import type { Alert } from '@/types/api';
import { AvailabilityProbeStatusCards } from '@/components/Infrastructure/AvailabilityProbeStatusCard';
import { HOST_AGENT_STOPPED_REPORTING_REASON } from '@/components/Infrastructure/resourceDetailMappers';
import { formatBytes } from '@/utils/format';
import { getShippedDocUrl } from '@/utils/docsLinks';
import type { MetricDisplayThresholds } from '@/utils/metricThresholds';
import {
  getWorkloadGuestDiskRead,
  getWorkloadsGuestProtectionPresentation,
} from '@/utils/workloadGuestPresentation';

import { buildWorkloadsDiskPresentation } from './diskListModel';
import type { HistoryTimeRange } from '@/api/charts';
import {
  GUEST_DRAWER_HISTORY_DEFAULT_RANGE,
  GUEST_DRAWER_HISTORY_GROUPS,
  getGuestDrawerAlertAttention,
  getGuestDrawerMemoryRows,
  getGuestDrawerMemoryReading,
  getGuestDrawerGuestReadPresentation,
  isGuestDrawerVM,
  type GuestDrawerBackupPresentation,
  type GuestDrawerHistoryDeferredMetric,
  type GuestDrawerHistoryTarget,
} from './guestDrawerModel';
import {
  collectDrawerExceptionRows,
  getDrawerChartAlerts,
  isDrawerAvailabilityHealthy,
  withoutDrawerExceptionRows,
} from './drawerOverviewModel';
import type { NestedWorkloadContext } from './nestedWorkloadContext';
import { getWorkloadAlertResourceIdCandidates } from './workloadTopology';
import { RaidCard } from '@/components/shared/cards/RaidCard';

import type { GuestDrawerProps } from './guestDrawerModel';

// Linked physical disks render only inside an open agent guest's drawer. Load
// them on demand so the disk presentation module stays out of the
// WorkloadsSurface table chunk.
const GuestPhysicalDisks = lazy(() =>
  import('./GuestPhysicalDisks').then(({ GuestPhysicalDisks }) => ({
    default: GuestPhysicalDisks,
  })),
);

// The charts read metrics history only once a drawer is open; keep their code
// out of the WorkloadsSurface table chunk the same way.
const GuestDrawerHistory = lazy(() =>
  import('./GuestDrawerHistory').then(({ GuestDrawerHistory }) => ({
    default: GuestDrawerHistory,
  })),
);

const GUEST_DRAWER_CHARTED_METRICS = GUEST_DRAWER_HISTORY_GROUPS.flatMap((group) =>
  group.series.map((series) => series.metric),
);

interface GuestDrawerOverviewProps {
  guest: GuestDrawerProps['guest'];
  guestOsSummary: string;
  agentHeading: string;
  agentLabel: string;
  agentTitle: string;
  hasAgentInfo: boolean;
  hasFilesystemDetails: boolean;
  hasNetworkInterfaces: boolean;
  hasOsInfo: boolean;
  hasWorkloadActionAgent: boolean;
  showInGuestAgentInstallCue: boolean;
  ipAddresses: string[];
  networkInterfaces: NonNullable<GuestDrawerProps['guest']['networkInterfaces']>;
  nestedWorkloadContext?: NestedWorkloadContext;
  normalizedTags: string[];
  backupPresentation: GuestDrawerBackupPresentation | null;
  diskThresholds?: MetricDisplayThresholds | null;
  workloadActionAgentTitle: string;
  parentMemoryTotal?: GuestDrawerProps['parentMemoryTotal'];
  memoryDisplayBasis?: GuestDrawerProps['memoryDisplayBasis'];
  alerts?: Alert[];
  historyTarget?: GuestDrawerHistoryTarget | null;
  historyRange?: HistoryTimeRange;
  onHistoryRangeChange?: (range: HistoryTimeRange) => void;
  /** True while Overview is the visible tab; hidden charts do not poll. */
  historyEnabled?: boolean;
  currentMetrics?: Record<string, number | undefined>;
  deferredMetrics?: Record<string, GuestDrawerHistoryDeferredMetric | undefined>;
}

export function GuestDrawerOverview(props: GuestDrawerOverviewProps) {
  const now = useRelativeTimeNow();
  const protectionPresentation = () =>
    getWorkloadsGuestProtectionPresentation({
      ageLabel: props.backupPresentation?.ageLabel,
      ageClass: props.backupPresentation?.ageClass,
    });
  const guestReadPresentation = () => getGuestDrawerGuestReadPresentation(props.guest);
  const guestReadRow = () => {
    const read = guestReadPresentation();
    if (!read) return null;
    return makeDetailRow(t('wl.gdo.guestAgentReads'), read.label, {
      title: read.detail,
      tone: read.tone,
      wrap: true,
      // A title alone is not available to touch users. Deferred reads already
      // have a visible safety notice above the drawer; do not repeat it here.
      layout: read.precaution ? undefined : 'stacked',
      valueContent: (
        <>
          <span class="block whitespace-normal wrap-break-word text-left leading-snug">
            {read.label}
          </span>
          <Show when={!read.precaution}>
            <span class="mt-1 block whitespace-normal text-left font-normal leading-snug text-muted wrap-break-word">
              {read.detail}
            </span>
          </Show>
        </>
      ),
    });
  };
  const memoryReading = () => getGuestDrawerMemoryReading(props.guest);
  // A linked Pulse agent past its reporting lease leaves its last report on
  // the guest, so its RAID, network and filesystem rows read as last known.
  const agentLastKnownReason = () =>
    props.guest.agentStale ? HOST_AGENT_STOPPED_REPORTING_REASON : undefined;
  const networkLastKnownReason = () =>
    props.guest.networkInterfacesFromAgent === false ? undefined : agentLastKnownReason();
  const coverageLabel = () => {
    if (props.hasWorkloadActionAgent) return t('wl.gdo.nodeAgentAssigned');
    if (props.hasAgentInfo) return t('wl.gdo.agentObserved', { agent: props.agentHeading });
    if (props.showInGuestAgentInstallCue) return t('wl.gdo.agentRecommended');
    return null;
  };
  const overviewSections = () =>
    compactDetailSections([
      {
        label: t('wl.gdo.summary'),
        rows: compactDetailRows([
          // OS and primary IP lead the facts strip; they are not repeated here.
          makeDetailRow(t('wl.gdo.coverage'), coverageLabel(), {
            title: props.hasWorkloadActionAgent
              ? props.workloadActionAgentTitle
              : props.hasAgentInfo
                ? props.agentTitle
                : undefined,
            wrap: true,
          }),
          guestReadRow(),
          makeDetailRow(t('wl.gdo.memoryReading'), memoryReading()?.summary, {
            wrap: true,
          }),
          // Visible text, not a tooltip: the caveat and what to do about it
          // must reach touch and keyboard users too.
          makeDetailRow(t('wl.gdo.aboutReading'), memoryReading()?.cacheNote, {
            layout: 'stacked',
            wrap: true,
          }),
          // Starting or ending an operation is not evidence of a completed
          // backup. Keep its activity separate from the last completed age.
          makeDetailRow(t('wl.backup.lastCompleted'), protectionPresentation().label, {
            tone: protectionPresentation().tone,
            layout: 'stacked',
            wrap: true,
            valueContent: (
              <>
                <span class="block whitespace-normal wrap-break-word text-left leading-snug">
                  {protectionPresentation().label}
                </span>
                <Show when={props.backupPresentation?.completedAt}>
                  <time
                    class="mt-1 block whitespace-normal wrap-break-word text-left font-normal leading-snug text-muted"
                    dateTime={props.backupPresentation?.completedAt}
                  >
                    {props.backupPresentation?.dateLabel}
                  </time>
                </Show>
              </>
            ),
          }),
          makeDetailRow(
            t('wl.gdo.backupActivity'),
            props.guest.backupInProgress ? t('wl.gdo.backupRunning') : null,
            { tone: 'warning', wrap: true },
          ),
        ]),
      },
    ]);

  const technicalSections = () => {
    const nested = props.nestedWorkloadContext;
    const nestedItems = nested?.items.slice(0, 4) ?? [];
    const nestedHiddenCount = nested ? Math.max(0, nested.count - nestedItems.length) : 0;
    const showVmware =
      (props.guest.platformScopes?.includes('vmware-vsphere') ?? false) &&
      Boolean(
        props.guest.vmware?.connectionName ||
        props.guest.vmware?.vcenterHost ||
        props.guest.vmware?.datacenterName ||
        props.guest.vmware?.clusterName,
      );
    // Rows the linked Pulse agent supplied follow that agent's freshness, the
    // same rule the workload table's disk cell and History read.
    const diskRead = getWorkloadGuestDiskRead(props.guest, isGuestDrawerVM(props.guest));
    const diskReadState =
      !props.guest.disksFromAgent && props.guest.telemetryAvailability?.disk === false
        ? 'unavailable'
        : diskRead.state;
    const diskRows = (props.guest.disks ?? []).map((disk, index) =>
      buildWorkloadsDiskPresentation(disk, index, props.diskThresholds, diskReadState),
    );
    const diskStatusMessage =
      diskRead.message ??
      (diskReadState === 'unavailable' ? t('wl.gdo.filesystemUnavailable') : null);

    return compactDetailSections([
      {
        label: 'System',
        rows: compactDetailRows([
          props.guest.cpus ? makeDetailRow('CPUs', `${props.guest.cpus}`) : null,
          props.hasAgentInfo
            ? agentLastKnownReason()
              ? makeDetailRow(
                  props.agentHeading,
                  t('wl.gdo.agentStoppedReporting', { agent: props.agentLabel }),
                  {
                    title: t('wl.gdo.agentStoppedReportingTitle', { agent: props.agentTitle }),
                    tone: 'warning',
                    wrap: true,
                  },
                )
              : makeDetailRow(props.agentHeading, props.agentLabel, { title: props.agentTitle })
            : null,
        ]),
      },
      nested
        ? {
            label: nested.title,
            rows: compactDetailRows([
              makeDetailRow('Containers', `${nested.count}`),
              ...nestedItems.map((item) => makeDetailRow(item.name, item.status)),
              nestedHiddenCount > 0
                ? makeDetailRow(
                    t('wl.gdo.remaining'),
                    t('wl.gdo.remainingMore', { count: nestedHiddenCount }),
                    { tone: 'muted' },
                  )
                : null,
            ]),
          }
        : null,
      showVmware
        ? {
            label: 'vSphere',
            rows: compactDetailRows([
              makeDetailRow(
                'vCenter',
                props.guest.vmware?.connectionName || props.guest.vmware?.vcenterHost,
                { title: props.guest.vmware?.vcenterHost },
              ),
              makeDetailRow('Datacenter', props.guest.vmware?.datacenterName),
              makeDetailRow('Cluster', props.guest.vmware?.clusterName),
            ]),
          }
        : null,
      props.ipAddresses.length > 1
        ? {
            label: t('wl.gdo.networkIdentity'),
            rows: compactDetailRows([
              makeDetailRow(t('wl.gdo.otherIps'), props.ipAddresses.slice(1).join(', '), { wrap: true }),
            ]),
          }
        : null,
      {
        label: t('wl.reading.memory'),
        rows: compactDetailRows(
          getGuestDrawerMemoryRows(props.guest)
            .filter((row) => row.label !== t('wl.mem.usage'))
            .map((row) => makeDetailRow(row.label, row.value)),
        ),
      },
      (props.hasFilesystemDetails && diskRows.length > 0) || diskStatusMessage
        ? {
            label: t('wl.gdo.filesystems'),
            footerContent:
              diskStatusMessage && isGuestDrawerVM(props.guest) ? (
                <a
                  class="inline-flex min-h-11 items-center rounded-sm text-xs font-semibold text-base-content underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-base-content sm:min-h-0"
                  href={`${getShippedDocUrl('VM_DISK_MONITORING.md')}#a-missing-reading-is-not-an-installation-diagnosis`}
                >
                  {t('wl.gdo.filesystemGuidance')}
                </a>
              ) : undefined,
            rows: compactDetailRows([
              makeDetailRow(t('wl.filter.status'), diskStatusMessage, { layout: 'stacked', wrap: true }),
              ...diskRows.map((disk) =>
                makeDetailRow(
                  disk.label,
                  [disk.usagePercentLabel, disk.usageText, disk.typeLabel]
                    .filter(Boolean)
                    .join(' · '),
                  {
                    title: disk.labelTitle,
                    layout: 'stacked',
                    wrap: true,
                    progress:
                      disk.progressValue === null
                        ? undefined
                        : {
                            value: disk.progressValue,
                            fillClass: disk.progressClass,
                            ariaLabel: t('wl.gdo.filesystemUtilization', { label: disk.label }),
                          },
                  },
                ),
              ),
            ]),
          }
        : null,
      props.hasNetworkInterfaces
        ? {
            label: t('wl.gdo.network'),
            rows: compactDetailRows([
              // Agent freshness applies only to the selected agent list,
              // not interfaces supplied independently by Proxmox.
              makeDetailRow(
                t('wl.filter.status'),
                networkLastKnownReason()
                  ? t('wl.gdo.networkLastKnown')
                  : null,
                { layout: 'stacked', wrap: true },
              ),
              ...props.networkInterfaces.slice(0, 4).map((iface, index) => {
                const addresses = iface.addresses ?? [];
                const hasTraffic = (iface.rxBytes ?? 0) > 0 || (iface.txBytes ?? 0) > 0;
                const detail = [
                  addresses.join(', '),
                  iface.mac ? `MAC ${iface.mac}` : '',
                  hasTraffic
                    ? `RX ${formatBytes(iface.rxBytes ?? 0)} / TX ${formatBytes(
                        iface.txBytes ?? 0,
                      )}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return makeDetailRow(
                  iface.name || t('wl.gdo.interfaceN', { n: index + 1 }),
                  detail || t('wl.gdo.noDetails'),
                  {
                    tone: networkLastKnownReason() ? 'muted' : undefined,
                    wrap: true,
                  },
                );
              }),
            ]),
          }
        : null,
    ]);
  };

  const sectionsByLabel = () => {
    const technical = technicalSections();
    const filesystems = technical.filter((section) => section.label === t('wl.gdo.filesystems'));
    const rest = technical.filter((section) => section.label !== t('wl.gdo.filesystems'));
    return {
      filesystems,
      details: withoutDrawerExceptionRows([...overviewSections(), ...rest]),
    };
  };
  const exceptionRows = createMemo(() =>
    collectDrawerExceptionRows([...overviewSections(), ...technicalSections()]),
  );

  const availabilityChecks = () => [
    ...(props.guest.availability ? [props.guest.availability] : []),
    ...(props.guest.availabilityChecks ?? []),
  ];
  const hasAvailability = () => availabilityChecks().length > 0;
  const availabilityHealthy = () =>
    hasAvailability() &&
    availabilityChecks().every((check) => isDrawerAvailabilityHealthy(check, now()));

  // The amounts the charts' percentages are of. A withdrawn memory reading
  // shows no bytes either, the same decision as its percentage.
  const memoryFact = () => {
    const memory = props.guest.memory;
    const hasReading =
      typeof props.currentMetrics?.memory === 'number' ||
      typeof props.deferredMetrics?.memory?.lastKnownValue === 'number';
    if (!memory || !hasReading || memory.usageUnavailable || !((memory.total ?? 0) > 0)) {
      return '';
    }
    // A retained or undated reading is qualified in the chart; here it states
    // the size only, so no used amount reads as current.
    if (props.deferredMetrics?.memory) return `${formatBytes(memory.total ?? 0)} RAM`;
    // The short qualifier sits on the amount it qualifies; the full note (why,
    // and what to do) is the Details row "About this reading".
    const size = t('wl.gdo.ramUsedOf', {
      used: formatBytes(memory.used ?? 0),
      total: formatBytes(memory.total ?? 0),
    });
    return memoryReading()?.mayIncludeCache ? t('wl.gdo.mayIncludeCache', { size }) : size;
  };
  const diskFact = () => {
    const disk = props.guest.disk;
    const hasReading =
      typeof props.currentMetrics?.disk === 'number' ||
      typeof props.deferredMetrics?.disk?.lastKnownValue === 'number';
    if (
      !disk ||
      !hasReading ||
      typeof disk.total !== 'number' ||
      !Number.isFinite(disk.total) ||
      disk.total <= 0
    ) {
      return '';
    }
    // A retained or stale reading is qualified in the chart; here it states
    // the size only, so no used amount reads as current.
    if (props.deferredMetrics?.disk) return t('wl.gdo.diskTotal', { total: formatBytes(disk.total) });
    if (typeof disk.used !== 'number' || !Number.isFinite(disk.used) || disk.used < 0) {
      return '';
    }
    return t('wl.gdo.diskUsedOf', {
      used: formatBytes(disk.used),
      total: formatBytes(disk.total),
    });
  };
  const chartAlerts = createMemo(() =>
    getDrawerChartAlerts(props.alerts, GUEST_DRAWER_CHARTED_METRICS),
  );

  const facts = () =>
    [
      props.hasOsInfo ? props.guestOsSummary : '',
      props.guest.cpus ? `${props.guest.cpus} vCPU` : '',
      memoryFact(),
      diskFact(),
      props.ipAddresses[0] ?? '',
      // A late or missing backup is listed under Worth checking instead.
      protectionPresentation().tone === 'success'
        ? t('wl.gdo.lastCompletedBackupFact', { label: protectionPresentation().label })
        : '',
      availabilityHealthy() ? t('wl.gdo.availabilityPassing') : '',
    ].filter((fact) => fact.trim().length > 0);

  // A tag that repeats a fact already on the strip (often the IP) adds nothing.
  const tagChips = () => props.normalizedTags.filter((tag) => !facts().includes(tag));

  return (
    <div class="space-y-3" data-testid="guest-drawer-overview">
      <DrawerAttentionSection
        items={(props.alerts ?? []).map((alert) => ({
          id: alert.id,
          ...getGuestDrawerAlertAttention(
            alert,
            {
              guest: props.guest,
              memoryDisplayBasis: props.memoryDisplayBasis,
              parentMemoryTotal: props.parentMemoryTotal,
            },
            now,
          ),
          severity: alert.level,
          acknowledged: alert.acknowledged,
        }))}
      />

      <DrawerExceptionList testId="guest-drawer-exceptions" rows={exceptionRows()} />

      <Show when={props.historyTarget}>
        <Suspense fallback={<div class="h-48" aria-hidden="true" />}>
          <GuestDrawerHistory
            target={props.historyTarget ?? null}
            range={props.historyRange ?? GUEST_DRAWER_HISTORY_DEFAULT_RANGE}
            onRangeChange={props.onHistoryRangeChange}
            enabled={props.historyEnabled ?? true}
            currentMetrics={props.currentMetrics}
            deferredMetrics={props.deferredMetrics}
            alerts={chartAlerts()}
          />
        </Suspense>
      </Show>

      <Show when={sectionsByLabel().filesystems.length > 0}>
        <TechnicalDetailsSection
          dataTestId="guest-drawer-filesystems"
          sections={sectionsByLabel().filesystems}
        />
      </Show>
      <Show
        when={
          props.guest.agentKind === 'pulse' ||
          props.guest.agentVersion ||
          props.guest.agentRaid?.length
        }
      >
        <Suspense fallback={null}>
          <GuestPhysicalDisks
            parentId={props.guest.canonicalResourceId ?? props.guest.id}
            reportingAgentId={props.guest.agentId}
            alertResourceIds={[
              ...(props.guest.agentId ? [props.guest.agentId] : []),
              ...(props.guest.canonicalResourceId ? [props.guest.canonicalResourceId] : []),
              ...getWorkloadAlertResourceIdCandidates(props.guest),
            ]}
            historyEnabled={props.historyEnabled ?? true}
          />
        </Suspense>
      </Show>
      <Show when={props.guest.agentRaid?.length}>
        <RaidCard
          arrays={props.guest.agentRaid}
          title={t('wl.gdo.guestRaid')}
          lastKnownReason={agentLastKnownReason()}
        />
      </Show>

      {/* A failing or unknown check is something to act on, so it stays in
          front. A passing one is summarised in the facts strip and kept under Details. */}
      <Show when={hasAvailability() && !availabilityHealthy()}>
        <div class="max-w-sm space-y-3">
          <AvailabilityProbeStatusCards
            availability={props.guest.availability}
            checks={props.guest.availabilityChecks}
          />
        </div>
      </Show>

      <Show when={facts().length > 0 || tagChips().length > 0}>
        <div
          data-testid="guest-drawer-facts"
          class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"
        >
          <For each={facts()}>
            {(fact) => <span class="max-w-full whitespace-normal wrap-anywhere">{fact}</span>}
          </For>
          <For each={tagChips()}>
            {(tag) => (
              <span class="max-w-full rounded-full border border-border px-2 py-0.5 text-[11px] break-all">
                {tag}
              </span>
            )}
          </For>
        </div>
      </Show>

      <TechnicalDetailsDisclosure
        dataTestId="guest-technical-details"
        title={t('wl.metricMode.details')}
        keepMounted
        subtitle={t('wl.gdo.detailsSubtitle')}
        class="border-t border-border pt-2"
        contentClass="mt-2 space-y-3"
      >
        <TechnicalDetailsSection
          dataTestId="guest-technical-details-sections"
          sections={sectionsByLabel().details}
        />
        <Show when={availabilityHealthy()}>
          <div class="max-w-sm space-y-3">
            <AvailabilityProbeStatusCards
              availability={props.guest.availability}
              checks={props.guest.availabilityChecks}
            />
          </div>
        </Show>
      </TechnicalDetailsDisclosure>
    </div>
  );
}
