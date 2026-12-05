import { t } from '@/i18n';
import type { DockerContainerUpdateStatus } from '@/types/api';
import type { ResourceActionReadiness, ResourceDockerMeta } from '@/types/resource';
import type { HostCommandAccessContext } from './hostCommandAccessContext';

export interface ContainerUpdateBadgeProps {
  updateStatus?: DockerContainerUpdateStatus;
  compact?: boolean;
  showCurrent?: boolean;
}

export interface UpdateIconProps {
  updateStatus?: DockerContainerUpdateStatus;
}

export interface UpdateButtonProps {
  updateStatus?: DockerContainerUpdateStatus;
  agentId: string;
  containerId: string;
  containerName: string;
  // Unified resource id used to plan the audited update action. Without it
  // the button can only report that the update action is unavailable.
  resourceId?: string;
  composeUpdate?: ResourceDockerMeta['composeUpdate'];
  // Server-evaluated readiness from the unified resource. When it carries an
  // unavailable 'update' entry the button renders disabled with the refusal
  // reason, instead of letting the click fail at POST /api/actions/plan.
  actionReadiness?: ResourceActionReadiness[];
  // Set when the server row does not advertise the update capability at all
  // (no refusal is recorded then), with the reason to show instead.
  updateNotOfferedReason?: string;
  // The container's host and whether its Cerberus agent was installed with
  // command access. The server's refusal reads "not connected" either way;
  // these let the locked badge say which, and open the inline enable flow.
  hostName?: string;
  hostCommandsEnabled?: boolean;
  hostCommandAccess?: HostCommandAccessContext;
  compact?: boolean;
  /**
   * A 44px minimum height below the `sm` breakpoint, for a control a phone
   * user taps outside a dense table (the container drawer). Tables keep the
   * compact pill.
   */
  touchTarget?: boolean;
  onUpdateTriggered?: () => void;
  externalState?: 'updating' | 'queued' | 'error';
}

// The update click plans a governed action and opens the review dialog, which
// is the confirmation surface; there is no separate in-row confirming state.
export type UpdateState = 'idle' | 'queued' | 'updating' | 'success' | 'error' | 'inconclusive';

export interface ContainerUpdateButtonStoreState {
  startedAt: number;
  message?: string;
}

const UPDATE_BUTTON_BASE_CLASS =
  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium transition-all';

function getDigestPreview(digest: string | undefined, length: number): string {
  return digest?.slice(0, length) || 'unknown';
}

export function hasContainerUpdate(updateStatus?: DockerContainerUpdateStatus): boolean {
  return updateStatus?.updateAvailable === true;
}

// Sentinel the agent reports for image@sha256 references, where there is no
// tag to resolve against the registry. Not a failure, so the surfaces render
// it as its own neutral state instead of "Check failed" (#1666).
const DIGEST_PINNED_SENTINEL = 'digest-pinned image';

// Sentinel for an image built or loaded on the host: it has no RepoDigest, so
// no registry holds a copy to compare against. Also not a failure.
const LOCAL_IMAGE_SENTINEL = 'local image';

export function isContainerUpdatePinned(updateStatus?: { error?: string }): boolean {
  return updateStatus?.error?.trim() === DIGEST_PINNED_SENTINEL;
}

export function isContainerUpdateLocalImage(updateStatus?: { error?: string }): boolean {
  return updateStatus?.error?.trim() === LOCAL_IMAGE_SENTINEL;
}

/** The image has no registry tag to check, which is a state, not a failed check. */
export function isContainerUpdateUncheckable(updateStatus?: { error?: string }): boolean {
  return isContainerUpdatePinned(updateStatus) || isContainerUpdateLocalImage(updateStatus);
}

export function getContainerUpdateUncheckableLabel(updateStatus?: { error?: string }): string {
  return isContainerUpdateLocalImage(updateStatus)
    ? t('shared.update.local')
    : t('shared.update.pinned');
}

export function hasContainerUpdateError(updateStatus?: DockerContainerUpdateStatus): boolean {
  return Boolean(updateStatus?.error) && !isContainerUpdateUncheckable(updateStatus);
}

export function hasContainerUpdateCurrent(updateStatus?: DockerContainerUpdateStatus): boolean {
  return updateStatus?.updateAvailable === false && !updateStatus?.error;
}

export function getContainerUpdateErrorTooltip(updateStatus?: DockerContainerUpdateStatus): string {
  return t('shared.update.checkFailedTooltip', {
    error: updateStatus?.error || t('shared.common.unknownError'),
  });
}

export function getContainerUpdatePinnedTooltip(): string {
  return t('shared.update.pinnedTooltip');
}

export function getContainerUpdateLocalImageTooltip(): string {
  return t('shared.update.localTooltip');
}

export function getContainerUpdateUncheckableTooltip(updateStatus?: { error?: string }): string {
  return isContainerUpdateLocalImage(updateStatus)
    ? getContainerUpdateLocalImageTooltip()
    : getContainerUpdatePinnedTooltip();
}

export function getContainerUpdateCurrentTooltip(
  updateStatus?: DockerContainerUpdateStatus,
): string {
  if (!updateStatus?.currentDigest) return t('shared.update.imageCurrent');

  const current = getDigestPreview(updateStatus.currentDigest, 12);
  return `${t('shared.update.imageCurrent')}\n${t('shared.update.digestLine', { digest: current })}`;
}

export function isHostCommandsDisabledUpdateRefusal(input: {
  reasonCode?: string;
  hostCommandsEnabled?: boolean;
}): boolean {
  return (
    input.reasonCode === 'host_commands_disabled' ||
    (input.reasonCode === 'command_agent_disconnected' && input.hostCommandsEnabled === false)
  );
}

