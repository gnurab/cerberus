import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { t } from '@/i18n';

import { agoText } from './ExtrasSections';
import {
  ActionMenu,
  Field,
  INPUT,
  META,
  Modal,
  MoreButton,
  NoticeBar,
  SectionCard,
  StatusDot,
  TABLE,
  TD,
  TH,
  THEAD,
  TROW,
  call,
  errorText,
  menuPosition,
  type MenuItem,
  type MenuPosition,
  type Notice,
  type Tone,
} from './manageUi';

/*
 * SSH keys: who may log in to the host and to every container, in one place.
 * Reading and changing the key files is done by the root helper cerberus-ssh;
 * this section shows its report and queues requests.
 */

interface KeyInfo {
  type: string;
  bits: number;
  fingerprint: string;
  comment: string;
  options: string;
  key: string;
  weak: boolean;
  file: string;
  system?: boolean;
}

interface UserInfo {
  name: string;
  uid: number;
  home: string;
  keys: KeyInfo[];
  identities: KeyInfo[];
  otherLines: number;
  readable: boolean;
}

interface Machine {
  target: string;
  kind: 'host' | 'lxc' | 'qemu';
  vmid: number;
  name: string;
  state: string;
  ip: string;
  writable: boolean;
  note?: string;
  keygen?: boolean;
  sshd?: Record<string, string>;
  hostKeys?: { type: string; fingerprint: string }[];
  users?: UserInfo[];
}

interface Result {
  id: string;
  action: string;
  ok: boolean;
  error?: string;
  items: { target: string; user: string; ok: boolean; message: string }[];
}

interface SshState {
  helper?: boolean;
  pending: number;
  status?: { updated?: number; hostWrite?: boolean; machines?: Machine[]; results?: Result[] };
}

interface Place {
  target: string;
  user: string;
}

export interface SshSummary {
  keys: number;
  passwordLogins: number;
}

type MenuFor =
  | { kind: 'machine'; target: string }
  | { kind: 'key'; target: string; user: string; fingerprint: string; own: boolean };

type Dialog =
  | { type: 'add'; fixed: KeyInfo | null }
  | { type: 'remove'; key: KeyInfo; places: Place[] }
  | { type: 'keygen'; target: string }
  | { type: 'info'; target: string }
  | null;

const KEY_RE = /^(ssh-(ed25519|rsa)|ecdsa-sha2-nistp(256|384|521)|sk-[a-z0-9@.-]+) [A-Za-z0-9+/=]+( .{0,200})?$/;

const typeLabel = (key: { type: string; bits?: number }) => {
  if (key.type === 'ssh-ed25519') return 'Ed25519';
  if (key.type === 'ssh-rsa') return key.bits ? `RSA ${key.bits}` : 'RSA';
  if (key.type === 'ssh-dss') return 'DSA';
  if (key.type.startsWith('ecdsa-')) return `ECDSA ${key.type.slice(-3)}`;
  if (key.type.startsWith('sk-')) return t('ovx.ssh.securityKey');
  return key.type;
};

const shortPrint = (fingerprint: string) => `${fingerprint.slice(0, 19)}…`;
const placeId = (place: Place) => `${place.user}@${place.target}`;

/** The fingerprint OpenSSH shows for a public key line, or null if it is not one. */
const fingerprintOf = async (line: string) => {
  const blob = line.trim().split(/\s+/)[1];
  if (!blob || !window.crypto?.subtle) return null;
  try {
    const bytes = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
    const hash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', bytes));
    return `SHA256:${btoa(String.fromCharCode(...hash)).replace(/=+$/, '')}`;
  } catch {
    return null;
  }
};

