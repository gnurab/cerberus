import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { t } from '@/i18n';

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
      return t('ovx.gitlab.stepSetup');
    case 'dump':
      return `${t('ovx.gitlab.stepDump')}${done ? ` · ${sizeText(done)}` : ''}`;
    case 'upload':
      return t('ovx.gitlab.stepUpload', { done: sizeText(done), total: sizeText(total) });
    case 'prune':
      return t('ovx.gitlab.stepPrune');
    case 'config':
      return t('ovx.gitlab.stepConfig');
    case 'fetch':
      return `${t('ovx.gitlab.stepFetch')}${total ? ` · ${t('ovx.gitlab.progress', { done: sizeText(done), total: sizeText(total) })}` : ''}`;
    case 'decrypt':
      return t('ovx.gitlab.stepDecrypt');
    default:
      return t('ovx.gitlab.stepRunning');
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
        detail: t('ovx.gitlab.detailGuest', { kind: g.type === 'lxc' ? 'Container' : 'VM', vmid: g.vmid }),
        item: item(`${g.type}/${g.vmid}`),
      })),
      {
        target: 'host',
        title: `Server${props.node ? ` ${props.node}` : ''}`,
        detail: t('ovx.gitlab.detailHost'),
        item: item('host'),
      },
      {
        target: 'config',
        title: t('ovx.gitlab.config'),
        detail: t('ovx.gitlab.detailConfig'),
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
      for (const target of targets[0] === 'all' ? rows().map((r) => r.target) : targets) marks[target] = now;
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
          ? t('ovx.gitlab.connectedFirstBackup', { username: result.username })
          : t('ovx.gitlab.connectedAs', { username: result.username }),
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
      setMessage(t('ovx.gitlab.disconnected'));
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
        t('ovx.gitlab.fetchStarted', { name: row.title }),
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
            ? t('ovx.gitlab.stateFailed')
            : item().state === 'queued' || item().state === 'running'
              ? t('ovx.gitlab.stateWaiting')
              : item().last?.time
                ? t('ovx.gitlab.stateSaved')
                : t('ovx.gitlab.stateNever')}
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
              ? `${t('ovx.gitlab.summaryConnected', { username: state()?.username ?? '' })}${project() ? ` · ${project()?.path}` : ''} · ${t('ovx.gitlab.summarySaved', { saved: saved(), total: rows().length })}${stored() ? ` · ${t('ovx.gitlab.summaryStored', { size: sizeText(stored()) })}` : ''}`
              : t('ovx.gitlab.notConnected')
            : loadError() || undefined
        }
        actions={
          <Show
            when={state()?.connected}
            fallback={
              <Show when={state()}>
                <Button variant="primary" size="sm" onClick={openConnect}>
                  {t('ovx.gitlab.connect')}
                </Button>
              </Show>
            }
          >
            <Button variant="primary" size="sm" disabled={working()} onClick={() => void backup(['all'])}>
              {working() ? t('ovx.gitlab.backupRunning') : t('ovx.gitlab.backupAll')}
            </Button>
            <Show when={project()?.webUrl}>
              <a
                href={project()?.webUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-base-content shadow-xs transition-colors hover:bg-surface-hover sm:min-h-0"
              >
                {t('ovx.gitlab.openOnGitlab')}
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
              {t('ovx.gitlab.settings')}
            </Button>
          </Show>
        }
      >
        <Show when={message()}>
          <p class="flex items-start justify-between gap-3 border-b border-border px-5 py-2.5 text-sm text-amber-300">
            <span>{message()}</span>
            <button type="button" class="shrink-0 text-xs opacity-70 hover:opacity-100" onClick={() => setMessage('')}>
              {t('ovx.gitlab.close')}
            </button>
          </p>
        </Show>

        <Show when={state() && !state()?.connected}>
          <div class="px-5 py-6 text-sm text-muted">
            <p class="max-w-2xl text-base-content">
              {t('ovx.gitlab.intro1')} <span class="font-mono text-xs">cerberus-backups</span>{' '}
              {t('ovx.gitlab.intro2')}
            </p>
            <ul class="mt-3 max-w-2xl list-disc space-y-1 pl-5">
              <li>{t('ovx.gitlab.introEncrypted')}</li>
              <li>{t('ovx.gitlab.introConfig')}</li>
              <li>{t('ovx.gitlab.introRestore')}</li>
            </ul>
            <Show when={state()?.helper === undefined}>
              <p class="mt-3 text-amber-300">
                {t('ovx.gitlab.helperMissing')}
              </p>
            </Show>
          </div>
        </Show>

        <Show when={state()?.connected}>
          <Show when={(expiresInDays() ?? 99) < 21}>
            <p class="border-b border-border px-5 py-2.5 text-sm text-amber-300">
              {(expiresInDays() ?? 0) < 0
                ? t('ovx.gitlab.tokenExpired')
                : expiresInDays() === 1
                  ? t('ovx.gitlab.tokenExpiresSg', { count: 1 })
                  : t('ovx.gitlab.tokenExpiresPl', { count: expiresInDays() ?? 0 })}
            </p>
          </Show>
          <div class="overflow-x-auto">
            <table class={TABLE}>
              <thead class={THEAD}>
                <tr class="border-b border-border">
                  <th class={TH}>{t('ovx.gitlab.colWhat')}</th>
                  <th class={`${TH} ${FROM_SM}`}>{t('ovx.gitlab.colState')}</th>
                  <th class={`${TH} hidden md:table-cell`}>{t('ovx.gitlab.colLastBackup')}</th>
                  <th class={`${TH} hidden lg:table-cell`}>{t('ovx.gitlab.colOnGitlab')}</th>
                  <th class={TH}>
                    <span class="sr-only">{t('ovx.gitlab.actions')}</span>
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
                              · {t('ovx.gitlab.files', { count: row.item.last?.files ?? 0 })}
                              {row.item.last?.changed
                                ? ` · ${t('ovx.gitlab.filesChanged', { count: row.item.last?.changed })}`
                                : ` · ${t('ovx.gitlab.filesUnchanged')}`}
                            </span>
                          </Show>
                        </Show>
                      </td>
                      <td class={`${TD} hidden whitespace-nowrap text-muted lg:table-cell`}>
                        <Show when={row.target !== 'config'} fallback={row.item.last?.time ? t('ovx.gitlab.gitHistory') : '–'}>
                          {(row.item.versions ?? []).length
                            ? row.item.versions?.length === 1
                              ? t('ovx.gitlab.versionsSg', { count: 1 })
                              : t('ovx.gitlab.versionsPl', { count: row.item.versions?.length ?? 0 })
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
                              {t('ovx.gitlab.fetch')}
                            </Button>
                          </Show>
                          <Button variant="secondary" size="sm" disabled={working()} onClick={() => void backup([row.target])}>
                            {t('ovx.gitlab.backup')}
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
                fallback={t('ovx.gitlab.keyPending')}
              >
                {t('ovx.gitlab.keyHint1')}{' '}
                <span class="rounded-sm bg-surface-hover px-1 py-0.5 font-mono text-base-content">cerberus-gitlab key</span>{' '}
                {t('ovx.gitlab.keyHint2')}
              </Show>
              <Show when={failed() > 0}>
                <span class="ml-2 text-red-400">{t('ovx.gitlab.failedCount', { count: failed() })}</span>
              </Show>
            </span>
            <button type="button" class="underline-offset-4 hover:text-base-content hover:underline" onClick={() => setShowLog(!showLog())}>
              {showLog() ? t('ovx.gitlab.hideLog') : t('ovx.gitlab.showLog')}
            </button>
          </div>
          <Show when={showLog()}>
            <ul class="max-h-64 divide-y divide-border overflow-y-auto border-t border-border">
              <For
                each={[...(status()?.log ?? [])].reverse()}
                fallback={<li class="px-5 py-3 text-sm text-muted">{t('ovx.gitlab.logEmpty')}</li>}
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
        <Modal title={t('ovx.gitlab.connect')} onClose={() => setDialog(null)}>
          <ol class="list-decimal space-y-1 pl-5 text-sm text-base-content">
            <li>
              {t('ovx.gitlab.step1a')}{' '}
              <a
                href="https://gitlab.com/-/user_settings/personal_access_tokens"
                target="_blank"
                rel="noopener noreferrer"
                class="text-blue-400 hover:underline"
              >
                {t('ovx.gitlab.step1Link')}
              </a>{' '}
              {t('ovx.gitlab.step1b')}
            </li>
            <li>
              {t('ovx.gitlab.step2a')} <span class="font-mono text-xs">api</span> {t('ovx.gitlab.step2b')}
            </li>
            <li>{t('ovx.gitlab.step3')}</li>
          </ol>
          <div class="mt-4 space-y-3">
            <Field label={t('ovx.gitlab.token')} hint={t('ovx.gitlab.tokenHint')}>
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
            <Field label={t('ovx.gitlab.hostLabel')} hint={t('ovx.gitlab.hostHint')}>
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
                {t('ovx.gitlab.backupAfter')}
                <span class="block text-xs text-muted">
                  {t('ovx.gitlab.backupAfterHint')}
                </span>
              </span>
            </label>
          </div>
          <Show when={error()}>
            <p class="mt-3 text-sm text-red-400">{error()}</p>
          </Show>
          <div class="mt-5 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
              {t('ovx.gitlab.cancel')}
            </Button>
            <Button variant="primary" size="sm" disabled={busy() || token().trim().length < 20} onClick={() => void connect()}>
              {busy() ? t('ovx.gitlab.checking') : t('ovx.gitlab.connectButton')}
            </Button>
          </div>
        </Modal>
      </Show>

      <Show when={dialog() === 'settings'}>
        <Modal title={t('ovx.gitlab.settingsTitle')} onClose={() => setDialog(null)}>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt class="text-muted">{t('ovx.gitlab.account')}</dt>
            <dd class="text-base-content">
              @{state()?.username}
              <Show when={state()?.name}> · {state()?.name}</Show>
            </dd>
            <dt class="text-muted">{t('ovx.gitlab.address')}</dt>
            <dd class="text-base-content">{state()?.host}</dd>
            <dt class="text-muted">{t('ovx.gitlab.tokenValidUntil')}</dt>
            <dd class="text-base-content">{state()?.tokenExpires || t('ovx.gitlab.unknown')}</dd>
          </dl>
          <div class="mt-4">
            <Field
              label={t('ovx.gitlab.keepLabel')}
              hint={t('ovx.gitlab.keepHint')}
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
                {armed() ? t('ovx.gitlab.reallyDisconnect') : t('ovx.gitlab.disconnect')}
              </Button>
              <Button variant="secondary" size="sm" onClick={openConnect}>
                {t('ovx.gitlab.newToken')}
              </Button>
            </div>
            <Button variant="primary" size="sm" disabled={busy() || !(keep() >= 1 && keep() <= 20)} onClick={() => void saveSettings()}>
              {t('ovx.gitlab.save')}
            </Button>
          </div>
        </Modal>
      </Show>

      <Show when={fetchOf()}>
        {(row) => (
          <Modal title={t('ovx.gitlab.fetchTitle', { name: row().title })} onClose={() => setFetchOf(null)}>
            <p class="text-sm text-base-content">
              {t('ovx.gitlab.fetchText')}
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
                      {t('ovx.gitlab.fetch')}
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
