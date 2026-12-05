import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';

import { agoText, sizeText } from './ExtrasSections';
import { FROM_SM, Field, INPUT, META, Modal, SectionCard, StatusDot, TABLE, TD, TH, THEAD, TROW, call, errorText, type Tone } from './manageUi';

/*
 * GitLab: every container and VM, the host and its configuration are stored
 * in a private GitLab project. Connecting the account and starting uploads
 * happens here; the work is done by the root helper cerberus-gitlab.
 */

interface Version {
  version: string;
  size?: number;
  time?: number;
}

interface Item {
  state: 'never' | 'queued' | 'running' | 'ok' | 'failed';
  name?: string;
  error?: string;
  last?: { version?: string; time?: number; size?: number; parts?: number; files?: number; changed?: number };
  versions?: Version[];
}

interface HelperStatus {
  updated?: number;
  keyPresent?: boolean;
  project?: { path: string; webUrl: string };
  job?: { state: string; current?: string; step?: string; done?: number; total?: number; queue?: string[] };
  items?: Record<string, Item>;
  log?: { t: number; msg: string }[];
}

interface GitLabState {
  connected: boolean;
  pending: number;
  helper?: boolean;
  host?: string;
  username?: string;
  name?: string;
  tokenExpires?: string;
  keep?: number;
  status?: HelperStatus;
}

interface GuestRef {
  vmid: number;
  type: string;
  name?: string;
}

interface Row {
  target: string;
  title: string;
  detail: string;
  item: Item;
}

/** "20261202-233132" → "02.12.2026 23:31" */
const versionText = (v: string) =>
  /^\d{8}-\d{6}$/.test(v) ? `${v.slice(6, 8)}.${v.slice(4, 6)}.${v.slice(0, 4)} ${v.slice(9, 11)}:${v.slice(11, 13)}` : v;

const stepText = (step?: string, done?: number, total?: number) => {
  switch (step) {
    case 'setup':
      return 'Verbindung wird geprüft';
    case 'dump':
      return `Abbild wird erstellt und verschlüsselt${done ? ` · ${sizeText(done)}` : ''}`;
    case 'upload':
      return `wird hochgeladen · ${sizeText(done)} von ${sizeText(total)}`;
    case 'prune':
      return 'alte Sicherungen werden aufgeräumt';
    case 'config':
      return 'Konfiguration wird übertragen';
    case 'fetch':
      return `wird von GitLab geholt${total ? ` · ${sizeText(done)} von ${sizeText(total)}` : ''}`;
    case 'decrypt':
      return 'wird entschlüsselt';
    default:
      return 'läuft';
  }
};

/** What the overview's tab shows about the backups. */
export interface GitLabSummary {
  connected: boolean;
  saved: number;
  total: number;
  failed: number;
  working: boolean;
  /** Unix time of the most recent successful backup, 0 when there is none. */
  lastTime: number;
}

