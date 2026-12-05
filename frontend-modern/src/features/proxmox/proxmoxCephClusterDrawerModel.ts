import {
  compactDetailRows,
  compactDetailSections,
  makeDetailRow,
  type DetailRow,
  type DetailSection,
  type DetailValueTone,
} from '@/components/shared/detailSectionModel';
import {
  formatPlatformTableIntegerValue,
  formatPlatformTablePercentValue,
} from '@/features/platformPage/sharedPlatformPage';
import type { Resource, ResourceCephPoolMeta, ResourceCephServiceMeta } from '@/types/resource';
import { formatBytes } from '@/utils/format';
import { getMetricColorClass, getMetricSeverity } from '@/utils/metricThresholds';
import { getResourceSourceStatus, hasImpairedResourceSource } from '@/utils/resourceSourceHealth';
import { asTrimmedString } from '@/utils/stringUtils';
import { t } from '@/i18n';

const ERROR_SOURCE_STATUS = /^(error|failed|unauthorized)$/;

export type CephStaleNotice = {
  badge: string;
  detail: string;
};

// Prefer live WebSocket/REST top-level sourceStatus (with platformData
// fallback inside getResourceSourceStatus) so stale Proxmox polling never
// leaves a Ceph cluster showing a fresh green HEALTH_OK verdict.
export const getCephClusterStaleNotice = (resource: Resource): CephStaleNotice | null => {
  if (!hasImpairedResourceSource(resource, 'proxmox')) return null;
  const entry = getResourceSourceStatus(resource, 'proxmox');
  const status = typeof entry?.status === 'string' ? entry.status.trim().toLowerCase() : '';
  const error = asTrimmedString(entry?.error);
  const prefix =
    error && ERROR_SOURCE_STATUS.test(status)
      ? t('proxceph.collectionError')
      : t('proxceph.notUpdatedRecently');
  return {
    badge: t('proxceph.staleData'),
    detail: error ? `${prefix}: ${error}` : prefix,
  };
};

// What a Ceph cluster drawer shows, kept out of the component so the
// "is this OK, and if not, what do I do" judgement is testable on its own:
// the problems lifted into "Worth checking", the pools and daemons that stay
// in view, a short facts line, and the long tail behind Details.

const isHealthOk = (status: string | undefined): boolean => {
  const raw = (status ?? '').trim().toUpperCase();
  return raw === '' || raw === 'HEALTH_OK' || raw === 'OK';
};

const healthTone = (value: string | undefined): DetailValueTone =>
  /ERR|CRIT/i.test(value ?? '') ? 'danger' : 'warning';

const poolLabel = (pool: ResourceCephPoolMeta): string => asTrimmedString(pool.name) || 'Pool';

const poolUsedTone = (pool: ResourceCephPoolMeta): DetailValueTone | undefined => {
  const severity = getMetricSeverity(pool.percentUsed, 'disk');
  if (severity === 'critical') return 'danger';
  if (severity === 'warning') return 'warning';
  return undefined;
};

const serviceLabel = (service: ResourceCephServiceMeta): string =>
  (asTrimmedString(service.type) || 'service').toUpperCase();

const serviceTone = (service: ResourceCephServiceMeta): DetailValueTone => {
  if (service.total === 0) return 'muted';
  if (service.running >= service.total) return 'success';
  return service.running === 0 ? 'danger' : 'warning';
};

const serviceValue = (service: ResourceCephServiceMeta): string =>
  service.total === 0
    ? t('proxceph.noneReported')
    : t('proxceph.runningOfTotal', { running: service.running, total: service.total });

const osdSummary = (resource: Resource): string | null => {
  const ceph = resource.ceph;
  if (!ceph || !(ceph.numOsds > 0)) return null;
  return t('proxceph.osdSummary', { up: ceph.numOsdsUp, total: ceph.numOsds, in: ceph.numOsdsIn });
};

