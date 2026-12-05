import { t } from '@/i18n';
import type { DockerHealthProbe, Resource } from '@/types/resource';
import { asTrimmedString } from '@/utils/stringUtils';

import {
  getDockerContainerNotRespondingLabel,
  dockerContainerRestartAttentionLabel,
  dockerContainerRestartCountTitle,
  dockerContainerRunState,
  mapDockerContainerStatus,
} from './dockerPageModel';

// The State column says what `docker ps` would flag beside the status: a
// failing or starting health check, a non-zero exit code, a restart. It reuses
// the row's status-dot verdict so the dot and the words never disagree. Only a
// problem or a stopped container carries a tone; a running one reads plainly.
export type DockerContainerStateTone = 'danger' | 'warning' | 'muted';

export interface DockerContainerStatePresentation {
  label: string;
  title: string;
  tone: DockerContainerStateTone | null;
}

const normalizedToken = (value: unknown): string =>
  (asTrimmedString(value) ?? '').toLowerCase().replace(/[\s_-]/g, '');

const presentationTone = (variant: string): DockerContainerStateTone | null =>
  variant === 'danger' || variant === 'warning' || variant === 'muted' ? variant : null;

// Why the last health check failed, in a few words. The agent reports a
// reason code and never the probe output; a probe whose output named nothing
// known gives its exit code. The wording matches the alert's.
export const describeDockerHealthProbe = (
  probe: DockerHealthProbe | undefined,
): string | undefined => {
  if (!probe) return undefined;
  switch (probe.reason) {
    case 'connection_refused':
      return t('dock.probe.connRefused');
    case 'timeout':
      return t('dock.probe.timedOut');
    case 'name_not_resolved':
      return t('dock.probe.nameNotResolved');
    case 'http_status':
      return probe.httpStatus ? `HTTP ${probe.httpStatus}` : t('dock.probe.httpError');
    case 'tls':
      return t('dock.probe.tlsError');
    case 'command_missing':
      return t('dock.probe.cmdNotFound');
    default:
      return typeof probe.exitCode === 'number' ? t('dock.probe.exitCode', { code: probe.exitCode }) : undefined;
  }
};

const failingHealthCheckTitle = (resource: Resource, lead: string): string => {
  const probe = resource.docker?.healthProbe;
  const why = describeDockerHealthProbe(probe);
  if (!why) return lead;
  const streak = probe?.failingStreak ?? 0;
  return streak > 1
    ? t('dock.probe.failStreak', { lead, why, streak })
    : `${lead}: ${why}`;
};

// The checks that are failing, by name: "web:8081" or "web:8081, web:8443".
const failingAvailabilityCheckNames = (resource: Resource): string =>
  (resource.availabilityChecks ?? (resource.availability ? [resource.availability] : []))
    .filter(
      (check) =>
        check.enabled !== false &&
        check.available === false &&
        check.correlationState === 'attached',
    )
    .map((check) => asTrimmedString(check.name) || asTrimmedString(check.address) || '')
    .filter(Boolean)
    .join(', ');

const containerStateTitle = (resource: Resource, label: string): string => {
  const state = dockerContainerRunState(resource);
  const health = normalizedToken(resource.docker?.health);
  if (label === getDockerContainerNotRespondingLabel()) {
    const names = failingAvailabilityCheckNames(resource);
    return names
      ? t('dock.cst.availFailingNames', { names })
      : t('dock.cst.availFailing');
  }
  if (state === 'running') {
    if (health === 'unhealthy') {
      return failingHealthCheckTitle(resource, t('dock.cst.healthFailing'));
    }
    if (health === 'starting') return t('dock.cst.healthNotYet');
    if (health === 'healthy') return t('dock.cst.healthPassing');
    return t('dock.cst.noHealthCheck');
  }
  return runStateTitle(resource) ?? label;
};