export const GitLabSection: Component<{ guests: GuestRef[]; node?: string; onData?: (summary: GitLabSummary) => void }> = (
  props,
) => {
  const [state, setState] = createSignal<GitLabState | null>(null);
  const [loadError, setLoadError] = createSignal('');
  const [dialog, setDialog] = createSignal<'connect' | 'settings' | null>(null);
  const [token, setToken] = createSignal('');
  const [host, setHost] = createSignal('');
  const [backupNow, setBackupNow] = createSignal(true);
  const [keep, setKeep] = createSignal(2);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [fetchOf, setFetchOf] = createSignal<Row | null>(null);
  const [showLog, setShowLog] = createSignal(false);
  const [armed, setArmed] = createSignal(false);
  const [asked, setAsked] = createSignal<Record<string, number>>({}); // targets just requested, until the helper picks them up

  const load = async () => {
    try {
      setState(await call<GitLabState>('gitlab/status'));
      setLoadError('');
    } catch (err) {
      setLoadError(errorText(err));
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void load();
    timer = setInterval(() => void load(), 4000);
  });
  onCleanup(() => timer && clearInterval(timer));

  const status = () => state()?.status;
  const job = () => status()?.job;
  const running = () => job()?.state === 'running';
  const working = () => running() || (state()?.pending ?? 0) > 0;
  const project = () => status()?.project;

  const rows = createMemo<Row[]>(() => {
    const items = status()?.items ?? {};
    const item = (target: string): Item => {
      const known = items[target] ?? { state: 'never' as const };
      // A request that the helper has not picked up yet shows as waiting.
      const since = asked()[target];
      if (since && known.state !== 'running' && known.state !== 'queued' && (status()?.updated ?? 0) * 1000 < since + 20000) {
        return { ...known, state: 'queued' };
      }
      return known;
    };
    const guests = [...props.guests].sort((a, b) => a.vmid - b.vmid);
    return [
      ...guests.map((g) => ({
        target: `${g.type}/${g.vmid}`,
        title: g.name || String(g.vmid),
        detail: `${g.type === 'lxc' ? 'Container' : 'VM'} ${g.vmid} · vollständiges Abbild`,
        item: item(`${g.type}/${g.vmid}`),
      })),
      {
        target: 'host',
        title: `Server${props.node ? ` ${props.node}` : ''}`,
        detail: '/etc, /root, Skripte, Webseiten, Panel-Quellcode',
        item: item('host'),
      },
      {
        target: 'config',
        title: 'Konfiguration',
        detail: 'lesbare Kopien im Git-Repository, ohne Passwörter',
        item: item('config'),
      },
    ];
  });

  const stored = createMemo(() =>
    rows().reduce((sum, r) => sum + (r.item.versions ?? []).reduce((s, v) => s + (v.size ?? 0), 0), 0),
  );
  const saved = () => rows().filter((r) => r.item.last?.time).length;
  const failed = () => rows().filter((r) => r.item.state === 'failed').length;
  createEffect(() => {
    const current = state();
    if (current) {
      props.onData?.({
        connected: current.connected,
        saved: saved(),
        total: rows().length,
        failed: failed(),
        working: working(),
        lastTime: Math.max(0, ...rows().map((r) => r.item.last?.time ?? 0)),
      });
    }
  });
  const expiresInDays = () => {
    const raw = state()?.tokenExpires;
    if (!raw) return null;
    const ms = new Date(`${raw}T00:00:00`).getTime() - Date.now();
    return Number.isFinite(ms) ? Math.floor(ms / 86400000) : null;
  };

  const backup = async (targets: string[]) => {
    setMessage('');
    try {
      await call('gitlab/backup', { targets });
      const now = Date.now();
      const marks: Record<string, number> = { ...asked() };
      for (const t of targets[0] === 'all' ? rows().map((r) => r.target) : targets) marks[t] = now;
      setAsked(marks);
      setTimeout(() => void load(), 1500);
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await call<{ username: string; queued: boolean }>('gitlab/connect', {
        host: host(),
        token: token(),
        backupNow: backupNow(),
      });
      setToken('');
      setDialog(null);
      setMessage(
        result.queued
          ? `Verbunden als @${result.username}. Die erste Sicherung läuft jetzt – je nach Leitung dauert sie eine Weile.`
          : `Verbunden als @${result.username}.`,
      );
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async () => {
    setBusy(true);
    setError('');
    try {
      await call('gitlab/settings', { keep: keep() });
      setDialog(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!armed()) {
      setArmed(true);
      return;
    }
    setBusy(true);
    try {
      await call('gitlab/disconnect', {});
      setDialog(null);
      setMessage('GitLab ist getrennt. Was schon auf GitLab liegt, bleibt dort.');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };

  const doFetch = async (version: string) => {
    const row = fetchOf();
    if (!row) return;
    setBusy(true);
    setError('');
    try {
      await call('gitlab/fetch', { target: row.target, version });
      setFetchOf(null);
      setMessage(
        `Die Sicherung von ${row.title} wird geholt und entschlüsselt. Danach steht sie beim Gast unter „Sicherungen“ zum Zurückspielen bereit.`,
      );
      setTimeout(() => void load(), 1500);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const openConnect = () => {
    setToken('');
    setHost('');
    setError('');
    setBackupNow(true);
    setDialog('connect');
  };

  const StateCell: Component<{ row: Row }> = (cell) => {
    const item = () => cell.row.item;
    const active = () => running() && job()?.current === cell.row.target;
    const tone = (): Tone =>
      item().state === 'failed'
        ? 'bad'
        : item().state === 'queued' || item().state === 'running'
          ? 'warn'
          : item().last?.time
            ? 'ok'
            : 'off';
    return (
      <Show
        when={!active()}
        fallback={
          <div class="sm:min-w-[14rem]">
            <StatusDot tone="busy">{stepText(job()?.step, job()?.done, job()?.total)}</StatusDot>
            <Show when={job()?.step === 'upload' && (job()?.total ?? 0) > 0}>
              <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-hover" aria-hidden="true">
                <div
                  class="h-full rounded-full bg-blue-500 transition-[width] duration-500"
                  style={{ width: `${Math.min(100, ((job()?.done ?? 0) / (job()?.total ?? 1)) * 100)}%` }}
                />
              </div>
            </Show>
          </div>
        }
      >
        <StatusDot tone={tone()}>
          {item().state === 'failed'
            ? 'fehlgeschlagen'
            : item().state === 'queued' || item().state === 'running'
              ? 'wartet'
              : item().last?.time
                ? 'gesichert'
                : 'noch nie gesichert'}
        </StatusDot>
        <Show when={item().state === 'failed' && item().error}>
          <div class="mt-0.5 max-w-[26rem] text-[13px] text-red-400">{item().error}</div>
        </Show>
      </Show>
    );
  };

  return (
    <>
      <SectionCard
        title="GitLab"
        summary={
          state()
            ? state()?.connected
              ? `verbunden als @${state()?.username}${project() ? ` · ${project()?.path}` : ''} · ${saved()} von ${rows().length} gesichert${stored() ? ` · ${sizeText(stored())} auf GitLab` : ''}`
              : 'nicht verbunden'
            : loadError() || undefined
        }
        actions={
          <Show
            when={state()?.connected}
            fallback={
              <Show when={state()}>
                <Button variant="primary" size="sm" onClick={openConnect}>
                  GitLab verbinden
                </Button>
              </Show>
            }
          >
            <Button variant="primary" size="sm" disabled={working()} onClick={() => void backup(['all'])}>
              {working() ? 'Sicherung läuft …' : 'Alles jetzt sichern'}
            </Button>
            <Show when={project()?.webUrl}>
              <a
                href={project()?.webUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-base-content shadow-xs transition-colors hover:bg-surface-hover sm:min-h-0"
              >
                Auf GitLab öffnen
              </a>
            </Show>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setKeep(state()?.keep ?? 2);
                setError('');
                setArmed(false);
                setDialog('settings');
              }}
            >
              Einstellungen
            </Button>
          </Show>
        }
      >
        <Show when={message()}>
          <p class="flex items-start justify-between gap-3 border-b border-border px-5 py-2.5 text-sm text-amber-300">
            <span>{message()}</span>
            <button type="button" class="shrink-0 text-xs opacity-70 hover:opacity-100" onClick={() => setMessage('')}>
              schließen
            </button>
          </p>
        </Show>

        <Show when={state() && !state()?.connected}>
          <div class="px-5 py-6 text-sm text-muted">
            <p class="max-w-2xl text-base-content">
              Noch kein GitLab-Konto hinterlegt. Nach dem Verbinden werden alle Container und VMs, der Server selbst und
              die Konfiguration in einem privaten Projekt <span class="font-mono text-xs">cerberus-backups</span> in
              deinem Konto abgelegt.
            </p>
            <ul class="mt-3 max-w-2xl list-disc space-y-1 pl-5">
              <li>Abbilder werden vor dem Hochladen auf diesem Server verschlüsselt (AES-256).</li>
              <li>Die Konfiguration landet lesbar und versioniert im Git-Repository – ohne Passwörter und Schlüssel.</li>
              <li>Jede Sicherung lässt sich von hier wieder holen und beim Gast zurückspielen.</li>
            </ul>
            <Show when={state()?.helper === undefined}>
              <p class="mt-3 text-amber-300">
                Der Sicherungsdienst (cerberus-gitlab) fehlt auf dem Server – Verbinden geht, Sichern noch nicht.
              </p>
            </Show>
          </div>
        </Show>

        <Show when={state()?.connected}>
          <Show when={(expiresInDays() ?? 99) < 21}>
            <p class="border-b border-border px-5 py-2.5 text-sm text-amber-300">
              {(expiresInDays() ?? 0) < 0
                ? 'Der GitLab-Token ist abgelaufen. Bitte unter „Einstellungen“ einen neuen hinterlegen.'
                : `Der GitLab-Token läuft in ${expiresInDays()} Tagen ab. Rechtzeitig unter „Einstellungen“ einen neuen hinterlegen.`}
            </p>
          </Show>
          <div class="overflow-x-auto">
            <table class={TABLE}>
              <thead class={THEAD}>
                <tr class="border-b border-border">
                  <th class={TH}>Was</th>
                  <th class={`${TH} ${FROM_SM}`}>Stand</th>
                  <th class={`${TH} hidden md:table-cell`}>Letzte Sicherung</th>
                  <th class={`${TH} hidden lg:table-cell`}>Auf GitLab</th>
                  <th class={TH}>
                    <span class="sr-only">Aktionen</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <For each={rows()}>
                  {(row) => (
                    <tr class={TROW}>
                      <td class={TD}>
                        <div class="font-medium text-base-content">{row.title}</div>
                        <div class={META}>{row.detail}</div>
                        <div class="mt-1 text-[13px] sm:hidden">
                          <StateCell row={row} />
                        </div>
                      </td>
                      <td class={`${TD} ${FROM_SM}`}>
                        <StateCell row={row} />
                      </td>
                      <td class={`${TD} hidden whitespace-nowrap text-muted md:table-cell`}>
                        <Show when={row.item.last?.time} fallback="–">
                          {agoText(row.item.last?.time)}
                          <Show when={row.item.last?.size}>
                            <span class="ml-2 tabular-nums">· {sizeText(row.item.last?.size)}</span>
                          </Show>
                          <Show when={row.target === 'config' && row.item.last?.files}>
                            <span class="ml-2">
                              · {row.item.last?.files} Dateien
                              {row.item.last?.changed ? ` · ${row.item.last?.changed} geändert` : ' · unverändert'}
                            </span>
                          </Show>
                        </Show>
                      </td>
                      <td class={`${TD} hidden whitespace-nowrap text-muted lg:table-cell`}>
                        <Show when={row.target !== 'config'} fallback={row.item.last?.time ? 'Git-Verlauf' : '–'}>
                          {(row.item.versions ?? []).length
                            ? `${row.item.versions?.length} ${row.item.versions?.length === 1 ? 'Version' : 'Versionen'}`
                            : '–'}
                        </Show>
                      </td>
                      <td class={`${TD} whitespace-nowrap`}>
                        <div class="flex items-center justify-end gap-2">
                          <Show when={row.target.includes('/') && (row.item.versions ?? []).length > 0}>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={working()}
                              onClick={() => {
                                setError('');
                                setFetchOf(row);
                              }}
                            >
                              Holen
                            </Button>
                          </Show>
                          <Button variant="secondary" size="sm" disabled={working()} onClick={() => void backup([row.target])}>
                            Sichern
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border px-5 py-3 text-[13px] text-muted">
            <span class="max-w-3xl">
              <Show
                when={status()?.keyPresent}
                fallback="Der Schlüssel für die Verschlüsselung entsteht bei der ersten Sicherung."
              >
                Ohne den Schlüssel sind die Abbilder nicht lesbar. Er liegt nur auf diesem Server – einmal per SSH mit{' '}
                <span class="rounded-sm bg-surface-hover px-1 py-0.5 font-mono text-base-content">cerberus-gitlab key</span>{' '}
                anzeigen und im Passwort-Manager ablegen.
              </Show>
              <Show when={failed() > 0}>
                <span class="ml-2 text-red-400">{failed()} fehlgeschlagen.</span>
              </Show>
            </span>
            <button type="button" class="underline-offset-4 hover:text-base-content hover:underline" onClick={() => setShowLog(!showLog())}>
              {showLog() ? 'Verlauf ausblenden' : 'Verlauf anzeigen'}
            </button>
          </div>
          <Show when={showLog()}>
            <ul class="max-h-64 divide-y divide-border overflow-y-auto border-t border-border">
              <For
                each={[...(status()?.log ?? [])].reverse()}
                fallback={<li class="px-5 py-3 text-sm text-muted">Noch nichts gelaufen.</li>}
              >
                {(line) => (
                  <li class="flex items-start justify-between gap-4 px-5 py-2 text-[13px]">
                    <span class={line.msg.includes('FEHLER') || line.msg.startsWith('Abgebrochen') ? 'text-red-400' : 'text-base-content'}>
                      {line.msg}
                    </span>
                    <span class="shrink-0 text-muted">{agoText(line.t)}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </SectionCard>

      <Show when={dialog() === 'connect'}>
        <Modal title="GitLab verbinden" onClose={() => setDialog(null)}>
          <ol class="list-decimal space-y-1 pl-5 text-sm text-base-content">
            <li>
              In GitLab unter{' '}
              <a
                href="https://gitlab.com/-/user_settings/personal_access_tokens"
                target="_blank"
                rel="noopener noreferrer"
                class="text-blue-400 hover:underline"
              >
                Einstellungen → Zugangstoken
              </a>{' '}
              einen neuen Token anlegen.
            </li>
            <li>
              Als Berechtigung (Scope) nur <span class="font-mono text-xs">api</span> ankreuzen, ein Ablaufdatum wählen.
            </li>
            <li>Den angezeigten Token hier einfügen.</li>
          </ol>
          <div class="mt-4 space-y-3">
            <Field label="Zugangstoken" hint="Wird nur auf diesem Server gespeichert und nie wieder angezeigt.">
              <input
                class={`${INPUT} font-mono`}
                type="password"
                value={token()}
                onInput={(e) => setToken(e.currentTarget.value)}
                placeholder="glpat-…"
                autocomplete="off"
                spellcheck={false}
              />
            </Field>
            <Field label="GitLab-Adresse" hint="Nur ändern, wenn du eine eigene GitLab-Instanz betreibst.">
              <input
                class={INPUT}
                value={host()}
                onInput={(e) => setHost(e.currentTarget.value)}
                placeholder="https://gitlab.com"
                autocomplete="off"
              />
            </Field>
            <label class="flex items-start gap-2 text-sm text-base-content">
              <input type="checkbox" class="mt-0.5" checked={backupNow()} onChange={(e) => setBackupNow(e.currentTarget.checked)} />
              <span>
                Danach sofort alles sichern
                <span class="block text-xs text-muted">
                  Jeder laufende Container wird dabei für ein bis zwei Sekunden angehalten.
                </span>
              </span>
            </label>
          </div>
          <Show when={error()}>
            <p class="mt-3 text-sm text-red-400">{error()}</p>
          </Show>
          <div class="mt-5 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
              Abbrechen
            </Button>
            <Button variant="primary" size="sm" disabled={busy() || token().trim().length < 20} onClick={() => void connect()}>
              {busy() ? 'Wird geprüft …' : 'Verbinden'}
            </Button>
          </div>
        </Modal>
      </Show>

      <Show when={dialog() === 'settings'}>
        <Modal title="GitLab-Einstellungen" onClose={() => setDialog(null)}>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt class="text-muted">Konto</dt>
            <dd class="text-base-content">
              @{state()?.username}
              <Show when={state()?.name}> · {state()?.name}</Show>
            </dd>
            <dt class="text-muted">Adresse</dt>
            <dd class="text-base-content">{state()?.host}</dd>
            <dt class="text-muted">Token gültig bis</dt>
            <dd class="text-base-content">{state()?.tokenExpires || 'unbekannt'}</dd>
          </dl>
          <div class="mt-4">
            <Field
              label="Wie viele Sicherungen je Gast aufbewahren"
              hint="Ältere werden nach jeder erfolgreichen Sicherung auf GitLab gelöscht. Mehr Versionen brauchen mehr GitLab-Speicher."
            >
              <input
                class={INPUT}
                type="number"
                min="1"
                max="20"
                value={keep()}
                onInput={(e) => setKeep(Number(e.currentTarget.value))}
              />
            </Field>
          </div>
          <Show when={error()}>
            <p class="mt-3 text-sm text-red-400">{error()}</p>
          </Show>
          <div class="mt-5 flex flex-wrap justify-between gap-2">
            <div class="flex gap-2">
              <Button variant="dangerOutline" size="sm" disabled={busy()} onClick={() => void disconnect()}>
                {armed() ? 'Wirklich trennen?' : 'Konto trennen'}
              </Button>
              <Button variant="secondary" size="sm" onClick={openConnect}>
                Neuen Token hinterlegen
              </Button>
            </div>
            <Button variant="primary" size="sm" disabled={busy() || !(keep() >= 1 && keep() <= 20)} onClick={() => void saveSettings()}>
              Speichern
            </Button>
          </div>
        </Modal>
      </Show>

      <Show when={fetchOf()}>
        {(row) => (
          <Modal title={`Sicherung von ${row().title} holen`} onClose={() => setFetchOf(null)}>
            <p class="text-sm text-base-content">
              Die gewählte Sicherung wird von GitLab geladen, entschlüsselt und in den Sicherungsordner dieses Servers
              gelegt. Am Gast ändert sich dabei nichts – zurückspielen kannst du sie danach beim Gast unter
              „Sicherungen“.
            </p>
            <ul class="mt-3 divide-y divide-border rounded-lg border border-border">
              <For each={row().item.versions ?? []}>
                {(v) => (
                  <li class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span class="text-base-content">
                      {versionText(v.version)}
                      <Show when={v.size}>
                        <span class="ml-2 text-xs text-muted">{sizeText(v.size)}</span>
                      </Show>
                    </span>
                    <Button variant="secondary" size="sm" disabled={busy()} onClick={() => void doFetch(v.version)}>
                      Holen
                    </Button>
                  </li>
                )}
              </For>
            </ul>
            <Show when={error()}>
              <p class="mt-3 text-sm text-red-400">{error()}</p>
            </Show>
          </Modal>
        )}
      </Show>
    </>
  );
};