/** How one can log in to a machine, judged from sshd's settings and the keys found. */
const access = (m: Machine): { tone: Tone; text: string } => {
  if (m.state === 'stopped') return { tone: 'off', text: t('ovx.ssh.accessStopped') };
  if (m.state === 'unsupported') return { tone: 'off', text: t('ovx.ssh.accessUnsupported') };
  if (m.state !== 'running') return { tone: 'bad', text: m.note || t('ovx.ssh.accessUnreadable') };
  const sshd = m.sshd ?? {};
  if (!sshd.port) return { tone: 'off', text: t('ovx.ssh.accessNoSshd') };
  const users = m.users ?? [];
  if (sshd.passwordauthentication === 'yes' && (sshd.permitrootlogin === 'yes' || users.some((u) => u.name !== 'root'))) {
    return { tone: 'warn', text: t('ovx.ssh.accessPassword') };
  }
  const rootAllowed = sshd.permitrootlogin !== 'no';
  return users.some((u) => u.keys.length > 0 && (u.name !== 'root' || rootAllowed))
    ? { tone: 'ok', text: t('ovx.ssh.accessKeyOnly') }
    : { tone: 'off', text: t('ovx.ssh.accessNone') };
};

const machineKind = (m: Machine) => (m.kind === 'host' ? 'Host' : `${m.kind === 'lxc' ? 'Container' : 'VM'} ${m.vmid}`);