// Docker's own state words, for a surface that names the health check on a
// row of its own (the resource drawer).
const runStateTitle = (resource: Resource): string | undefined => {
  const state = dockerContainerRunState(resource);
  const exitCode = resource.docker?.exitCode;
  if (state === 'exited' && typeof exitCode === 'number') {
    return t('dock.cst.exitedWithCode', { code: exitCode });
  }
  if (state === 'restarting') return t('dock.cst.dockerRestarting');
  if (state === 'oomkilled') return t('dock.cst.oomKilled');
  if (state === 'dead') return t('dock.cst.deadTitle');
  if (state === 'removing') return t('dock.cst.removingTitle');
  return undefined;
};

// The same container without its restart count, for a surface that shows the
// count on its own (a Restarts column or drawer row).
const withoutRestartCount = (resource: Resource): Resource => ({
  ...resource,
  docker: { ...resource.docker, restartCount: undefined },
});

// flagRestarts: the row shows no Restarts column (narrow layouts), so a
// running container past the restart threshold says so in its State cell, in
// the words its row dot already uses. Where the row has a Restarts column,
// that column carries the flag and State keeps Docker's own words.
export const getDockerContainerStatePresentation = (
  resource: Resource,
  options: { flagRestarts?: boolean } = {},
): DockerContainerStatePresentation => {
  const status = mapDockerContainerStatus(
    options.flagRestarts ? resource : withoutRestartCount(resource),
  );
  const restartLabel = options.flagRestarts
    ? dockerContainerRestartAttentionLabel(resource)
    : undefined;
  if (restartLabel && status.label === restartLabel) {
    return {
      label: restartLabel,
      title: t('dock.cst.runningWithDetail', {
        detail: dockerContainerRestartCountTitle(resource.docker?.restartCount ?? 0),
      }),
      tone: 'warning',
    };
  }
  const tone = presentationTone(status.variant);
  return { label: status.label, title: containerStateTitle(resource, status.label), tone };
};

// The container's state without its health check (Running, Exited (139),
// Paused): the drawer shows the health check on its own row.
export const getDockerContainerRunStatePresentation = (
  resource: Resource,
): DockerContainerStatePresentation => {
  // The drawer shows the restart count on its own row too.
  // The drawer lists the availability checks themselves as well.
  const status = mapDockerContainerStatus({
    ...resource,
    availability: undefined,
    availabilityChecks: undefined,
    docker: { ...resource.docker, health: undefined, restartCount: undefined },
  });
  return {
    label: status.label,
    title: runStateTitle(resource) ?? status.label,
    tone: presentationTone(status.variant),
  };
};

// The health check of a running container. Docker keeps the last result on a
// stopped container (#1724), so a stopped one has none to show.
export const getDockerContainerHealthCheckPresentation = (
  resource: Resource,
): DockerContainerStatePresentation | undefined => {
  const state = dockerContainerRunState(resource);
  if (state && state !== 'running') return undefined;
  const health = normalizedToken(resource.docker?.health);
  if (health === 'unhealthy') {
    const why = describeDockerHealthProbe(resource.docker?.healthProbe);
    return {
      label: why ? t('dock.hc.failingWhy', { why }) : t('dock.hc.failing'),
      title: failingHealthCheckTitle(resource, t('dock.hc.failingTitle')),
      tone: 'danger',
    };
  }
  if (health === 'starting') {
    return { label: t('dock.st.starting'), title: t('dock.hc.notYetTitle'), tone: 'warning' };
  }
  if (health === 'healthy') {
    return { label: t('dock.hc.passing'), title: t('dock.hc.passingTitle'), tone: null };
  }
  return undefined;
};

// Uptime is only the current run: Docker keeps the last value on a stopped
// container, which would read as time spent running.
const UPTIME_STATES = new Set(['running', 'paused']);

export const getDockerContainerUptimeSeconds = (resource: Resource): number | undefined => {
  const state = dockerContainerRunState(resource);
  const seconds = resource.docker?.uptimeSeconds;
  if (!UPTIME_STATES.has(state)) return undefined;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? seconds
    : undefined;
};
