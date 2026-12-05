import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { t, type I18nMessageKey } from '@/i18n';

import { agoText, type Extras } from './ExtrasSections';
import { Field, INPUT, Modal, SectionCard, call, errorText } from './manageUi';

/* The host itself: network, port forwards, protection, recent tasks, power. */

interface NetIface {
  iface: string;
  type: string;
  active?: number;
  cidr?: string;
  address?: string;
  gateway?: string;
  bridge_ports?: string;
  comments?: string;
}

interface Task {
  upid: string;
  type: string;
  id?: string;
  user?: string;
  starttime?: number;
  endtime?: number;
  status?: string;
}

interface HostInfo {
  node: string;
  network?: NetIface[];
  updates?: unknown[];
  tasks?: Task[];
}

const TASK_NAME_KEYS: Record<string, I18nMessageKey> = {
  vzdump: 'ov.srv.task.vzdump',
  vzrestore: 'ov.srv.task.vzrestore',
  qmrestore: 'ov.srv.task.qmrestore',
  vzcreate: 'ov.srv.task.vzcreate',
  vzdestroy: 'ov.srv.task.vzdestroy',
  vzstart: 'ov.srv.task.vzstart',
  vzstop: 'ov.srv.task.vzstop',
  vzshutdown: 'ov.srv.task.vzshutdown',
  vzreboot: 'ov.srv.task.vzreboot',
  qmcreate: 'ov.srv.task.qmcreate',
  qmdestroy: 'ov.srv.task.qmdestroy',
  qmstart: 'ov.srv.task.qmstart',
  qmstop: 'ov.srv.task.qmstop',
  qmshutdown: 'ov.srv.task.qmshutdown',
  qmreboot: 'ov.srv.task.qmreboot',
  qmsnapshot: 'ov.srv.task.snapshot',
  qmrollback: 'ov.srv.task.rollback',
  qmdelsnapshot: 'ov.srv.task.delsnapshot',
  vzsnapshot: 'ov.srv.task.snapshot',
  vzrollback: 'ov.srv.task.rollback',
  vzdelsnapshot: 'ov.srv.task.delsnapshot',
  vncproxy: 'ov.srv.task.vncproxy',
  resize: 'ov.srv.task.resize',
  download: 'ov.srv.task.download',
  imgdel: 'ov.srv.task.imgdel',
  aptupdate: 'ov.srv.task.aptupdate',
  startall: 'ov.srv.task.startall',
  stopall: 'ov.srv.task.stopall',
};

const NET_TYPE_KEYS: Record<string, I18nMessageKey> = {
  bridge: 'ov.srv.netBridge',
  eth: 'ov.srv.netEth',
  bond: 'ov.srv.netBond',
  vlan: 'ov.srv.netVlan',
  unknown: 'ov.srv.netOther',
};

const HEAD = 'whitespace-nowrap px-4 py-2 font-medium';

