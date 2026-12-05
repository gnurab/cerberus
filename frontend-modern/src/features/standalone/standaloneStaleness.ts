import { t } from '@/i18n';
import type { Resource } from '@/types/resource';
import { getResourceStaleness } from '@/features/platformPage/resourceStaleness';
import { getAgentFirstReportStatusIndicator } from '@/utils/agentResources';
import { formatRelativeTime } from '@/utils/format';
import { getResourceSourceStatus, hasImpairedResourceSource } from '@/utils/resourceSourceHealth';
import { getSimpleStatusIndicator, type StatusIndicator } from '@/utils/status';
import { asTrimmedString } from '@/utils/stringUtils';
import { getStandaloneResourceStatusIndicator } from './standalonePageModel';

const AGENT_REPORT_STALE_AFTER_MS = 5 * 60 * 1000;
const HEALTHY_AGENT_STATUSES = new Set(['online', 'running', 'healthy', 'connected', 'ok']);

export interface StandaloneStaleNotice {
  badge: string;
  compactBadge: string;
  age: string | null;
  detail: string;
  cueTitle: string;
  error?: string;
}

const relativeAge = (value: unknown, nowMs: number): string => {
  const input =
    typeof value === 'number'
      ? Number.isFinite(value) && value > 0
        ? value
        : undefined
      : asTrimmedString(value);
  return input === undefined
    ? ''
    : formatRelativeTime(input, { compact: true, emptyText: '', now: nowMs });
};

const isAgentSourceImpaired = (resource: Resource, ignorePendingAndOffline = true): boolean => {
  if (hasImpairedResourceSource(resource, 'agent')) return true;
  const status = (asTrimmedString(resource.sourceStatus?.agent?.status) ?? '').toLowerCase();
  if (!status || HEALTHY_AGENT_STATUSES.has(status)) return false;
  return !ignorePendingAndOffline || (status !== 'pending' && status !== 'offline');
};

export const hasExplicitBackendAgentStaleness = (machine: Resource | undefined | null): boolean =>
  Boolean(
    machine &&
    machine.type === 'agent' &&
    !getAgentFirstReportStatusIndicator(machine) &&
    (machine.agent?.stale === true ||
      getResourceStaleness(machine) ||
      isAgentSourceImpaired(machine)),
  );

export const getStandaloneMachineStaleness = (
  machine: Resource | undefined | null,
  nowMs = Date.now(),
  options?: { includeClockStale?: boolean },
): StandaloneStaleNotice | null => {
  if (!machine || machine.type !== 'agent' || getAgentFirstReportStatusIndicator(machine)) {
    return null;
  }
  if (getSimpleStatusIndicator(machine.status).variant === 'danger') return null;

  const healthStale = getResourceStaleness(machine);
  const lastSeenStale =
    options?.includeClockStale !== false &&
    Number.isFinite(machine.lastSeen) &&
    machine.lastSeen > 0 &&
    nowMs - machine.lastSeen > AGENT_REPORT_STALE_AFTER_MS;

  if (
    !healthStale &&
    !isAgentSourceImpaired(machine) &&
    machine.agent?.stale !== true &&
    !lastSeenStale
  ) {
    return null;
  }

  const agentSource = getResourceSourceStatus(machine, 'agent') ?? machine.sourceStatus?.agent;
  const rel =
    relativeAge(machine.agent?.lastReportAt, nowMs) ||
    relativeAge(agentSource?.lastSeen, nowMs) ||
    relativeAge(machine.lastSeen, nowMs);
  const age =
    healthStale?.age ??
    (rel && rel !== 'just now' && rel !== '—' ? rel.replace(/\s+ago$/i, '').trim() || null : null);
  const error = asTrimmedString(agentSource?.error);
  const lastReportText = rel
    ? ` ${t('mach.staleLastReportRel', { rel })}`
    : age
      ? ` ${t('mach.staleLastReportAge', { age })}`
      : '';
  const errorText = error ? ` ${t('mach.staleLastError', { error })}` : '';
  const cueBase = age ? t('mach.staleCueAge', { age }) : t('mach.staleCueNoAge');

  return {
    badge: age ? `${t('mach.stale')} · ${age}` : t('mach.staleData'),
    compactBadge: t('mach.stale'),
    age,
    detail: `${t('mach.staleAgentStopped')}${lastReportText} ${t('mach.staleShowingLast')}${errorText}`,
    cueTitle: `${cueBase}${errorText}`,
    ...(error ? { error } : {}),
  };
};

export const getStandaloneMachineStatusIndicator = (
  machine: Resource,
  nowMs = Date.now(),
): StatusIndicator => {
  const base = getStandaloneResourceStatusIndicator(machine, nowMs);
  if (base.variant === 'danger' || getAgentFirstReportStatusIndicator(machine)) return base;
  return getStandaloneMachineStaleness(machine, nowMs)
    ? { variant: 'warning', label: t('mach.stale') }
    : base;
};

export const getStandaloneVMStaleness = (
  vm: Resource,
  parentHost?: Resource,
  nowMs = Date.now(),
): StandaloneStaleNotice | null => {
  const healthStale = getResourceStaleness(vm);
  const parentStale = parentHost
    ? getStandaloneMachineStaleness(parentHost, nowMs, { includeClockStale: false })
    : null;
  if (!healthStale && !isAgentSourceImpaired(vm, false) && !parentStale) return null;

  const agentSource = getResourceSourceStatus(vm, 'agent') ?? vm.sourceStatus?.agent;
  const age = healthStale?.age ?? parentStale?.age ?? null;
  const error = asTrimmedString(agentSource?.error) || parentStale?.error;
  const detail =
    !age && !error
      ? t('mach.vmStaleHostNotReported')
      : `${t('mach.vmStaleHostNotReported')}${age ? ` (${t('mach.agoParen', { age })})` : ''}. ${t('mach.vmStaleShowingLast')}${error ? ` ${t('mach.staleLastError', { error })}` : ''}`;

  return {
    badge: age ? `${t('mach.staleLower')} · ${age}` : t('mach.staleLower'),
    compactBadge: t('mach.staleLower'),
    age,
    detail,
    cueTitle: detail,
    ...(error ? { error } : {}),
  };
};

const formatStaleSourceList = (
  entries: readonly { name: string; age: string | null }[],
): string => {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    labels.push(entry.age ? `${entry.name} (${entry.age})` : entry.name);
  }
  if (labels.length <= 1) return labels[0] ?? '';
  if (labels.length === 2) return t('mach.listTwo', { a: labels[0], b: labels[1] });
  if (labels.length === 3) return t('mach.listThree', { a: labels[0], b: labels[1], c: labels[2] });
  return t('mach.listMore', { a: labels[0], b: labels[1], c: labels[2], count: labels.length - 3 });
};

export const describeStaleStandaloneMachines = (
  entries: readonly { name: string; age: string | null }[],
): string | null => {
  const list = formatStaleSourceList(entries);
  return list
    ? t('mach.staleMachinesDesc', { list })
    : null;
};

export const describeStaleStandaloneVMs = (
  entries: readonly { name: string; age: string | null }[],
): string | null => {
  const list = formatStaleSourceList(entries);
  return list
    ? t('mach.staleVmsDesc', { list })
    : null;
};
