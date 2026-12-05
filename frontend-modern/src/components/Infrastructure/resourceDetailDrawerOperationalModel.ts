import { t } from '@/i18n';
import type { Resource } from '@/types/resource';
import type { KubernetesMetricCapabilities, PlatformData } from './resourceDetailMappers';
import { buildServiceDetailLinks, type ServiceDetailLink } from './serviceDetailLinks';

export type ResourceDetailDrawerOperationalBadge = {
  label: string;
  classes: string;
  title: string;
};

export type ResourceDetailDrawerSummary = {
  label: string;
  className: string;
  title: string;
};

export type ResourceDetailDrawerOperationalLink = ServiceDetailLink;

type SourceStatusMap = NonNullable<PlatformData['sourceStatus']>;

const SUPPORTED_BADGE_CLASS =
  'inline-flex items-center rounded-sm px-2 py-0.5 text-[10px] font-medium whitespace-nowrap bg-cyan-100 text-cyan-700 dark:bg-cyan-900/25 dark:text-cyan-400';
const UNSUPPORTED_BADGE_CLASS =
  'inline-flex items-center rounded-sm px-2 py-0.5 text-[10px] font-medium whitespace-nowrap bg-surface-alt text-muted';

// Label and title are i18n keys, resolved when the badges are built.
type K8sCapabilityKey =
  | 'infra.k8sNodeCpuMem'
  | 'infra.k8sNodeCpuMemTitle'
  | 'infra.k8sNodeTelemetry'
  | 'infra.k8sNodeTelemetryTitle'
  | 'infra.k8sPodCpuMem'
  | 'infra.k8sPodCpuMemTitle'
  | 'infra.k8sPodNetwork'
  | 'infra.k8sPodNetworkTitle'
  | 'infra.k8sPodEphemeral'
  | 'infra.k8sPodEphemeralTitle'
  | 'infra.k8sPodDiskIoUnsupported'
  | 'infra.k8sPodDiskIoUnsupportedTitle';

const K8S_CAPABILITY_SPECS: ReadonlyArray<
  readonly [keyof KubernetesMetricCapabilities, boolean, K8sCapabilityKey, K8sCapabilityKey]
> = [
  ['nodeCpuMemory', true, 'infra.k8sNodeCpuMem', 'infra.k8sNodeCpuMemTitle'],
  [
    'nodeTelemetry',
    true,
    'infra.k8sNodeTelemetry',
    'infra.k8sNodeTelemetryTitle',
  ],
  ['podCpuMemory', true, 'infra.k8sPodCpuMem', 'infra.k8sPodCpuMemTitle'],
  ['podNetwork', true, 'infra.k8sPodNetwork', 'infra.k8sPodNetworkTitle'],
  ['podEphemeralDisk', true, 'infra.k8sPodEphemeral', 'infra.k8sPodEphemeralTitle'],
  [
    'podDiskIo',
    false,
    'infra.k8sPodDiskIoUnsupported',
    'infra.k8sPodDiskIoUnsupportedTitle',
  ],
];

export const buildKubernetesCapabilityBadges = (
  capabilities?: KubernetesMetricCapabilities,
): ResourceDetailDrawerOperationalBadge[] =>
  capabilities
    ? K8S_CAPABILITY_SPECS.filter(
        ([key, expectTrue]) => Boolean(capabilities[key]) === expectTrue,
      ).map(([, expectTrue, label, title]) => ({
        label: t(label),
        classes: expectTrue ? SUPPORTED_BADGE_CLASS : UNSUPPORTED_BADGE_CLASS,
        title: t(title),
      }))
    : [];

export const buildSourceHealthSummary = (
  sourceStatus: SourceStatusMap,
): ResourceDetailDrawerSummary | null => {
  const entries = Object.entries(sourceStatus);
  if (!entries.length) return null;
  let warning = 0;
  let unhealthy = 0;
  const parts = entries.map(([source, status]) => {
    const normalized = (status?.status || '').trim().toLowerCase();
    if (/^(degraded|warning|stale)$/.test(normalized)) warning += 1;
    else if (!/^(online|running|healthy|connected|ok)$/.test(normalized)) unhealthy += 1;
    return `${source}:${normalized || t('infra.unknownLower')}`;
  });
  if (unhealthy > 0) {
    return {
      label: t('infra.sourcesUnhealthy', { count: unhealthy, total: entries.length }),
      className: 'text-red-600 dark:text-red-400',
      title: parts.join(' • '),
    };
  }
  if (warning > 0) {
    return {
      label: t('infra.sourcesDegraded', { count: warning, total: entries.length }),
      className: 'text-amber-600 dark:text-amber-400',
      title: parts.join(' • '),
    };
  }
  return null;
};

export const buildSourceSummary = (
  _mergedSources: string[],
  sourceStatus: SourceStatusMap,
): ResourceDetailDrawerSummary | null => buildSourceHealthSummary(sourceStatus);

export const buildHostDetailCards = (options: {
  hasProxmoxNode: boolean;
  hasAgentDetails: boolean;
  networkInterfaceCount: number;
  diskCount: number;
  raidCount: number;
  temperatureRowCount: number;
}): string[] => {
  const cards: string[] = [];

  if (options.hasProxmoxNode) {
    cards.push('system', 'hardware', 'storage');
  }

  if (options.hasAgentDetails) {
    cards.push('system', 'hardware');
  }

  if (options.networkInterfaceCount > 0) cards.push('network');

  if (options.hasAgentDetails) {
    if (options.diskCount > 0) cards.push('disks');
    if (options.raidCount > 0) cards.push('raid');
    if (options.temperatureRowCount > 0) cards.push('temperatures');
  }

  return cards;
};

const hostDetailLabels = (): Record<string, string> => ({
  system: t('infra.hdSystem'),
  hardware: t('infra.hdHardware'),
  storage: t('infra.hdStorage'),
  network: t('infra.hdNetwork'),
  disks: t('infra.hdDisks'),
  raid: 'RAID',
  temperatures: t('infra.hdTemperatures'),
});

export const buildHostDetailSummary = (hostDetailCards: string[]): string | null => {
  const hostLabels = hostDetailLabels();
  const labels = Array.from(new Set(hostDetailCards), (label) => hostLabels[label] ?? label
  );
  if (labels.length === 0) return null;
  return labels.length <= 2
    ? labels.join(t('infra.joinAnd'))
    : t('infra.joinListAnd', {
        list: labels.slice(0, -1).join(', '),
        last: labels[labels.length - 1],
      });
};

export const buildAccessSummary = (options: {
  hasWebInterface: boolean;
  links: ResourceDetailDrawerOperationalLink[];
}): string | null => {
  const parts: string[] = [];

  if (options.hasWebInterface) {
    parts.push(t('infra.webInterface'));
  }

  if (options.links.length > 0) {
    parts.push(
      t(options.links.length === 1 ? 'infra.linkCountSg' : 'infra.linkCountPl', {
        count: options.links.length,
      }),
    );
  }

  return parts.join(' · ') || null;
};

export const buildRelatedLinks = (
  resource: Resource,
  _displayName: string,
): ResourceDetailDrawerOperationalLink[] => {
  const links: ResourceDetailDrawerOperationalLink[] = [];
  links.push(...buildServiceDetailLinks(resource));

  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.href)) return false;
    seen.add(link.href);
    return true;
  });
};

export const hasRuntimeOperationalContext = (
  badges: ResourceDetailDrawerOperationalBadge[],
): boolean => badges.length > 0;