const capacitySummary = (resource: Resource): string | null => {
  const percent = resource.disk?.current;
  const total = resource.disk?.total ?? 0;
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  if (total > 0) {
    return t('proxceph.capacityUsedOf', {
      pct: formatPlatformTablePercentValue(percent),
      used: formatBytes(resource.disk?.used ?? 0),
      total: formatBytes(total),
    });
  }
  return t('proxceph.capacityUsed', { pct: formatPlatformTablePercentValue(percent) });
};

/**
 * Problems a reader should act on, one line each. A row whose fact an open
 * alert already states (`statedMessages`) stays out, so the alert is not
 * repeated underneath itself.
 */
export const getCephClusterExceptionRows = (
  resource: Resource,
  statedMessages: readonly string[] = [],
): DetailRow[] => {
  const staleNotice = getCephClusterStaleNotice(resource);
  const readingsRow = staleNotice
    ? makeDetailRow(t('proxceph.readings'), t('proxceph.readingsNote', { detail: staleNotice.detail }), {
        tone: 'warning',
        wrap: true,
      })
    : null;
  const ceph = resource.ceph;
  const stated = statedMessages.map((message) => message.toLowerCase());
  const isStated = (value: string) =>
    stated.some((message) => message.includes(value.trim().toLowerCase()));
  if (!ceph) {
    return compactDetailRows([readingsRow]).filter((row) => !isStated(row.value));
  }

  const healthRows: Array<DetailRow | null> = [];
  const checks = (ceph.healthChecks ?? []).filter(
    (check) => asTrimmedString(check.summary) || asTrimmedString(check.code),
  );
  if (checks.length > 0) {
    for (const check of checks) {
      healthRows.push(
        makeDetailRow(t('proxceph.colHealth'), asTrimmedString(check.summary) || check.code, {
          tone: healthTone(check.severity || ceph.healthStatus),
          title: asTrimmedString(check.code),
          wrap: true,
        }),
      );
    }
  } else if (!isHealthOk(ceph.healthStatus)) {
    healthRows.push(
      makeDetailRow(t('proxceph.colHealth'), asTrimmedString(ceph.healthMessage) || ceph.healthStatus, {
        tone: healthTone(ceph.healthStatus),
        wrap: true,
      }),
    );
  }

  const osds = osdSummary(resource);
  const osdRow =
    osds && (ceph.numOsdsUp < ceph.numOsds || ceph.numOsdsIn < ceph.numOsds)
      ? makeDetailRow(t('proxceph.colOsds'), osds, { tone: ceph.numOsdsUp === 0 ? 'danger' : 'warning' })
      : null;

  const serviceRows = (ceph.services ?? [])
    .filter((service) => service.total > 0 && service.running < service.total)
    .map((service) =>
      makeDetailRow(t('proxceph.daemons', { service: serviceLabel(service) }), serviceValue(service), {
        tone: serviceTone(service),
      }),
    );

  const poolRows = (ceph.pools ?? []).map((pool) => {
    const tone = poolUsedTone(pool);
    return tone
      ? makeDetailRow(
          t('proxceph.poolPrefix', { pool: poolLabel(pool) }),
          t('proxceph.capacityUsed', { pct: formatPlatformTablePercentValue(pool.percentUsed) }),
          { tone, wrap: true },
        )
      : null;
  });

  return compactDetailRows([
    readingsRow,
    ...healthRows,
    osdRow,
    ...serviceRows,
    ...poolRows,
  ]).filter((row) => !isStated(row.value));
};

/** The pools and daemons that stay in view: the cluster's own content. */
export const buildCephClusterContentSections = (resource: Resource): DetailSection[] => {
  const pools = resource.ceph?.pools ?? [];
  const services = resource.ceph?.services ?? [];
  return compactDetailSections([
    {
      label: t('proxceph.poolsCount', { count: pools.length }),
      testId: 'ceph-cluster-pools',
      rows: pools.map((pool) => {
        const percent = Math.max(0, Math.min(100, pool.percentUsed));
        return {
          // Pool names are compared and copied, so they sit above their
          // figures and wrap rather than truncate.
          label: poolLabel(pool),
          layout: 'stacked' as const,
          wrap: true,
          tone: poolUsedTone(pool),
          value: [
            t('proxceph.capacityUsed', { pct: formatPlatformTablePercentValue(pool.percentUsed) }),
            t('proxceph.stored', { bytes: formatBytes(pool.storedBytes) }),
            t('proxceph.poolAvailable', { bytes: formatBytes(pool.availableBytes) }),
            t('proxceph.poolObjects', { count: formatPlatformTableIntegerValue(pool.objects, '0') }),
          ].join(' · '),
          progress: {
            value: percent,
            fillClass: getMetricColorClass(percent, 'disk'),
            ariaLabel: t('proxceph.poolUsedAria', { pool: poolLabel(pool) }),
          },
        };
      }),
    },
    {
      label: t('proxceph.colServices'),
      testId: 'ceph-cluster-services',
      rows: services.map((service) => ({
        label: serviceLabel(service),
        value: serviceValue(service),
        tone: serviceTone(service),
      })),
    },
  ]);
};

