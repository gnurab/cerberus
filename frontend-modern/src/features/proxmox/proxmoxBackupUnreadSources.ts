import type {
  ProtectionPosture,
  ProtectionProviderState,
  ProtectionUnreadScope,
  RecoveryPlatform,
} from '@/types/recovery';
import { t } from '@/i18n';

// The server names what each provider's latest backup read could not reach.
// Every guest on that connection carries the same list, so collapse it to one
// page-level line: the operator fixes the storage, not each guest.

const scopeLabel = (scope: ProtectionUnreadScope): string => {
  const node = scope.node?.trim() ?? '';
  const storage = scope.storage?.trim() ?? '';
  const namespace = scope.namespace?.trim() ?? '';
  switch (scope.kind) {
    case 'node':
      return node ? t('proxunr.storageListOnNode', { node }) : '';
    case 'storage':
      if (!storage) return '';
      return node ? t('proxunr.storageOnNode', { storage, node }) : storage;
    case 'datastore':
      return storage ? t('proxunr.namespaceListOfDatastore', { storage }) : '';
    case 'namespace':
      if (!storage) return '';
      return namespace
        ? t('proxunr.namespaceOnDatastore', { namespace, storage })
        : t('proxunr.rootNamespaceOfDatastore', { storage });
    default:
      return '';
  }
};

export interface UnreadBackupSource {
  label: string;
  provider: RecoveryPlatform;
  accessDenied: boolean;
}

// Only collection observations are known to use a configured connection name.
// A retained point's scope may instead be a datastore or another native ID.
const readerLabel = ({ provider, source }: ProtectionProviderState, scope: string) => {
  if (!scope) return undefined;
  if (provider === 'proxmox-pve' && source === 'pve-backup-enumeration') {
    return t('proxunr.pveConnection', { scope });
  }
  if (provider === 'proxmox-pbs' && source === 'pbs-backup-enumeration') {
    return t('proxunr.pbsConnection', { scope });
  }
  return undefined;
};

export const collectUnreadBackupSources = (
  postures: Iterable<ProtectionPosture>,
): UnreadBackupSource[] => {
  const byKey = new Map<string, UnreadBackupSource & { reader?: string }>();
  const readers = new Set<string>();
  for (const posture of postures) {
    for (const provider of posture.providerStates) {
      const connection = provider.scope?.trim() ?? '';
      const reader = readerLabel(provider, connection);
      // A readable sibling can share the same node, datastore or namespace
      // name. Consider it before skipping complete history.
      if (reader) readers.add(reader);
      if (provider.historyCompleteness === 'complete') continue;
      for (const scope of provider.unreadScopes ?? []) {
        const label = scopeLabel(scope);
        if (!label) continue;
        const key = `${provider.provider}\u0000${connection}\u0000${label}`;
        const existing = byKey.get(key);
        byKey.set(key, {
          label,
          reader: reader ?? existing?.reader,
          provider: provider.provider,
          accessDenied: Boolean(scope.accessDenied) || Boolean(existing?.accessDenied),
        });
      }
    }
  }
  return [...byKey.values()]
    .map(({ label, reader, provider, accessDenied }) => ({
      label: reader && (readers.size > 1 || accessDenied) ? `${label} (${reader})` : label,
      provider,
      accessDenied,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

const NAMED = 3;

const reachabilityCheck = (sources: readonly UnreadBackupSource[]): string => {
  if (sources.every(({ provider }) => provider === 'proxmox-pbs')) {
    return t('proxunr.reachPbs');
  }
  if (sources.every(({ provider }) => provider === 'proxmox-pve')) {
    return t('proxunr.reachPve');
  }
  return t('proxunr.reachMixed');
};

export const describeUnreadBackupSources = (
  sources: readonly UnreadBackupSource[],
): string | null => {
  if (sources.length === 0) return null;
  // A read without an explicit denial does not tell us why it failed. Keep
  // known refusals distinct and give the reachability check for the rest.
  const notDenied = sources.filter((source) => !source.accessDenied);
  const denied = notDenied.length === 0;
  const mixed = !denied && notDenied.length < sources.length;
  const names = sources
    .slice(0, NAMED)
    .map(({ label, accessDenied }) =>
      mixed && accessDenied ? t('proxunr.accessDenied', { label }) : label,
    );
  if (sources.length > NAMED) {
    const omitted = sources.slice(NAMED);
    const omittedDenied = mixed ? omitted.filter((source) => source.accessDenied).length : 0;
    names.push(
      omittedDenied
        ? t('proxunr.moreWithDenied', { count: omitted.length, denied: omittedDenied })
        : t('proxunr.morePlain', { count: omitted.length }),
    );
  }
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} ${t('proxstale.andWord')} ${names[names.length - 1]}`;
  const actions = [];
  if (denied || mixed) {
    actions.push(t('proxunr.checkToken'));
  }
  if (!denied) {
    actions.push(
      mixed
        ? t('proxunr.checkReachMixed', { reachability: reachabilityCheck(notDenied) })
        : t('proxunr.checkReach', { reachability: reachabilityCheck(notDenied) }),
    );
  }
  const sentence = denied
    ? t('proxunr.noPermission', { list })
    : t('proxunr.cannotRead', { list });
  return `${sentence} ${actions.join(' ')}`;
};