export const ServerSection: Component<{ extras: Extras | null }> = (props) => {
  const [info, setInfo] = createSignal<HostInfo | null>(null);
  const [loadError, setLoadError] = createSignal('');
  const [power, setPower] = createSignal<'reboot' | 'shutdown' | null>(null);
  const [confirm, setConfirm] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal('');

  const load = async () => {
    try {
      setInfo(await call<HostInfo>('host/info'));
      setLoadError('');
    } catch (error) {
      setLoadError(errorText(error));
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void load();
    timer = setInterval(() => void load(), 20000);
  });
  onCleanup(() => timer && clearInterval(timer));

  const ifaces = createMemo(() =>
    (info()?.network ?? [])
      .filter((n) => n.type === 'bridge' || n.type === 'eth' || n.type === 'bond' || n.type === 'vlan')
      .sort((a, b) => a.iface.localeCompare(b.iface)),
  );
  const tasks = createMemo(() => (info()?.tasks ?? []).filter((t) => t.type !== 'vncproxy').slice(0, 8));
  const updates = () => info()?.updates?.length ?? 0;
  const security = () => props.extras?.security;
  const forwards = () => props.extras?.forwards ?? [];

  const doPower = async () => {
    const action = power();
    if (!action) return;
    setBusy(true);
    setMessage('');
    try {
      await call('host/power', { action, confirm: confirm() });
      setPower(null);
      setMessage(
        action === 'reboot'
          ? t('ov.srv.rebootMsg')
          : t('ov.srv.shutdownMsg'),
      );
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const Chip: Component<{ ok: boolean; label: string }> = (chip) => (
    <span
      class={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
        chip.ok ? 'border-emerald-500/30 text-emerald-300' : 'border-amber-500/40 text-amber-300'
      }`}
    >
      <span class={`h-1.5 w-1.5 rounded-full ${chip.ok ? 'bg-emerald-500' : 'bg-amber-500'}`} />
      {chip.label}
    </span>
  );

  return (
    <>
      <SectionCard
        title="Server"
        summary={
          info()
            ? `${info()?.node} · ${updates() === 0 ? t('ov.srv.upToDate') : t('ov.srv.updatesAvailable', { count: updates() })}`
            : loadError() || undefined
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => { setPower('reboot'); setConfirm(''); }}>
              {t('ov.restart')}
            </Button>
            <Button variant="dangerOutline" size="sm" onClick={() => { setPower('shutdown'); setConfirm(''); }}>
              {t('ov.shutdown')}
            </Button>
          </>
        }
      >
        <Show when={message()}>
          <p class="border-b border-border px-4 py-2 text-sm text-amber-300">{message()}</p>
        </Show>

        <Show when={security()}>
          {(s) => (
            <div class="flex flex-wrap gap-2 border-b border-border px-4 py-3">
              <Chip ok={s().firewall} label={s().firewall ? t('ov.srv.firewallOn') : t('ov.srv.firewallOff')} />
              <Chip ok={s().twoFactor} label={s().twoFactor ? t('ov.srv.twoFactorOn') : t('ov.srv.twoFactorOff')} />
              <Chip ok={!s().sshPassword} label={s().sshPassword ? t('ov.srv.sshPasswords') : t('ov.srv.sshKeysOnly')} />
              <Chip ok={s().fail2ban} label={s().fail2ban ? t('ov.srv.fail2banOn', { count: s().banned }) : t('ov.srv.fail2banOff')} />
            </div>
          )}
        </Show>

        <div class="grid gap-0 xl:grid-cols-2 xl:divide-x xl:divide-border">
          <div>
            <h3 class="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">{t('ov.network')}</h3>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead class="text-xs uppercase tracking-wide text-muted">
                  <tr class="border-b border-border">
                    <th class={HEAD}>{t('ov.srv.iface')}</th>
                    <th class={HEAD}>{t('ov.srv.address')}</th>
                    <th class={HEAD}>Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <For each={ifaces()} fallback={<tr><td colSpan={3} class="px-4 py-4 text-muted">{info() ? t('ov.srv.noData') : t('ov.loading')}</td></tr>}>
                    {(n) => (
                      <tr>
                        <td class="px-4 py-2">
                          <span class="font-medium text-base-content">{n.iface}</span>
                          <span class="ml-2 text-xs text-muted">{NET_TYPE_KEYS[n.type] ? t(NET_TYPE_KEYS[n.type]) : n.type}</span>
                        </td>
                        <td class="px-4 py-2 font-mono text-xs text-muted">{n.cidr ?? n.address ?? '–'}</td>
                        <td class="px-4 py-2">
                          <span class="inline-flex items-center gap-2 text-xs text-base-content">
                            <span class={`h-2 w-2 rounded-full ${n.active ? 'bg-emerald-500' : 'bg-slate-500'}`} />
                            {n.active ? t('ov.srv.active') : t('ov.srv.inactive')}
                          </span>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <h3 class="px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-muted">{t('ov.srv.forwards')}</h3>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <tbody class="divide-y divide-border">
                  <For each={forwards()} fallback={<tr><td class="px-4 py-4 text-muted">{props.extras ? t('ov.srv.noneConfigured') : t('ov.loading')}</td></tr>}>
                    {(f) => (
                      <tr>
                        <td class="whitespace-nowrap px-4 py-2 font-mono text-xs text-base-content">Port {f.port}</td>
                        <td class="px-4 py-2 text-xs text-muted">→</td>
                        <td class="px-4 py-2 text-sm text-base-content">
                          {f.guest || f.ip}
                          <span class="ml-2 font-mono text-xs text-muted">:{f.targetPort}</span>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
            <p class="px-4 pb-3 pt-2 text-xs text-muted">
              {t('ov.srv.readOnlyHint')}
            </p>
          </div>

          <div class="border-t border-border xl:border-t-0">
            <h3 class="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">{t('ov.srv.recentTasks')}</h3>
            <ul class="divide-y divide-border">
              <For each={tasks()} fallback={<li class="px-4 py-4 text-sm text-muted">{info() ? t('ov.srv.noTasks') : t('ov.loading')}</li>}>
                {(task) => {
                  const ok = () => !task.status || task.status === 'OK';
                  return (
                    <li class="flex items-center justify-between gap-3 px-4 py-2">
                      <div class="min-w-0">
                        <div class="truncate text-sm text-base-content">
                          {TASK_NAME_KEYS[task.type] ? t(TASK_NAME_KEYS[task.type]) : task.type}
                          <Show when={task.id}>
                            <span class="ml-2 text-xs text-muted">{task.id}</span>
                          </Show>
                        </div>
                        <Show when={!ok()}>
                          <div class="truncate text-xs text-red-400" title={task.status}>{task.status}</div>
                        </Show>
                      </div>
                      <div class="flex shrink-0 items-center gap-2 text-xs text-muted">
                        {agoText(task.starttime)}
                        <span class={`h-2 w-2 rounded-full ${!task.endtime ? 'animate-pulse bg-amber-500' : ok() ? 'bg-emerald-500' : 'bg-red-500'}`} />
                      </div>
                    </li>
                  );
                }}
              </For>
            </ul>
          </div>
        </div>
      </SectionCard>

      <Show when={power()}>
        {(action) => (
          <Modal title={action() === 'reboot' ? t('ov.srv.rebootTitle') : t('ov.srv.shutdownTitle')} onClose={() => setPower(null)}>
            <p class="text-sm text-base-content">
              {action() === 'reboot'
                ? t('ov.srv.rebootWarn')
                : t('ov.srv.shutdownWarn')}
            </p>
            <div class="mt-4">
              <Field label={t('ov.srv.confirmServerName', { name: info()?.node ?? '' })}>
                <input class={INPUT} value={confirm()} onInput={(e) => setConfirm(e.currentTarget.value)} autocomplete="off" />
              </Field>
            </div>
            <Show when={message()}>
              <p class="mt-3 text-sm text-red-400">{message()}</p>
            </Show>
            <div class="mt-5 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPower(null)}>
                {t('ov.cancel')}
              </Button>
              <Button variant="danger" size="sm" disabled={busy() || confirm().trim() !== info()?.node} onClick={() => void doPower()}>
                {action() === 'reboot' ? t('ov.srv.rebootNow') : t('ov.srv.shutdownNow')}
              </Button>
            </div>
          </Modal>
        )}
      </Show>
    </>
  );
};