/** One short line of what the row does not say in full. */
export const getCephClusterFacts = (resource: Resource): string[] => {
  const ceph = resource.ceph;
  const osds = osdSummary(resource);
  return [
    capacitySummary(resource) ?? '',
    osds ? t('proxceph.factOsds', { osds }) : '',
    ceph ? `MON ${ceph.numMons} · MGR ${ceph.numMgrs}` : '',
    ceph && ceph.numPGs > 0
      ? t('proxceph.factPlacementGroups', { count: formatPlatformTableIntegerValue(ceph.numPGs) })
      : '',
  ].filter((fact) => fact.length > 0);
};

/** The long tail: identifiers and raw health text, behind a closed Details. */
export const buildCephClusterDetailSections = (resource: Resource): DetailSection[] => {
  const ceph = resource.ceph;
  const healthChecks = (ceph?.healthChecks ?? [])
    .map((check) =>
      [asTrimmedString(check.code), asTrimmedString(check.summary)].filter(Boolean).join(': '),
    )
    .filter(Boolean);
  const poolHealth = ceph?.poolHealth;
  const tags = (resource.tags ?? []).map((tag) => asTrimmedString(tag)).filter(Boolean);
  return compactDetailSections([
    {
      label: t('proxceph.colCluster'),
      testId: 'ceph-cluster-identity',
      rows: compactDetailRows([
        makeDetailRow(t('proxceph.name'), asTrimmedString(resource.name) || resource.id, { wrap: true }),
        makeDetailRow(t('proxceph.fsid'), asTrimmedString(ceph?.fsid), { wrap: true }),
        makeDetailRow(t('proxceph.platform'), asTrimmedString(resource.platformId), { wrap: true }),
        makeDetailRow(t('proxsrv.capacity'), capacitySummary(resource)),
        makeDetailRow(t('proxceph.tags'), tags.join(', '), { wrap: true }),
      ]),
    },
    {
      label: t('proxceph.colHealth'),
      testId: 'ceph-cluster-health',
      rows: compactDetailRows([
        makeDetailRow(t('proxceph.status'), asTrimmedString(ceph?.healthStatus)),
        makeDetailRow(t('proxceph.message'), asTrimmedString(ceph?.healthMessage), { wrap: true }),
        makeDetailRow(t('proxceph.checks'), healthChecks.join(' · '), { wrap: true }),
        makeDetailRow(t('proxceph.poolHealth'), asTrimmedString(poolHealth?.summary), { wrap: true }),
        makeDetailRow(t('proxceph.recommendation'), asTrimmedString(poolHealth?.recommendation), {
          wrap: true,
        }),
      ]),
    },
    {
      label: t('proxceph.topology'),
      testId: 'ceph-cluster-topology',
      rows: compactDetailRows([
        makeDetailRow(t('proxceph.monitors'), ceph ? String(ceph.numMons) : null),
        makeDetailRow(t('proxceph.managers'), ceph ? String(ceph.numMgrs) : null),
        makeDetailRow(t('proxceph.colOsds'), osdSummary(resource)),
        makeDetailRow(
          t('proxceph.placementGroups'),
          ceph && ceph.numPGs > 0 ? formatPlatformTableIntegerValue(ceph.numPGs) : null,
        ),
      ]),
    },
  ]);
};
