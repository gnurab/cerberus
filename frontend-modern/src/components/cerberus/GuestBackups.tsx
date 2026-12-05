import { For, Show, createSignal, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { getActiveLocale, t } from '@/i18n';

import { sizeText } from './ExtrasSections';
import { Field, INPUT, Modal, call, errorText } from './manageUi';

/* Snapshots and backups of one guest: create, roll back, restore, delete. */

interface GuestRef {
  vmid: number;
  type: 'qemu' | 'lxc';
  name?: string;
  status: string;
}

interface Snapshot {
  name: string;
  description?: string;
  snaptime?: number;
}

interface Backup {
  volid: string;
  size?: number;
  ctime?: number;
  notes?: string;
  protected?: number;
}

/** Runs one action through the section's task tracking (waits for the Proxmox task). */
type Runner = (label: string, path: string, body: unknown, vmid?: number) => Promise<void>;

const when = (unix?: number) =>
  unix
    ? new Intl.DateTimeFormat(getActiveLocale() === 'de' ? 'de-DE' : getActiveLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(unix * 1000))
    : '–';

export const GuestBackups: Component<{ guest: GuestRef; run: Runner; onClose: () => void }> = (props) => {
  const [supported, setSupported] = createSignal<boolean | null>(null);
  const [snapshots, setSnapshots] = createSignal<Snapshot[]>([]);
  const [backups, setBackups] = createSignal<Backup[]>([]);
  const [storages, setStorages] = createSignal<string[]>([]);
  const [storage, setStorage] = createSignal('');
  const [snapName, setSnapName] = createSignal('');
  const [snapNote, setSnapNote] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [restore, setRestore] = createSignal<Backup | null>(null);
  const [confirm, setConfirm] = createSignal('');
  const [armed, setArmed] = createSignal(''); // "kind:name" of the destructive action waiting for a second click

  const ref = () => ({ kind: props.guest.type, vmid: props.guest.vmid });
  const guestName = () => props.guest.name || String(props.guest.vmid);
  const stopped = () => props.guest.status === 'stopped';

  const load = async () => {
    try {
      const s = await call<{ supported: boolean; snapshots: Snapshot[] }>(
        `guest/snapshots?kind=${props.guest.type}&vmid=${props.guest.vmid}`,
      );
      setSupported(s.supported);
      setSnapshots((s.snapshots ?? []).filter((x) => x.name !== 'current').sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0)));
      const b = await call<{ storages: string[]; backups: Backup[] }>(`guest/backups?vmid=${props.guest.vmid}`);
      setStorages(b.storages ?? []);
      if (!storage()) setStorage(b.storages?.[0] ?? '');
      setBackups((b.backups ?? []).sort((x, y) => (y.ctime ?? 0) - (x.ctime ?? 0)));
    } catch (e) {
      setError(errorText(e));
    }
  };
  onMount(() => void load());

  const act = async (label: string, path: string, body: unknown) => {
    setError('');
    setArmed('');
    setBusy(true);
    try {
      await props.run(label, path, body, props.guest.vmid);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      void load();
    }
  };

  /** Destructive buttons need two clicks: the first one arms them. */
  const twoStep = (key: string, action: () => void) => {
    if (armed() === key) action();
    else setArmed(key);
  };

  const createSnapshot = () =>
    act(`Snapshot ${snapName().trim()}`, 'guest/snapshot/create', { ...ref(), name: snapName().trim(), description: snapNote().trim() }).then(() => {
      setSnapName('');
      setSnapNote('');
    });

  const doRestore = () => {
    const b = restore();
    if (!b) return;
    void act(t('ov.bak.opRestore', { name: guestName() }), 'guest/backup/restore', { ...ref(), volid: b.volid, confirm: confirm() }).then(() => {
      if (!error()) {
        setRestore(null);
        setConfirm('');
      }
    });
  };

  return (
    <Modal title={t('ov.bak.title', { name: guestName() })} onClose={props.onClose} wide>
      <div class="space-y-6">
        <section>
          <h3 class="mb-1 text-sm font-semibold text-base-content">Snapshots</h3>
          <p class="mb-3 text-xs text-muted">
            {t('ov.bak.snapshotsIntro')}
          </p>
          <Show
            when={supported() !== false}
            fallback={
              <p class="rounded-md border border-border bg-surface-hover px-3 py-2 text-sm text-muted">
                {t('ov.bak.noSnapshotsPossible')}
              </p>
            }
          >
            <div class="grid gap-2 sm:grid-cols-[12rem_1fr_auto]">
              <input class={INPUT} placeholder={t('ov.bak.phSnapName')} value={snapName()} onInput={(e) => setSnapName(e.currentTarget.value)} />
              <input class={INPUT} placeholder={t('ov.bak.phNote')} value={snapNote()} onInput={(e) => setSnapNote(e.currentTarget.value)} />
              <Button variant="primary" size="sm" disabled={busy() || !snapName().trim()} onClick={() => void createSnapshot()}>
                {t('ov.bak.createSnapshot')}
              </Button>
            </div>
            <div class="mt-2 divide-y divide-border rounded-md border border-border">
              <For each={snapshots()} fallback={<p class="px-3 py-3 text-sm text-muted">{t('ov.bak.noSnapshots')}</p>}>
                {(s) => (
                  <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div class="min-w-0">
                      <div class="text-sm font-medium text-base-content">{s.name}</div>
                      <div class="truncate text-xs text-muted">
                        {when(s.snaptime)}
                        <Show when={s.description}> · {s.description}</Show>
                      </div>
                    </div>
                    <div class="flex gap-1.5">
                      <Button
                        variant={armed() === `rb:${s.name}` ? 'warningSolid' : 'secondary'}
                        size="xs"
                        disabled={busy()}
                        onClick={() => twoStep(`rb:${s.name}`, () => void act(t('ov.bak.opRollback', { name: s.name }), 'guest/snapshot/rollback', { ...ref(), name: s.name }))}
                      >
                        {armed() === `rb:${s.name}` ? t('ov.bak.reallyRollback') : t('ov.bak.rollback')}
                      </Button>
                      <Button
                        variant={armed() === `sd:${s.name}` ? 'danger' : 'dangerGhost'}
                        size="xs"
                        disabled={busy()}
                        onClick={() => twoStep(`sd:${s.name}`, () => void act(t('ov.bak.opDeleteSnapshot', { name: s.name }), 'guest/snapshot/delete', { ...ref(), name: s.name }))}
                      >
                        {armed() === `sd:${s.name}` ? t('ov.bak.reallyDelete') : t('ov.delete')}
                      </Button>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </section>

        <section>
          <h3 class="mb-1 text-sm font-semibold text-base-content">{t('ov.backups')}</h3>
          <p class="mb-3 text-xs text-muted">
            {t('ov.bak.backupsIntro')}
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <Show when={storages().length > 1}>
              <select class={`${INPUT} w-auto`} value={storage()} onChange={(e) => setStorage(e.currentTarget.value)} aria-label={t('ov.bak.storage')}>
                <For each={storages()}>{(s) => <option value={s}>{s}</option>}</For>
              </select>
            </Show>
            <Button
              variant="primary"
              size="sm"
              disabled={busy() || !storage()}
              onClick={() => void act(t('ov.bak.opBackup', { name: guestName() }), 'guest/backup/create', { vmid: props.guest.vmid, storage: storage(), mode: 'snapshot' })}
            >
              {t('ov.bak.backupNow')}
            </Button>
            <Show when={storages().length === 0 && supported() !== null}>
              <span class="text-sm text-amber-300">{t('ov.bak.noBackupStorage')}</span>
            </Show>
          </div>
          <div class="mt-2 divide-y divide-border rounded-md border border-border">
            <For each={backups()} fallback={<p class="px-3 py-3 text-sm text-muted">{t('ov.bak.noBackups')}</p>}>
              {(b) => (
                <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div class="min-w-0">
                    <div class="text-sm font-medium text-base-content">
                      {when(b.ctime)} <span class="font-normal text-muted">· {sizeText(b.size)}</span>
                    </div>
                    <div class="truncate font-mono text-xs text-muted" title={b.volid}>
                      {b.volid.split('/').pop()}
                    </div>
                  </div>
                  <div class="flex gap-1.5">
                    <Button variant="secondary" size="xs" disabled={busy()} onClick={() => { setRestore(b); setConfirm(''); setError(''); }}>
                      {t('ov.bak.restore')}
                    </Button>
                    <Button
                      variant={armed() === `bd:${b.volid}` ? 'danger' : 'dangerGhost'}
                      size="xs"
                      disabled={busy() || Boolean(b.protected)}
                      onClick={() => twoStep(`bd:${b.volid}`, () => void act(t('ov.bak.opDeleteBackup'), 'guest/backup/delete', { vmid: props.guest.vmid, volid: b.volid }))}
                    >
                      {armed() === `bd:${b.volid}` ? t('ov.bak.reallyDelete') : t('ov.delete')}
                    </Button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </section>

        <Show when={restore()}>
          {(b) => (
            <section class="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
              <h3 class="text-sm font-semibold text-base-content">{t('ov.bak.restoreFrom', { date: when(b().ctime) })}</h3>
              <p class="mt-1 text-sm text-base-content">
                {t('ov.bak.restoreWarnPre')} <strong>{guestName()}</strong> {t('ov.bak.restoreWarnPost')}
              </p>
              <Show when={!stopped()}>
                <p class="mt-2 text-sm text-amber-300">{t('ov.guestStillRunning')}</p>
              </Show>
              <div class="mt-3">
                <Field label={t('ov.confirmName', { name: guestName() })}>
                  <input class={INPUT} value={confirm()} onInput={(e) => setConfirm(e.currentTarget.value)} autocomplete="off" />
                </Field>
              </div>
              <div class="mt-3 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setRestore(null)}>
                  {t('ov.cancel')}
                </Button>
                <Button variant="danger" size="sm" disabled={busy() || !stopped() || confirm().trim() !== guestName()} onClick={doRestore}>
                  {busy() ? t('ov.pleaseWait') : t('ov.bak.restoreNow')}
                </Button>
              </div>
            </section>
          )}
        </Show>

        <Show when={busy()}>
          <p class="text-sm text-muted">{t('ov.bak.inProgress')}</p>
        </Show>
        <Show when={error()}>
          <p class="text-sm text-red-400">{error()}</p>
        </Show>
      </div>
    </Modal>
  );
};