export const SshSection: Component<{ onData?: (summary: SshSummary) => void }> = (props) => {
  const [state, setState] = createSignal<SshState | null>(null);
  const [loadError, setLoadError] = createSignal('');
  const [notice, setNotice] = createSignal<Notice>(null);
  const [busy, setBusy] = createSignal(false);
  const [dialog, setDialog] = createSignal<Dialog>(null);
  const [formError, setFormError] = createSignal('');
  const [menuAt, setMenuAt] = createSignal<MenuPosition | null>(null);
  const [menuFor, setMenuFor] = createSignal<MenuFor | null>(null);

  // add dialog
  const [keyText, setKeyText] = createSignal('');
  const [pastedPrint, setPastedPrint] = createSignal<string | null>(null);
  const [chosen, setChosen] = createSignal<Record<string, boolean>>({});
  // keygen dialog
  const [keygenUser, setKeygenUser] = createSignal('');

  const machines = createMemo(() => state()?.status?.machines ?? []);
  const machine = (target: string) => machines().find((m) => m.target === target);
  const title = (place: Place) => `${place.user}@${machine(place.target)?.name ?? place.target}`;

  /** Every place a key is installed, by fingerprint. */
  const placesOf = createMemo(() => {
    const map = new Map<string, Place[]>();
    for (const m of machines()) {
      for (const u of m.users ?? []) {
        for (const k of u.keys) {
          const list = map.get(k.fingerprint) ?? [];
          if (!list.some((p) => p.target === m.target && p.user === u.name)) list.push({ target: m.target, user: u.name });
          map.set(k.fingerprint, list);
        }
      }
    }
    return map;
  });

  /** Everybody a key could be given to. */
  const allPlaces = createMemo(() =>
    machines()
      .filter((m) => m.state === 'running')
      .flatMap((m) => (m.users ?? []).filter((u) => u.readable).map((u) => ({ target: m.target, user: u.name, writable: m.writable }))),
  );

  const apply = (data: SshState) => {
    setState(data);
    setLoadError('');
    const list = data.status?.machines ?? [];
    props.onData?.({
      keys: new Set(list.flatMap((m) => (m.users ?? []).flatMap((u) => u.keys.map((k) => k.fingerprint)))).size,
      passwordLogins: list.filter((m) => access(m).tone === 'warn').length,
    });
  };

  const load = async () => {
    try {
      apply(await call<SshState>('ssh/status'));
    } catch (error) {
      setLoadError(errorText(error));
    }
  };

  /** Queue a request and wait until the helper has reported on it. */
  const request = async (path: string, body: unknown): Promise<Result> => {
    const { id } = await call<{ id: string }>(path, body);
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt < 6 ? 400 : 1000));
      const data = await call<SshState>('ssh/status');
      const result = data.status?.results?.find((r) => r.id === id);
      if (result) {
        apply(data);
        return result;
      }
    }
    throw new Error(t('ovx.ssh.helperSilent'));
  };

  const refresh = async (quiet = false) => {
    if (busy()) return;
    setBusy(true);
    try {
      await request('ssh/scan', {});
    } catch (error) {
      if (!quiet) setNotice({ kind: 'error', text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void load().then(() => {
      // The report is only as fresh as the last request; ask for a new look when it has aged.
      if (state()?.helper && Date.now() / 1000 - (state()?.status?.updated ?? 0) > 60) void refresh(true);
    });
    timer = setInterval(() => {
      if (!busy()) void load();
    }, 15000);
  });
  onCleanup(() => timer && clearInterval(timer));

  /** Says in one line how a change went. */
  const report = (result: Result, done: string) => {
    if (result.error) return setNotice({ kind: 'error', text: result.error });
    const failed = result.items.filter((i) => !i.ok);
    if (failed.length === 0) return setNotice({ kind: 'ok', text: done });
    const worked = result.items.length - failed.length;
    const details = failed.map((i) => `${title(i)} – ${i.message}`).join('; ');
    setNotice({
      kind: 'error',
      text: worked
        ? t('ovx.ssh.reportPartial', { worked, failed: failed.length, details })
        : t('ovx.ssh.reportFailed', { failed: failed.length, details }),
    });
  };

  const submit = async (work: () => Promise<void>) => {
    setFormError('');
    setBusy(true);
    try {
      await work();
      setDialog(null);
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ kind: 'ok', text: t('ovx.ssh.copied', { what }) });
    } catch {
      setNotice({ kind: 'error', text: t('ovx.ssh.copyDenied') });
    }
  };

  /* ---------------------------------------------------------------- add */

  const openAdd = (fixed: KeyInfo | null, preselect: Place[]) => {
    setKeyText('');
    setPastedPrint(null);
    setFormError('');
    setChosen(Object.fromEntries(preselect.map((p) => [placeId(p), true])));
    setDialog({ type: 'add', fixed });
  };

  const onKeyInput = (text: string) => {
    setKeyText(text);
    setPastedPrint(null);
    const line = text.trim().split(/\s+/).join(' ');
    if (KEY_RE.test(line)) void fingerprintOf(line).then((print) => keyText() === text && setPastedPrint(print));
  };

  const addDialogKey = () => {
    const d = dialog();
    return d?.type === 'add' ? d.fixed : null;
  };
  const addPrint = () => addDialogKey()?.fingerprint ?? pastedPrint();
  const hasKey = (place: Place) => {
    const print = addPrint();
    return !!print && (placesOf().get(print) ?? []).some((p) => p.target === place.target && p.user === place.user);
  };
  const addTargets = () => allPlaces().filter((p) => p.writable && chosen()[placeId(p)] && !hasKey(p));
  const addLine = () => {
    const fixed = addDialogKey();
    if (fixed) return fixed.comment ? `${fixed.key} ${fixed.comment}` : fixed.key;
    return keyText().trim().split(/\s+/).join(' ');
  };

  const add = () =>
    submit(async () => {
      const targets = addTargets().map(({ target, user }) => ({ target, user }));
      const result = await request('ssh/add', { key: addLine(), targets });
      report(result, targets.length === 1 ? t('ovx.ssh.addedOne', { place: title(targets[0]) }) : t('ovx.ssh.addedMany', { count: targets.length }));
    });

  /* ---------------------------------------------------------------- remove */

  const remove = (key: KeyInfo, places: Place[]) =>
    submit(async () => {
      const result = await request('ssh/remove', { fingerprint: key.fingerprint, targets: places });
      report(result, places.length === 1 ? t('ovx.ssh.removedOne', { place: title(places[0]) }) : t('ovx.ssh.removedMany', { count: places.length }));
    });

  /* ---------------------------------------------------------------- keygen */

  const keygenUsers = (target: string) =>
    (machine(target)?.users ?? []).filter((u) => u.readable && !u.identities.some((k) => k.file === 'id_ed25519.pub'));

  const keygen = (target: string) =>
    submit(async () => {
      const place = { target, user: keygenUser() };
      const result = await request('ssh/keygen', place);
      report(result, t('ovx.ssh.keygenDone', { place: title(place) }));
    });

  /* ---------------------------------------------------------------- menu */

  const openMenu = (target: MenuFor, button: HTMLElement, rows: number) => {
    const same = JSON.stringify(menuFor()) === JSON.stringify(target) && menuAt() !== null;
    setMenuFor(target);
    setMenuAt(same ? null : menuPosition(button, rows));
  };

  const menuItems = createMemo<MenuItem[]>(() => {
    const at = menuFor();
    if (!at) return [];
    const m = machine(at.target);
    if (!m) return [];
    if (at.kind === 'machine') {
      const users = (m.users ?? []).filter((u) => u.readable);
      return [
        {
          label: t('ovx.ssh.menuAddKey'),
          disabled: !m.writable || users.length === 0,
          onSelect: () => openAdd(null, users.length === 1 ? [{ target: m.target, user: users[0].name }] : []),
        },
        {
          label: t('ovx.ssh.menuKeygen'),
          disabled: !m.writable || !m.keygen || keygenUsers(m.target).length === 0,
          onSelect: () => {
            setKeygenUser(keygenUsers(m.target).find((u) => u.name !== 'root')?.name ?? keygenUsers(m.target)[0]?.name ?? '');
            setFormError('');
            setDialog({ type: 'keygen', target: m.target });
          },
        },
        { label: t('ovx.ssh.menuInfo'), divider: true, onSelect: () => setDialog({ type: 'info', target: m.target }) },
      ];
    }
    const user = (m.users ?? []).find((u) => u.name === at.user);
    const key = (at.own ? user?.identities : user?.keys)?.find((k) => k.fingerprint === at.fingerprint);
    if (!key) return [];
    const line = key.comment ? `${key.key} ${key.comment}` : key.key;
    const items: MenuItem[] = [{ label: t('ovx.ssh.menuCopyPublic'), onSelect: () => void copy(line, t('ovx.ssh.publicKey')) }];
    const everywhere = (placesOf().get(key.fingerprint) ?? []).filter((p) => machine(p.target)?.writable);
    items.push({
      label: at.own ? t('ovx.ssh.menuUseAsAccess') : t('ovx.ssh.menuDistribute'),
      disabled: key.weak || !!key.options,
      onSelect: () => openAdd(key, []),
    });
    if (!at.own) {
      const here = { target: at.target, user: at.user };
      items.push({
        label: t('ovx.ssh.menuRemoveHere'),
        danger: true,
        divider: true,
        disabled: !m.writable || !!key.system,
        onSelect: () => {
          setFormError('');
          setDialog({ type: 'remove', key, places: [here] });
        },
      });
      if (everywhere.length > 1) {
        items.push({
          label: t('ovx.ssh.menuRemoveEverywhere', { count: everywhere.length }),
          danger: true,
          onSelect: () => {
            setFormError('');
            setDialog({ type: 'remove', key, places: everywhere });
          },
        });
      }
    }
    return items;
  });

  /* ---------------------------------------------------------------- view */

  const keyCount = createMemo(() => placesOf().size);
  const summary = () => {
    const s = state();
    if (!s) return undefined;
    if (!s.helper) return t('ovx.ssh.helperMissing');
    if (!s.status?.updated) return t('ovx.ssh.reading');
    const running = machines().filter((m) => m.state === 'running').length;
    const params = { count: keyCount(), machines: running, ago: agoText(s.status.updated) };
    return keyCount() === 1 ? t('ovx.ssh.summarySg', params) : t('ovx.ssh.summaryPl', params);
  };

  const KeyRow: Component<{ m: Machine; user: UserInfo; k: KeyInfo; first: boolean; own: boolean }> = (row) => {
    const at = (): MenuFor => ({ kind: 'key', target: row.m.target, user: row.user.name, fingerprint: row.k.fingerprint, own: row.own });
    const shared = () => (row.own ? 0 : (placesOf().get(row.k.fingerprint)?.length ?? 1) - 1);
    return (
      <tr class={TROW}>
        <td class={`${TD} whitespace-nowrap align-top font-medium text-base-content`}>{row.first ? row.user.name : ''}</td>
        <td class={`${TD} align-top`}>
          <div class="break-all font-medium text-base-content sm:break-normal">{row.k.comment || t('ovx.ssh.unnamed')}</div>
          <div class={META}>
            <Show when={row.own} fallback={<span class="md:hidden">{typeLabel(row.k)} · </span>}>
              {t('ovx.ssh.ownKeyPair', { file: row.k.file.replace(/\.pub$/, '') })}
            </Show>
            <Show when={row.k.system}>{t('ovx.ssh.fromProxmox')}</Show>
            <Show when={!row.own && !row.k.system && shared() > 0}>
              {shared() === 1 ? t('ovx.ssh.sharedSg', { count: 1 }) : t('ovx.ssh.sharedPl', { count: shared() })}
            </Show>
            <Show when={!row.own && !row.k.system && shared() === 0}>
              <span class="md:hidden">{t('ovx.ssh.onlyHere')}</span>
            </Show>
            <Show when={row.k.weak}>
              <span class="text-amber-400"> · {t('ovx.ssh.weakKey')}</span>
            </Show>
            <Show when={row.k.options}>
              <span title={row.k.options}> · {t('ovx.ssh.restricted')}</span>
            </Show>
            <Show when={row.k.file === 'authorized_keys2'}> · in authorized_keys2</Show>
          </div>
        </td>
        <td class={`${TD} hidden whitespace-nowrap align-top text-muted md:table-cell`}>{typeLabel(row.k)}</td>
        <td class={`${TD} hidden whitespace-nowrap align-top text-muted lg:table-cell`} title={row.k.fingerprint}>
          <span class="cb-mono">{shortPrint(row.k.fingerprint)}</span>
        </td>
        <td class={`${TD} w-px text-right align-top`}>
          <MoreButton
            label={t('ovx.ssh.actionsFor', { name: row.k.comment || t('ovx.ssh.keyWord') })}
            open={menuAt() !== null && JSON.stringify(menuFor()) === JSON.stringify(at())}
            onOpen={(button) => openMenu(at(), button, 4)}
          />
        </td>
      </tr>
    );
  };

  return (
    <div class="space-y-4">
      <NoticeBar notice={notice()} onClose={() => setNotice(null)} />
      <SectionCard
        title={t('ovx.ssh.title')}
        summary={summary()}
        actions={
          <>
            <Button variant="secondary" size="sm" disabled={busy() || !state()?.helper} onClick={() => void refresh()}>
              {busy() ? t('ovx.ssh.rescanning') : t('ovx.ssh.rescan')}
            </Button>
            <Button variant="primary" size="sm" disabled={!state()?.helper || allPlaces().length === 0} onClick={() => openAdd(null, [])}>
              {t('ovx.ssh.addKey')}
            </Button>
          </>
        }
      >
        <Show when={loadError()}>
          <p class="px-5 py-3 text-sm text-red-400">{loadError()}</p>
        </Show>
        <div class="overflow-x-auto">
          <table class={TABLE}>
            <thead class={THEAD}>
              <tr class="border-b border-border">
                <th class={TH}>{t('ovx.ssh.colUser')}</th>
                <th class={TH}>{t('ovx.ssh.colKey')}</th>
                <th class={`${TH} hidden md:table-cell`}>{t('ovx.ssh.colType')}</th>
                <th class={`${TH} hidden lg:table-cell`}>{t('ovx.ssh.fingerprint')}</th>
                <th class={TH}>
                  <span class="sr-only">{t('ovx.ssh.actions')}</span>
                </th>
              </tr>
            </thead>
            <For
              each={machines()}
              fallback={
                <tbody>
                  <tr>
                    <td colSpan={5} class="px-5 py-10 text-center text-muted">
                      {state() ? t('ovx.ssh.nothingRead') : t('ovx.ssh.loading')}
                    </td>
                  </tr>
                </tbody>
              }
            >
              {(m) => (
                <tbody class="divide-y divide-border border-t border-border">
                  {/* Cells line up with the key rows at every width: columns that hide there must not be spanned here. */}
                  <tr class="bg-[var(--color-bg-surface-alt)]">
                    <td colSpan={2} class="py-2.5 pl-5 pr-2.5">
                      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span class="font-medium text-base-content">{m.name}</span>
                        <span class={META}>
                          {machineKind(m)}
                          <Show when={m.ip}> · {m.ip}</Show>
                          <Show when={m.kind === 'host' && !m.writable}> · {t('ovx.ssh.panelReadOnly')}</Show>
                        </span>
                      </div>
                      <div class="mt-1 text-[13px] md:hidden">
                        <StatusDot tone={access(m).tone}>{access(m).text}</StatusDot>
                      </div>
                      <Show when={m.note && m.state === 'running'}>
                        <div class={`${META} text-amber-400`}>{m.note}</div>
                      </Show>
                    </td>
                    <td class="hidden px-5 text-right text-[13px] md:table-cell lg:hidden">
                      <StatusDot tone={access(m).tone}>{access(m).text}</StatusDot>
                    </td>
                    <td colSpan={2} class="hidden px-5 text-right text-[13px] lg:table-cell">
                      <StatusDot tone={access(m).tone}>{access(m).text}</StatusDot>
                    </td>
                    <td class="w-px py-2 pl-2.5 pr-5 text-right">
                      <Show when={m.state === 'running'}>
                        <MoreButton
                          label={t('ovx.ssh.actionsFor', { name: m.name })}
                          open={menuAt() !== null && JSON.stringify(menuFor()) === JSON.stringify({ kind: 'machine', target: m.target })}
                          onOpen={(button) => openMenu({ kind: 'machine', target: m.target }, button, 3)}
                        />
                      </Show>
                    </td>
                  </tr>
                  <For each={m.users ?? []}>
                    {(user) => (
                      <>
                        <For each={user.keys}>{(k, i) => <KeyRow m={m} user={user} k={k} first={i() === 0} own={false} />}</For>
                        <Show when={user.keys.length === 0}>
                          <tr>
                            <td class={`${TD} whitespace-nowrap font-medium text-base-content`}>{user.name}</td>
                            <td class={`${TD} text-muted`}>
                              {user.readable ? t('ovx.ssh.noKey') : t('ovx.ssh.unreadable')}
                              <Show when={user.name === 'root' && m.sshd?.permitrootlogin === 'no'}>
                                {' '}
                                · {t('ovx.ssh.rootLoginOff')}
                              </Show>
                            </td>
                            <td class={`${TD} hidden md:table-cell`} />
                            <td class={`${TD} hidden lg:table-cell`} />
                            <td class={TD} />
                          </tr>
                        </Show>
                        <For each={user.identities}>
                          {(k) => <KeyRow m={m} user={user} k={k} first={false} own={true} />}
                        </For>
                      </>
                    )}
                  </For>
                </tbody>
              )}
            </For>
          </table>
        </div>
      </SectionCard>

      <ActionMenu position={menuAt()} items={menuItems()} onClose={() => setMenuAt(null)} label={t('ovx.ssh.actions')} />

      <Show when={dialog()?.type === 'add'}>
        <Modal title={addDialogKey() ? t('ovx.ssh.distributeTitle') : t('ovx.ssh.addKey')} onClose={() => setDialog(null)} wide>
          <div class="space-y-4">
            <Show
              when={addDialogKey()}
              fallback={
                <Field
                  label={t('ovx.ssh.publicKey')}
                  hint={t('ovx.ssh.publicKeyHint')}
                >
                  <textarea
                    class={`${INPUT} cb-mono min-h-24 break-all`}
                    value={keyText()}
                    onInput={(e) => onKeyInput(e.currentTarget.value)}
                    placeholder={t('ovx.ssh.keyPlaceholder')}
                    spellcheck={false}
                    autocomplete="off"
                  />
                </Field>
              }
            >
              {(fixed) => (
                <p class="text-sm text-base-content">
                  <span class="font-medium">{fixed().comment || t('ovx.ssh.unnamed')}</span>
                  <span class="text-muted"> · {typeLabel(fixed())}</span>
                </p>
              )}
            </Show>
            <Show when={addPrint()}>
              <p class={`${META} break-all`}>
                {t('ovx.ssh.fingerprint')} <span class="cb-mono">{addPrint()}</span>
              </p>
            </Show>
            <fieldset>
              <legend class="mb-2 text-xs font-medium text-muted">{t('ovx.ssh.mayLoginAs')}</legend>
              <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <For each={allPlaces()}>
                  {(place) => (
                    <label class={`flex items-start gap-2 text-sm ${place.writable && !hasKey(place) ? 'text-base-content' : 'text-muted'}`}>
                      <input
                        type="checkbox"
                        class="mt-0.5"
                        disabled={!place.writable || hasKey(place)}
                        checked={hasKey(place) || !!chosen()[placeId(place)]}
                        onChange={(e) => setChosen((c) => ({ ...c, [placeId(place)]: e.currentTarget.checked }))}
                      />
                      <span>
                        {title(place)}
                        <Show when={hasKey(place)}>
                          <span class="block text-xs text-muted">{t('ovx.ssh.alreadyStored')}</span>
                        </Show>
                        <Show when={!place.writable}>
                          <span class="block text-xs text-muted">{t('ovx.ssh.hostReadOnly')}</span>
                        </Show>
                      </span>
                    </label>
                  )}
                </For>
              </div>
            </fieldset>
          </div>
          <Show when={formError()}>
            <p class="mt-3 text-sm text-red-400">{formError()}</p>
          </Show>
          <div class="mt-5 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
              {t('ovx.ssh.cancel')}
            </Button>
            <Button variant="primary" size="sm" disabled={busy() || addTargets().length === 0 || !KEY_RE.test(addLine())} onClick={() => void add()}>
              {busy() ? t('ovx.ssh.adding') : t('ovx.ssh.add')}
            </Button>
          </div>
        </Modal>
      </Show>

      <Show when={dialog()?.type === 'remove' ? (dialog() as Extract<Dialog, { type: 'remove' }>) : null}>
        {(d) => (
          <Modal title={t('ovx.ssh.removeTitle')} onClose={() => setDialog(null)}>
            <p class="text-sm text-base-content">
              <span class="font-medium">{d().key.comment || t('ovx.ssh.unnamedKey')}</span> {t('ovx.ssh.removeText')}
            </p>
            <ul class="mt-2 space-y-1 text-sm text-base-content">
              <For each={d().places}>{(place) => <li>{title(place)}</li>}</For>
            </ul>
            <p class={`${META} mt-3`}>{t('ovx.ssh.removeNote')}</p>
            <Show when={formError()}>
              <p class="mt-3 text-sm text-red-400">{formError()}</p>
            </Show>
            <div class="mt-5 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
                {t('ovx.ssh.cancel')}
              </Button>
              <Button variant="danger" size="sm" disabled={busy()} onClick={() => void remove(d().key, d().places)}>
                {busy() ? t('ovx.ssh.removing') : t('ovx.ssh.remove')}
              </Button>
            </div>
          </Modal>
        )}
      </Show>

      <Show when={dialog()?.type === 'keygen' ? (dialog() as Extract<Dialog, { type: 'keygen' }>) : null}>
        {(d) => (
          <Modal title={t('ovx.ssh.keygenTitle', { name: machine(d().target)?.name ?? '' })} onClose={() => setDialog(null)}>
            <p class="mb-4 text-sm text-muted">
              {t('ovx.ssh.keygenText')}
            </p>
            <Field label={t('ovx.ssh.colUser')}>
              <select class={INPUT} value={keygenUser()} onChange={(e) => setKeygenUser(e.currentTarget.value)}>
                <For each={keygenUsers(d().target)}>{(u) => <option value={u.name}>{u.name}</option>}</For>
              </select>
            </Field>
            <Show when={formError()}>
              <p class="mt-3 text-sm text-red-400">{formError()}</p>
            </Show>
            <div class="mt-5 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
                {t('ovx.ssh.cancel')}
              </Button>
              <Button variant="primary" size="sm" disabled={busy() || !keygenUser()} onClick={() => void keygen(d().target)}>
                {busy() ? t('ovx.ssh.generating') : t('ovx.ssh.generate')}
              </Button>
            </div>
          </Modal>
        )}
      </Show>

      <Show when={dialog()?.type === 'info' ? machine((dialog() as Extract<Dialog, { type: 'info' }>).target) : null}>
        {(m) => (
          <Modal title={t('ovx.ssh.infoTitle', { name: m().name })} onClose={() => setDialog(null)} wide>
            <dl class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
              <Show when={m().ip}>
                <dt class="text-muted">{t('ovx.ssh.command')}</dt>
                <dd class="space-y-1">
                  <For each={(m().users ?? []).filter((u) => u.keys.length > 0)} fallback={<span class="text-muted">{t('ovx.ssh.noKeyYet')}</span>}>
                    {(u) => (
                      <button
                        type="button"
                        class="cb-mono block text-left text-base-content underline-offset-4 hover:underline"
                        title={t('ovx.ssh.copy')}
                        onClick={() => void copy(`ssh ${u.name}@${m().ip}${m().sshd?.port && m().sshd?.port !== '22' ? ` -p ${m().sshd?.port}` : ''}`, t('ovx.ssh.command'))}
                      >
                        ssh {u.name}@{m().ip}
                        {m().sshd?.port && m().sshd?.port !== '22' ? ` -p ${m().sshd?.port}` : ''}
                      </button>
                    )}
                  </For>
                </dd>
              </Show>
              <dt class="text-muted">{t('ovx.ssh.login')}</dt>
              <dd class="text-base-content">
                {t('ovx.ssh.loginPassword', { state: m().sshd?.passwordauthentication === 'yes' ? t('ovx.ssh.allowed') : t('ovx.ssh.disabled') })} · root{' '}
                {m().sshd?.permitrootlogin === 'no'
                  ? t('ovx.ssh.blocked')
                  : m().sshd?.permitrootlogin === 'yes'
                    ? t('ovx.ssh.allowed')
                    : t('ovx.ssh.accessKeyOnly')}
              </dd>
              <dt class="text-muted">{t('ovx.ssh.fingerprint')}</dt>
              <dd class="space-y-1">
                <For each={m().hostKeys ?? []} fallback={<span class="text-muted">{t('ovx.ssh.noSshdFound')}</span>}>
                  {(k) => (
                    <div class="break-all text-base-content">
                      <span class="text-muted">{typeLabel(k)} </span>
                      <span class="cb-mono">{k.fingerprint}</span>
                    </div>
                  )}
                </For>
              </dd>
            </dl>
            <p class={`${META} mt-4`}>
              {t('ovx.ssh.fingerprintNote')}
            </p>
            <div class="mt-5 flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>
                {t('ovx.ssh.close')}
              </Button>
            </div>
          </Modal>
        )}
      </Show>
    </div>
  );
};
