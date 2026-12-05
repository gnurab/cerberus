import type { ProtectionPosturePolicy } from '@/types/recovery';
import type { WorkloadCoverageRow } from './proxmoxBackupRecoveryModel';
import { formatPostureWindow } from './proxmoxBackupsTablePresentation';
import { t } from '@/i18n';

// The Backups page answers "is everything backed up?" with one sentence, then
// lists what is not, grouped by the server's posture reason so 700 guests with
// overdue verification read as one line instead of 700 amber rows.

export type BackupVerdictTone = 'protected' | 'attention' | 'unprotected' | 'unknown' | 'checking';
export type BackupExceptionTone = 'attention' | 'unprotected' | 'unknown';

export interface BackupExceptionGroup {
  /** The posture reason, or the bare state when the assessment named none. */
  key: string;
  label: string;
  tone: BackupExceptionTone;
  rows: WorkloadCoverageRow[];
}

export interface BackupVerdict {
  headline: string;
  tone: BackupVerdictTone;
  rated: number;
  protected: number;
  checking: number;
  notEvaluated: number;
  exceptions: BackupExceptionGroup[];
}

// Short, plain words: on a phone the label shares one line with its count.
const reasonLabel = (reason: string, policy: ProtectionPosturePolicy | null): string | null => {
  switch (reason) {
    case 'source-failed':
      return t('proxbakv.lastBackupFailed');
    case 'backup-future-dated':
      return t('proxbakv.backupFutureDated');
    case 'stale': {
      const seconds = policy?.freshnessWindowSeconds ?? 0;
      return Number.isFinite(seconds) && seconds > 0
        ? t('proxbakv.noBackupInWindow', { window: formatPostureWindow(seconds) })
        : t('proxbakv.backupOverdue');
    }
    case 'verification-future-dated':
      return t('proxbakv.verificationFutureDated');
    case 'verification-overdue':
      return t('proxbakv.notVerifiedRecently');
    case 'history-partial':
      return t('proxbakv.historyPartlyUnreadable');
    case 'history-unreadable':
      return t('proxbakv.historyUnreadable');
    case 'no-history':
      return t('proxbakv.backupStatusUnknown');
    case 'snapshots-only':
      return t('proxbakv.onlyGuestSnapshots');
    case 'no-backup':
      return t('proxbakv.noSuccessfulBackup');
    default:
      return null;
  }
};

const stateFallbackLabel = (tone: BackupExceptionTone): string =>
  tone === 'attention'
    ? t('proxbakv.needsAttention')
    : tone === 'unprotected'
      ? t('proxbakv.notProtected')
      : t('proxbakv.statusUnknown');

// Each server reason belongs to exactly one state. A reason this build does
// not know, or an assessment stored before reasons existed, falls back to a
// group per state rather than being dropped or guessed.
export const backupExceptionGroupKey = (row: WorkloadCoverageRow): string | null => {
  if (row.posture !== 'attention' && row.posture !== 'unprotected' && row.posture !== 'unknown') {
    return null;
  }
  const reason = row.protectionPosture?.reason;
  return reason && reasonLabel(reason, null) ? reason : row.posture;
};

// A phone row has room for a word or two. The full reason stays in the row's
// title and expansion, and Backup health names it in full.
const compactReasonLabelFor = (key: string): string | null => {
  switch (key) {
    case 'source-failed':
      return t('proxbakv.compactFailed');
    case 'backup-future-dated':
      return t('proxbakv.compactBadDate');
    case 'stale':
      return t('proxbakv.compactOverdue');
    case 'verification-future-dated':
      return t('proxbakv.compactBadDate');
    case 'verification-overdue':
      return t('proxbakv.compactVerifyLate');
    case 'history-partial':
      return t('proxbakv.compactPartial');
    case 'history-unreadable':
      return t('proxbakv.compactCantRead');
    case 'no-history':
      return t('proxbakv.compactUnknown');
    case 'snapshots-only':
      return t('proxbakv.compactSnapshots');
    case 'no-backup':
      return t('proxbakv.compactNoBackup');
    default:
      return null;
  }
};

export const compactBackupReasonLabel = (row: WorkloadCoverageRow): string | null => {
  const key = backupExceptionGroupKey(row);
  return key ? compactReasonLabelFor(key) : null;
};

const TONE_ORDER: Record<BackupExceptionTone, number> = {
  unprotected: 0,
  attention: 1,
  unknown: 2,
};

export function buildBackupVerdict(
  rows: readonly WorkloadCoverageRow[],
  policy: ProtectionPosturePolicy | null,
): BackupVerdict {
  let protectedCount = 0;
  let checking = 0;
  let notEvaluated = 0;
  let hasUnprotected = false;
  let hasAttention = false;
  const groups = new Map<string, BackupExceptionGroup>();
  for (const row of rows) {
    if (row.isOrphaned) continue;
    if (row.posture === 'protected') protectedCount += 1;
    else if (row.posture === 'checking') checking += 1;
    else if (row.posture === 'not-evaluated') notEvaluated += 1;
    const key = backupExceptionGroupKey(row);
    if (!key) continue;
    const tone = row.posture as BackupExceptionTone;
    hasUnprotected ||= tone === 'unprotected';
    hasAttention ||= tone === 'attention';
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        label: reasonLabel(key, policy) ?? stateFallbackLabel(tone),
        tone,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row);
  }

  const exceptions = [...groups.values()].sort(
    (a, b) =>
      TONE_ORDER[a.tone] - TONE_ORDER[b.tone] ||
      b.rows.length - a.rows.length ||
      a.label.localeCompare(b.label),
  );
  for (const group of exceptions) {
    group.rows.sort((a, b) => a.workload.label.localeCompare(b.workload.label));
  }
  const exceptionCount = exceptions.reduce((sum, group) => sum + group.rows.length, 0);
  const rated = protectedCount + exceptionCount;
  const hasUnrated = checking > 0 || notEvaluated > 0;

  let headline: string;
  let tone: BackupVerdictTone;
  if (rated === 0) {
    headline = checking > 0 ? t('proxbakv.checkingBackups') : t('proxbakv.nothingToRate');
    tone = checking > 0 ? 'checking' : 'unknown';
  } else if (exceptionCount === 0 && !hasUnrated) {
    headline =
      rated === 1 ? t('proxbakv.oneOfOneProtected') : t('proxbakv.allProtected', { rated });
    tone = 'protected';
  } else {
    headline = hasUnrated
      ? t('proxbakv.ratedProtectedScoped', { protected: protectedCount, rated })
      : t('proxbakv.ratedProtected', { protected: protectedCount, rated });
    // Pending work qualifies an otherwise healthy subset. It must not
    // downgrade a known exception or turn an unevaluated target into a fault.
    tone = hasUnprotected
      ? 'unprotected'
      : hasAttention
        ? 'attention'
        : exceptionCount === 0 && checking > 0
          ? 'checking'
          : 'unknown';
  }

  return {
    headline,
    tone,
    rated,
    protected: protectedCount,
    checking,
    notEvaluated,
    exceptions,
  };
}
