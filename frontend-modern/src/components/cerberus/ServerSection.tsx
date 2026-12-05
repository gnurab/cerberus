import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';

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

const TASK_NAMES: Record<string, string> = {
  vzdump: 'Sicherung',
  vzrestore: 'Container wiederhergestellt',
  qmrestore: 'VM wiederhergestellt',
  vzcreate: 'Container erstellt',
  vzdestroy: 'Container gelöscht',
  vzstart: 'Container gestartet',
  vzstop: 'Container gestoppt',
  vzshutdown: 'Container heruntergefahren',
  vzreboot: 'Container neu gestartet',
  qmcreate: 'VM erstellt',
  qmdestroy: 'VM gelöscht',
  qmstart: 'VM gestartet',
  qmstop: 'VM gestoppt',
  qmshutdown: 'VM heruntergefahren',
  qmreboot: 'VM neu gestartet',
  qmsnapshot: 'Snapshot erstellt',
  qmrollback: 'Snapshot zurückgesetzt',
  qmdelsnapshot: 'Snapshot gelöscht',
  vzsnapshot: 'Snapshot erstellt',
  vzrollback: 'Snapshot zurückgesetzt',
  vzdelsnapshot: 'Snapshot gelöscht',
  vncproxy: 'Konsole geöffnet',
  resize: 'Platte vergrößert',
  download: 'Download',
  imgdel: 'Datei gelöscht',
  aptupdate: 'Updates gesucht',
  startall: 'Gäste beim Start hochgefahren',
  stopall: 'Gäste gestoppt',
};

const NET_TYPES: Record<string, string> = { bridge: 'Bridge', eth: 'Netzwerkkarte', bond: 'Bündel', vlan: 'VLAN', unknown: 'Sonstige' };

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
          ? 'Der Server startet neu. Cerberus ist in ein bis zwei Minuten wieder erreichbar.'
          : 'Der Server fährt herunter. Einschalten geht nur über den Kundenbereich des Hosters.',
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
            ? `${info()?.node} · ${updates() === 0 ? 'System aktuell' : `${updates()} Updates verfügbar`}`
            : loadError() || undefined
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => { setPower('reboot'); setConfirm(''); }}>
              Neu starten
            </Button>
            <Button variant="dangerOutline" size="sm" onClick={() => { setPower('shutdown'); setConfirm(''); }}>
              Herunterfahren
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
              <Chip ok={s().firewall} label={s().firewall ? 'Firewall aktiv' : 'Firewall aus'} />
              <Chip ok={s().twoFactor} label={s().twoFactor ? 'Zwei-Faktor aktiv' : 'Zwei-Faktor aus'} />
              <Chip ok={!s().sshPassword} label={s().sshPassword ? 'SSH nimmt Passwörter an' : 'SSH nur mit Schlüssel'} />
              <Chip ok={s().fail2ban} label={s().fail2ban ? `Fail2ban aktiv · ${s().banned} gesperrt` : 'Fail2ban aus'} />
            </div>
          )}
        </Show>

        <div class="grid gap-0 xl:grid-cols-2 xl:divide-x xl:divide-border">
          <div>
            <h3 class="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Netzwerk</h3>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead class="text-xs uppercase tracking-wide text-muted">
                  <tr class="border-b border-border">
                    <th class={HEAD}>Schnittstelle</th>
                    <th class={HEAD}>Adresse</th>
                    <th class={HEAD}>Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <For each={ifaces()} fallback={<tr><td colSpan={3} class="px-4 py-4 text-muted">{info() ? 'Keine Daten.' : 'Wird geladen …'}</td></tr>}>
                    {(n) => (
                      <tr>
                        <td class="px-4 py-2">
                          <span class="font-medium text-base-content">{n.iface}</span>
                          <span class="ml-2 text-xs text-muted">{NET_TYPES[n.type] ?? n.type}</span>
                        </td>
                        <td class="px-4 py-2 font-mono text-xs text-muted">{n.cidr ?? n.address ?? '–'}</td>
                        <td class="px-4 py-2">
                          <span class="inline-flex items-center gap-2 text-xs text-base-content">
                            <span class={`h-2 w-2 rounded-full ${n.active ? 'bg-emerald-500' : 'bg-slate-500'}`} />
                            {n.active ? 'aktiv' : 'inaktiv'}
                          </span>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <h3 class="px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-muted">Weiterleitungen von außen</h3>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <tbody class="divide-y divide-border">
                  <For each={forwards()} fallback={<tr><td class="px-4 py-4 text-muted">{props.extras ? 'Keine eingerichtet.' : 'Wird geladen …'}</td></tr>}>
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
              Netzwerk und Weiterleitungen werden hier nur angezeigt. Änderungen daran können den Server von außen
              unerreichbar machen und laufen deshalb weiter über die Konfiguration auf dem Server.
            </p>
          </div>

          <div class="border-t border-border xl:border-t-0">
            <h3 class="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Letzte Vorgänge</h3>
            <ul class="divide-y divide-border">
              <For each={tasks()} fallback={<li class="px-4 py-4 text-sm text-muted">{info() ? 'Noch keine Vorgänge.' : 'Wird geladen …'}</li>}>
                {(t) => {
                  const ok = () => !t.status || t.status === 'OK';
                  return (
                    <li class="flex items-center justify-between gap-3 px-4 py-2">
                      <div class="min-w-0">
                        <div class="truncate text-sm text-base-content">
                          {TASK_NAMES[t.type] ?? t.type}
                          <Show when={t.id}>
                            <span class="ml-2 text-xs text-muted">{t.id}</span>
                          </Show>
                        </div>
                        <Show when={!ok()}>
                          <div class="truncate text-xs text-red-400" title={t.status}>{t.status}</div>
                        </Show>
                      </div>
                      <div class="flex shrink-0 items-center gap-2 text-xs text-muted">
                        {agoText(t.starttime)}
                        <span class={`h-2 w-2 rounded-full ${!t.endtime ? 'animate-pulse bg-amber-500' : ok() ? 'bg-emerald-500' : 'bg-red-500'}`} />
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
          <Modal title={action() === 'reboot' ? 'Server neu starten' : 'Server herunterfahren'} onClose={() => setPower(null)}>
            <p class="text-sm text-base-content">
              {action() === 'reboot'
                ? 'Alle VMs, Container und Webseiten sind für ein bis zwei Minuten nicht erreichbar.'
                : 'Alle VMs, Container und Webseiten gehen aus. Wieder einschalten lässt sich der Server nur im Kundenbereich des Hosters.'}
            </p>
            <div class="mt-4">
              <Field label={`Zur Bestätigung den Servernamen eingeben: ${info()?.node ?? ''}`}>
                <input class={INPUT} value={confirm()} onInput={(e) => setConfirm(e.currentTarget.value)} autocomplete="off" />
              </Field>
            </div>
            <Show when={message()}>
              <p class="mt-3 text-sm text-red-400">{message()}</p>
            </Show>
            <div class="mt-5 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPower(null)}>
                Abbrechen
              </Button>
              <Button variant="danger" size="sm" disabled={busy() || confirm().trim() !== info()?.node} onClick={() => void doPower()}>
                {action() === 'reboot' ? 'Jetzt neu starten' : 'Jetzt herunterfahren'}
              </Button>
            </div>
          </Modal>
        )}
      </Show>
    </>
  );
};