/**
 * Concise hover/accessible explanation for a locked "Update" pill.
 * When command access is off on the host, clicking the pill opens the inline
 * setup dialog directly, so the tooltip stays a single scannable line instead
 * of a multi-step text block.
 */
export function getUpdateUnavailableExplanation(input: {
  reason: string;
  reasonCode?: string;
  hostName?: string;
  hostCommandsEnabled?: boolean;
  canEnableCommands?: boolean;
}): string {
  const host = input.hostName?.trim() || t('shared.update.thisHost');
  if (isHostCommandsDisabledUpdateRefusal(input)) {
    if (input.canEnableCommands) {
      return t('shared.update.availEnable', { host });
    }
    return t('shared.update.availCommandsOff', { host });
  }
  if (input.reasonCode === 'command_agent_disconnected' && input.hostCommandsEnabled === true) {
    return t('shared.update.availChannelOffline', { host });
  }
  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    return t('shared.update.availCannotApply');
  }
  return t('shared.update.availReason', { reason: trimmedReason });
}

export function getContainerUpdateBadgeTooltip(updateStatus?: DockerContainerUpdateStatus): string {
  const current = getDigestPreview(updateStatus?.currentDigest, 19);
  const latest = getDigestPreview(updateStatus?.latestDigest, 19);
  return `${t('shared.update.imageUpdateAvailable')}\n${t('shared.update.digestPair', { current, latest })}`;
}

export function getUpdateIconTooltip(updateStatus?: DockerContainerUpdateStatus): string {
  if (!updateStatus) return t('shared.update.imageUpdateAvailable');

  const current = getDigestPreview(updateStatus.currentDigest, 12);
  const latest = getDigestPreview(updateStatus.latestDigest, 12);
  return `${t('shared.update.updateAvailable')}\n${t('shared.update.digestPair', { current, latest })}`;
}

export function getUpdateButtonClass(state: UpdateState, unavailable = false): string {
  if (unavailable && state === 'idle') {
    return `${UPDATE_BUTTON_BASE_CLASS} bg-surface-alt text-muted cursor-not-allowed opacity-70`;
  }
  switch (state) {
    case 'updating':
      return `${UPDATE_BUTTON_BASE_CLASS} bg-blue-100 text-blue-700 dark:bg-blue-900/25 dark:text-blue-300 cursor-wait`;
    case 'queued':
    case 'inconclusive':
      return `${UPDATE_BUTTON_BASE_CLASS} bg-amber-100 text-amber-800 dark:bg-amber-900/25 dark:text-amber-200 cursor-pointer hover:bg-amber-200 dark:hover:bg-amber-800`;
    case 'success':
      return `${UPDATE_BUTTON_BASE_CLASS} bg-green-100 text-green-700 dark:bg-green-900/25 dark:text-green-300`;
    case 'error':
      return `${UPDATE_BUTTON_BASE_CLASS} bg-red-100 text-red-700 dark:bg-red-900/25 dark:text-red-300 cursor-help`;
    default:
      return `${UPDATE_BUTTON_BASE_CLASS} bg-blue-100 text-blue-700 dark:bg-blue-900/25 dark:text-blue-300 cursor-pointer hover:bg-blue-200 dark:hover:bg-blue-900/25`;
  }
}

export function getUpdateButtonLabel(state: UpdateState, settingsLoaded: boolean): string {
  if (!settingsLoaded) return t('shared.update.update');

  switch (state) {
    case 'updating':
      return t('shared.update.updating');
    case 'queued':
    case 'inconclusive':
      return t('shared.update.reviewAction');
    case 'success':
      return t('shared.update.completed');
    case 'error':
      return t('shared.update.failed');
    default:
      return t('shared.update.update');
  }
}

export function getUpdateButtonTooltip(options: {
  state: UpdateState;
  updateStatus?: DockerContainerUpdateStatus;
  storeState?: ContainerUpdateButtonStoreState;
  errorMessage?: string;
  now?: number;
}): string {
  const now = options.now ?? Date.now();

  switch (options.state) {
    case 'queued':
      return t('shared.update.tipQueued');
    case 'inconclusive':
      return t('shared.update.tipInconclusive');
    case 'updating': {
      const elapsed = options.storeState
        ? Math.round((now - options.storeState.startedAt) / 1000)
        : 0;
      const step = options.storeState?.message || t('alerts.overview.action.processing');
      if (elapsed > 60) {
        return `${step} (${Math.floor(elapsed / 60)}m ${elapsed % 60}s)`;
      }
      return `${step} (${elapsed}s)`;
    }
    case 'success':
      return t('shared.update.tipSuccess');
    case 'error':
      return t('shared.update.tipFailed', {
        error:
          options.storeState?.message || options.errorMessage || t('shared.common.unknownError'),
      });
    default:
      if (!options.updateStatus) return t('shared.update.updateContainer');

      const current = getDigestPreview(options.updateStatus.currentDigest, 12);
      const latest = getDigestPreview(options.updateStatus.latestDigest, 12);
      return `${t('shared.update.clickToReview')}\n${t('shared.update.digestPair', { current, latest })}`;
  }
}

/**
 * Pick the user-facing message for a failed update plan request.
 *
 * Availability refusals carry the actionable explanation (agent disconnected,
 * agent too old, stale inventory) in the API error's details.reason; the
 * top-level message is just "Action execution is unavailable".
 */
export function getUpdatePlanErrorMessage(error: unknown): string {
  const apiError = error as (Error & { details?: Record<string, string> }) | null;
  return (
    apiError?.details?.reason?.trim() || apiError?.message?.trim() || t('shared.update.planFailed')
  );
}
