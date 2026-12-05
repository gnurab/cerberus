import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { t, type I18nMessageKey } from '@/i18n';
import { GuestBackups } from './GuestBackups';
import { GuestConsole } from './GuestConsole';
import {
  ActionMenu,
  FROM_SM,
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
  UsageBar,
  call,
  gib,
  menuPosition,
  type MenuItem,
  type MenuPosition,
  type Notice,
  type Tone,
} from './manageUi';

/*
 * Cerberus guest management: create, configure, power and delete Proxmox VMs
 * and LXC containers. Talks to /api/cerberus/manage/* (admin only).
 */

type GuestKind = 'qemu' | 'lxc';

export interface Guest {
  vmid: number;
  type: GuestKind;
  node: string;
  name?: string;
  status: string;
  maxcpu?: number;
  maxmem?: number;
  mem?: number;
  maxdisk?: number;
  cpu?: number;
  template?: number;
  lock?: string;
}

export interface Storage {
  storage: string;
  content?: string;
  total?: number;
  avail?: number;
  used?: number;
  active?: number;
}

export interface Overview {
  node: string;
  guests: Guest[];
  status?: {
    cpu?: number;
    uptime?: number;
    loadavg?: string[];
    pveversion?: string;
    memory?: { total: number; used: number };
    cpuinfo?: { cpus: number; model?: string };
  };
  storages?: Storage[];
  bridges?: { iface: string }[];
  nextId?: string | number;
}

interface Volume {
  volid: string;
  size?: number;
}

interface ApplianceTemplate {
  template: string;
  headline?: string;
  section?: string;
  os?: string;
}

type DialogState =
  | { type: 'none' }
  | { type: 'create-lxc' }
  | { type: 'create-qemu' }
  | { type: 'images' }
  | { type: 'edit'; guest: Guest }
  | { type: 'console'; guest: Guest }
  | { type: 'backups'; guest: Guest }
  | { type: 'delete'; guest: Guest };

const mib = (bytes?: number) => (bytes ? Math.round(bytes / 1024 ** 2) : 0);
const guestName = (g: Guest) => g.name || String(g.vmid);
const kindLabel = (k: GuestKind) => (k === 'qemu' ? 'VM' : 'Container');
const volName = (volid: string) => volid.split('/').pop() || volid;

export const ProxmoxSection: Component<{
  onData?: (overview: Overview) => void;
  ips?: Record<number, string>;
}> = (sectionProps) => {
  const [overview, setOverview] = createSignal<Overview | null>(null);
  const [loadError, setLoadError] = createSignal('');
  const [notice, setNotice] = createSignal<Notice>(null);
  const [dialog, setDialog] = createSignal<DialogState>({ type: 'none' });
  const [pending, setPending] = createSignal<Record<number, boolean>>({});
  const [submitting, setSubmitting] = createSignal(false);
  const [formError, setFormError] = createSignal('');

  const [templates, setTemplates] = createSignal<Volume[]>([]);
  const [isos, setIsos] = createSignal<Volume[]>([]);
  const [available, setAvailable] = createSignal<ApplianceTemplate[]>([]);
  const [templateFilter, setTemplateFilter] = createSignal('');

  const guests = createMemo(() =>
    (overview()?.guests ?? [])
      .filter((g) => g.node === overview()?.node && !g.template)
      .sort((a, b) => a.vmid - b.vmid),
  );
  const bridges = createMemo(() => (overview()?.bridges ?? []).map((b) => b.iface));
  const storagesFor = (content: string) =>
    (overview()?.storages ?? []).filter((s) => s.active !== 0 && (s.content ?? '').split(',').includes(content));
  const imageStorage = createMemo(() => storagesFor('vztmpl')[0]?.storage ?? storagesFor('iso')[0]?.storage ?? '');

  const load = async () => {
    try {
      const data = await call<Overview>('overview');
      setOverview(data);
      sectionProps.onData?.(data);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  };

  const loadImages = async () => {
    const storage = imageStorage();
    if (!storage) return;
    try {
      const data = await call<{ templates: Volume[]; isos: Volume[] }>(`images?storage=${encodeURIComponent(storage)}`);
      setTemplates(data.templates ?? []);
      setIsos(data.isos ?? []);
    } catch {
      /* shown on the next explicit action */
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void load().then(loadImages);
    timer = setInterval(() => void load(), 5000);
  });
  onCleanup(() => timer && clearInterval(timer));

  /** Wait for an asynchronous Proxmox task and report how it ended. */
  const waitForTask = async (upid: string, label: string) => {
    if (!upid) return;
    setNotice({ kind: 'busy', text: t('ov.pve.taskRunning', { label }) });
    for (let attempt = 0; attempt < 600; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const data = await call<{ task: { status: string; exitstatus?: string } }>(
        `task?upid=${encodeURIComponent(upid)}`,
      );
      if (data.task.status === 'stopped') {
        if (data.task.exitstatus && data.task.exitstatus !== 'OK') {
          throw new Error(t('ov.pve.taskFailed', { label, status: data.task.exitstatus }));
        }
        return;
      }
    }
    throw new Error(t('ov.pve.taskSlow', { label }));
  };

  const run = async (label: string, path: string, body: unknown, vmid?: number) => {
    if (vmid !== undefined) setPending((p) => ({ ...p, [vmid]: true }));
    try {
      const data = await call<{ upid?: string }>(path, body);
      await waitForTask(data.upid ?? '', label);
      setNotice({ kind: 'ok', text: t('ov.pve.taskDone', { label }) });
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      if (vmid !== undefined) setPending((p) => ({ ...p, [vmid]: false }));
      void load();
    }
  };

  const power = (guest: Guest, action: 'start' | 'stop' | 'shutdown' | 'reboot') => {
    const labels: Record<typeof action, I18nMessageKey> = {
      start: 'ov.pve.opStart',
      stop: 'ov.pve.opStop',
      shutdown: 'ov.pve.opShutdown',
      reboot: 'ov.pve.opReboot',
    };
    void run(
      t(labels[action], { name: guestName(guest) }),
      'guest/power',
      { kind: guest.type, vmid: guest.vmid, action },
      guest.vmid,
    ).catch(() => undefined);
  };

  /** Run a dialog submit: keep the dialog open on failure and show why. */
  const submit = async (work: () => Promise<void>) => {
    setFormError('');
    setSubmitting(true);
    try {
      await work();
      setDialog({ type: 'none' });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const openDialog = (next: DialogState) => {
    setFormError('');
    setDialog(next);
    if (next.type === 'create-lxc' || next.type === 'create-qemu' || next.type === 'images') void loadImages();
    if (next.type === 'images' && available().length === 0) {
      void call<{ available: ApplianceTemplate[] }>('aplinfo')
        .then((data) => setAvailable(data.available ?? []))
        .catch((error) => setFormError(error instanceof Error ? error.message : String(error)));
    }
  };

  /* ---------------- dialogs ---------------- */

  const NetworkFields: Component<{ bridge: () => string; setBridge: (v: string) => void }> = (props) => (
    <Field
      label={t('ov.network')}
      hint={bridges().length === 0 ? t('ov.pve.noBridgeHint') : undefined}
    >
      <select class={INPUT} value={props.bridge()} onChange={(e) => props.setBridge(e.currentTarget.value)}>
        <option value="">{t('ov.pve.noNetwork')}</option>
        <For each={bridges()}>{(b) => <option value={b}>{b}</option>}</For>
      </select>
    </Field>
  );

  const CreateLxc: Component = () => {
    const [vmid, setVmid] = createSignal(Number(overview()?.nextId ?? 100));
    const [hostname, setHostname] = createSignal('');
    const [template, setTemplate] = createSignal(templates()[0]?.volid ?? '');
    const [storage, setStorage] = createSignal(storagesFor('rootdir')[0]?.storage ?? '');
    const [disk, setDisk] = createSignal(8);
    const [cores, setCores] = createSignal(1);
    const [memory, setMemory] = createSignal(1024);
    const [password, setPassword] = createSignal('');
    const [sshKey, setSshKey] = createSignal('');
    const [bridge, setBridge] = createSignal(bridges()[0] ?? '');
    const [ip, setIp] = createSignal('dhcp');
    const [gateway, setGateway] = createSignal('');
    const [nesting, setNesting] = createSignal(true);
    const [start, setStart] = createSignal(true);

    const create = () =>
      submit(() =>
        run(t('ov.pve.opCreate', { name: hostname() }), 'guest/create/lxc', {
          vmid: vmid(),
          hostname: hostname().trim(),
          template: template() || templates()[0]?.volid || '',
          storage: storage(),
          diskGiB: disk(),
          cores: cores(),
          memory: memory(),
          swap: 512,
          password: password(),
          sshKey: sshKey(),
          net: { bridge: bridge(), ip: bridge() ? ip().trim() : '', gateway: gateway().trim() },
          nesting: nesting(),
          start: start(),
        }),
      );

    return (
      <Modal title={t('ov.pve.createLxc')} onClose={() => setDialog({ type: 'none' })} wide>
        <Show
          when={templates().length > 0}
          fallback={
            <div class="space-y-3 text-sm text-muted">
              <p>{t('ov.pve.noTemplateYet')}</p>
              <Button variant="primary" size="sm" onClick={() => openDialog({ type: 'images' })}>
                {t('ov.pve.openTemplates')}
              </Button>
            </div>
          }
        >
          <div class="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <input class={INPUT} value={hostname()} onInput={(e) => setHostname(e.currentTarget.value)} placeholder={t('ov.pve.phLxcName')} />
            </Field>
            <Field label="ID">
              <input class={INPUT} type="number" min="100" value={vmid()} onInput={(e) => setVmid(Number(e.currentTarget.value))} />
            </Field>
            <div class="sm:col-span-2">
              <Field label={t('ov.pve.template')}>
                <select class={INPUT} value={template()} onChange={(e) => setTemplate(e.currentTarget.value)}>
                  <For each={templates()}>{(t) => <option value={t.volid}>{volName(t.volid)}</option>}</For>
                </select>
              </Field>
            </div>
            <Field label={t('ov.pve.cpuCores')}>
              <input class={INPUT} type="number" min="1" value={cores()} onInput={(e) => setCores(Number(e.currentTarget.value))} />
            </Field>
            <Field label={t('ov.pve.memoryMb')}>
              <input class={INPUT} type="number" min="64" step="64" value={memory()} onInput={(e) => setMemory(Number(e.currentTarget.value))} />
            </Field>
            <Field label={t('ov.pve.diskGb')}>
              <input class={INPUT} type="number" min="1" value={disk()} onInput={(e) => setDisk(Number(e.currentTarget.value))} />
            </Field>
            <Field label="Storage">
              <select class={INPUT} value={storage()} onChange={(e) => setStorage(e.currentTarget.value)}>
                <For each={storagesFor('rootdir')}>{(s) => <option value={s.storage}>{t('ov.pve.storageFree', { name: s.storage, free: gib(s.avail) })}</option>}</For>
              </select>
            </Field>
            <Field label={t('ov.pve.rootPassword')} hint={t('ov.pve.rootPasswordHint')}>
              <input class={INPUT} type="password" autocomplete="new-password" value={password()} onInput={(e) => setPassword(e.currentTarget.value)} />
            </Field>
            <Field label={t('ov.pve.sshKeyOptional')}>
              <input class={INPUT} value={sshKey()} onInput={(e) => setSshKey(e.currentTarget.value)} placeholder="ssh-ed25519 AAAA…" />
            </Field>
            <NetworkFields bridge={bridge} setBridge={setBridge} />
            <Show when={bridge()}>
              <Field label={t('ov.pve.ipAddress')} hint={t('ov.pve.ipHint')}>
                <input class={INPUT} value={ip()} onInput={(e) => setIp(e.currentTarget.value)} />
              </Field>
              <Show when={ip().trim() !== 'dhcp' && ip().trim() !== ''}>
                <Field label="Gateway">
                  <input class={INPUT} value={gateway()} onInput={(e) => setGateway(e.currentTarget.value)} placeholder="10.0.0.1" />
                </Field>
              </Show>
            </Show>
          </div>
          <div class="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-base-content">
            <label class="flex items-center gap-2">
              <input type="checkbox" checked={nesting()} onChange={(e) => setNesting(e.currentTarget.checked)} />
              {t('ov.pve.nesting')}
            </label>
            <label class="flex items-center gap-2">
              <input type="checkbox" checked={start()} onChange={(e) => setStart(e.currentTarget.checked)} />
              {t('ov.pve.startAfterCreate')}
            </label>
          </div>
          <DialogFooter confirm={t('ov.pve.create')} onConfirm={create} />
        </Show>
      </Modal>
    );
  };

  const CreateQemu: Component = () => {
    const [vmid, setVmid] = createSignal(Number(overview()?.nextId ?? 100));
    const [name, setName] = createSignal('');
    const [storage, setStorage] = createSignal(storagesFor('images')[0]?.storage ?? '');
    const [disk, setDisk] = createSignal(32);
    const [cores, setCores] = createSignal(2);
    const [memory, setMemory] = createSignal(2048);
    const [iso, setIso] = createSignal('');
    const [bridge, setBridge] = createSignal(bridges()[0] ?? '');
    const [start, setStart] = createSignal(false);

    const create = () =>
      submit(() =>
        run(t('ov.pve.opCreate', { name: name() }), 'guest/create/qemu', {
          vmid: vmid(),
          name: name().trim(),
          storage: storage(),
          diskGiB: disk(),
          cores: cores(),
          memory: memory(),
          iso: iso(),
          bridge: bridge(),
          start: start(),
        }),
      );

    return (
      <Modal title={t('ov.pve.createVm')} onClose={() => setDialog({ type: 'none' })} wide>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input class={INPUT} value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder={t('ov.pve.phVmName')} />
          </Field>
          <Field label="ID">
            <input class={INPUT} type="number" min="100" value={vmid()} onInput={(e) => setVmid(Number(e.currentTarget.value))} />
          </Field>
          <div class="sm:col-span-2">
            <Field label={t('ov.pve.installIso')} hint={t('ov.pve.installIsoHint')}>
              <select class={INPUT} value={iso()} onChange={(e) => setIso(e.currentTarget.value)}>
                <option value="">{t('ov.pve.noIso')}</option>
                <For each={isos()}>{(i) => <option value={i.volid}>{volName(i.volid)}</option>}</For>
              </select>
            </Field>
          </div>
          <Field label={t('ov.pve.cpuCores')}>
            <input class={INPUT} type="number" min="1" value={cores()} onInput={(e) => setCores(Number(e.currentTarget.value))} />
          </Field>
          <Field label={t('ov.pve.memoryMb')}>
            <input class={INPUT} type="number" min="64" step="64" value={memory()} onInput={(e) => setMemory(Number(e.currentTarget.value))} />
          </Field>
          <Field label={t('ov.pve.diskGb')}>
            <input class={INPUT} type="number" min="1" value={disk()} onInput={(e) => setDisk(Number(e.currentTarget.value))} />
          </Field>
          <Field label="Storage">
            <select class={INPUT} value={storage()} onChange={(e) => setStorage(e.currentTarget.value)}>
              <For each={storagesFor('images')}>{(s) => <option value={s.storage}>{t('ov.pve.storageFree', { name: s.storage, free: gib(s.avail) })}</option>}</For>
            </select>
          </Field>
          <NetworkFields bridge={bridge} setBridge={setBridge} />
        </div>
        <label class="mt-4 flex items-center gap-2 text-sm text-base-content">
          <input type="checkbox" checked={start()} onChange={(e) => setStart(e.currentTarget.checked)} />
          {t('ov.pve.startAfterCreate')}
        </label>
        <DialogFooter confirm={t('ov.pve.create')} onConfirm={create} />
      </Modal>
    );
  };

  const EditGuest: Component<{ guest: Guest }> = (props) => {
    const [cores, setCores] = createSignal(props.guest.maxcpu ?? 1);
    const [memory, setMemory] = createSignal(mib(props.guest.maxmem));
    const [grow, setGrow] = createSignal(0);

    const save = () =>
      submit(async () => {
        const ref = { kind: props.guest.type, vmid: props.guest.vmid };
        if (cores() !== (props.guest.maxcpu ?? 1) || memory() !== mib(props.guest.maxmem)) {
          await run(t('ov.pve.opConfig', { name: guestName(props.guest) }), 'guest/config', { ...ref, cores: cores(), memory: memory() }, props.guest.vmid);
        }
        if (grow() > 0) {
          await run(t('ov.pve.opResize', { name: guestName(props.guest) }), 'guest/resize', { ...ref, addGiB: grow() }, props.guest.vmid);
        }
      });

    return (
      <Modal title={t('ov.pve.editTitle', { kind: kindLabel(props.guest.type), name: guestName(props.guest) })} onClose={() => setDialog({ type: 'none' })}>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label={t('ov.pve.cpuCores')}>
            <input class={INPUT} type="number" min="1" value={cores()} onInput={(e) => setCores(Number(e.currentTarget.value))} />
          </Field>
          <Field label={t('ov.pve.memoryMb')}>
            <input class={INPUT} type="number" min="64" step="64" value={memory()} onInput={(e) => setMemory(Number(e.currentTarget.value))} />
          </Field>
          <div class="sm:col-span-2">
            <Field label={t('ov.pve.growDisk', { size: gib(props.guest.maxdisk) })} hint={t('ov.pve.growHint')}>
              <input class={INPUT} type="number" min="0" value={grow()} onInput={(e) => setGrow(Number(e.currentTarget.value))} />
            </Field>
          </div>
        </div>
        <Show when={props.guest.type === 'qemu' && props.guest.status === 'running'}>
          <p class="mt-3 text-xs text-muted">
            {t('ov.pve.runningVmHint')}
          </p>
        </Show>
        <DialogFooter confirm={t('ov.pve.save')} onConfirm={save} />
      </Modal>
    );
  };

  const DeleteGuest: Component<{ guest: Guest }> = (props) => {
    const [confirm, setConfirm] = createSignal('');
    const name = () => guestName(props.guest);
    const remove = () =>
      submit(() =>
        run(t('ov.pve.opDelete', { name: name() }), 'guest/delete', { kind: props.guest.type, vmid: props.guest.vmid, confirm: confirm() }, props.guest.vmid),
      );
    return (
      <Modal title={t('ov.pve.deleteTitle', { kind: kindLabel(props.guest.type) })} onClose={() => setDialog({ type: 'none' })}>
        <p class="text-sm text-base-content">
          <strong>{name()}</strong> {t('ov.pve.deleteWarning', { id: props.guest.vmid })}
        </p>
        <Show when={props.guest.status !== 'stopped'}>
          <p class="mt-2 text-sm text-amber-400">{t('ov.guestStillRunning')}</p>
        </Show>
        <div class="mt-4">
          <Field label={t('ov.confirmName', { name: name() })}>
            <input class={INPUT} value={confirm()} onInput={(e) => setConfirm(e.currentTarget.value)} autocomplete="off" />
          </Field>
        </div>
        <DialogFooter
          confirm={t('ov.pve.deleteForever')}
          danger
          disabled={confirm().trim() !== name() || props.guest.status !== 'stopped'}
          onConfirm={remove}
        />
      </Modal>
    );
  };

  const Images: Component = () => {
    const [url, setUrl] = createSignal('');
    const [filename, setFilename] = createSignal('');
    const filtered = createMemo(() => {
      const q = templateFilter().trim().toLowerCase();
      return available()
        .filter((t) => t.section === 'system')
        .filter((t) => !q || t.template.toLowerCase().includes(q) || (t.headline ?? '').toLowerCase().includes(q))
        .slice(0, 40);
    });
    const have = (template: string) => templates().some((t) => volName(t.volid) === template);

    const download = (template: string) =>
      void run(t('ov.pve.opDownload', { name: template }), 'templates/download', { storage: imageStorage(), template })
        .then(loadImages)
        .catch(() => undefined);

    const downloadIso = () => {
      const name = filename().trim() || url().trim().split('/').pop()?.split('?')[0] || '';
      setFormError('');
      void run(t('ov.pve.opDownload', { name }), 'iso/download', { storage: imageStorage(), url: url().trim(), filename: name })
        .then(() => {
          setUrl('');
          setFilename('');
          return loadImages();
        })
        .catch((error) => setFormError(error instanceof Error ? error.message : String(error)));
    };

    return (
      <Modal title={t('ov.pve.imagesTitle')} onClose={() => setDialog({ type: 'none' })} wide>
        <div class="space-y-5">
          <section>
            <h3 class="mb-2 text-sm font-semibold text-base-content">{t('ov.pve.containerTemplates')}</h3>
            <input class={INPUT} placeholder={t('ov.pve.searchTemplates')} value={templateFilter()} onInput={(e) => setTemplateFilter(e.currentTarget.value)} />
            <div class="mt-2 max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border">
              <For each={filtered()} fallback={<p class="p-3 text-sm text-muted">{t('ov.pve.listLoading')}</p>}>
                {(tpl) => (
                  <div class="flex items-center justify-between gap-3 px-3 py-2">
                    <div class="min-w-0">
                      <div class="truncate text-sm text-base-content">{tpl.template}</div>
                      <div class="truncate text-xs text-muted">{tpl.headline}</div>
                    </div>
                    <Show when={!have(tpl.template)} fallback={<span class="shrink-0 text-xs text-emerald-400">{t('ov.pve.present')}</span>}>
                      <Button variant="secondary" size="xs" onClick={() => download(tpl.template)}>
                        {t('ov.pve.download')}
                      </Button>
                    </Show>
                  </div>
                )}
              </For>
            </div>
          </section>
          <section>
            <h3 class="mb-2 text-sm font-semibold text-base-content">{t('ov.pve.isoByUrl')}</h3>
            <div class="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
              <input class={INPUT} placeholder="https://…/image.iso" value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
              <input class={INPUT} placeholder={t('ov.pve.filenameOptional')} value={filename()} onInput={(e) => setFilename(e.currentTarget.value)} />
              <Button variant="secondary" size="sm" disabled={!url().trim()} onClick={downloadIso}>
                {t('ov.pve.download')}
              </Button>
            </div>
            <Show when={isos().length > 0}>
              <ul class="mt-2 space-y-1 text-xs text-muted">
                <For each={isos()}>{(i) => <li>{volName(i.volid)} · {gib(i.size)} GB</li>}</For>
              </ul>
            </Show>
          </section>
          <Show when={formError()}>
            <p class="text-sm text-red-400">{formError()}</p>
          </Show>
        </div>
      </Modal>
    );
  };

  const DialogFooter: Component<{ confirm: string; onConfirm: () => void; danger?: boolean; disabled?: boolean }> = (props) => (
    <>
      <Show when={formError()}>
        <p class="mt-4 text-sm text-red-400">{formError()}</p>
      </Show>
      <div class="mt-5 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'none' })}>
          {t('ov.cancel')}
        </Button>
        <Button
          variant={props.danger ? 'danger' : 'primary'}
          size="sm"
          disabled={submitting() || props.disabled}
          onClick={props.onConfirm}
        >
          {submitting() ? t('ov.pleaseWait') : props.confirm}
        </Button>
      </div>
    </>
  );

  /* ---------------- section ---------------- */

  const statusTone = (status: string): Tone => (status === 'running' ? 'ok' : status === 'stopped' ? 'off' : 'warn');
  const statusLabel = (status: string) =>
    status === 'running' ? t('ov.running') : status === 'stopped' ? t('ov.stopped') : status;

  // One menu for the whole table: rows are rebuilt on every refresh, the menu must not be.
  const [menu, setMenu] = createSignal<{ vmid: number; position: MenuPosition } | null>(null);
  const menuItems = createMemo<MenuItem[]>(() => {
    const g = guests().find((guest) => guest.vmid === menu()?.vmid);
    if (!g) return [];
    const busy = Boolean(pending()[g.vmid]);
    const powerItems: MenuItem[] =
      g.status === 'running'
        ? [
            { label: t('ov.restart'), disabled: busy, onSelect: () => power(g, 'reboot') },
            { label: t('ov.shutdown'), disabled: busy, onSelect: () => power(g, 'shutdown') },
            { label: t('ov.pve.stopNow'), disabled: busy, danger: true, onSelect: () => power(g, 'stop') },
          ]
        : [];
    return [
      ...powerItems,
      { label: t('ov.backups'), divider: powerItems.length > 0, disabled: busy, onSelect: () => openDialog({ type: 'backups', guest: g }) },
      { label: t('ov.pve.edit'), disabled: busy, onSelect: () => openDialog({ type: 'edit', guest: g }) },
      { label: t('ov.delete'), divider: true, danger: true, disabled: busy, onSelect: () => openDialog({ type: 'delete', guest: g }) },
    ];
  });
  const percent = (part?: number, whole?: number) => (part && whole ? (part / whole) * 100 : 0);
  const summary = () => {
    const all = guests();
    if (all.length === 0) return t('ov.pve.noGuests');
    const running = all.filter((g) => g.status === 'running').length;
    return t('ov.pve.summary', {
      running,
      total: all.length,
      vms: all.filter((g) => g.type === 'qemu').length,
      cts: all.filter((g) => g.type === 'lxc').length,
    });
  };

  return (
    <div class="space-y-3">
      <NoticeBar notice={notice()} onClose={() => setNotice(null)} />

      <Show when={overview() && bridges().length === 0}>
        <div class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
          {t('ov.pve.noBridgeBanner')}
        </div>
      </Show>

      <SectionCard
        title={t('ov.pve.title')}
        summary={loadError() ? undefined : summary()}
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => openDialog({ type: 'images' })}>
              {t('ov.pve.imagesTitle')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openDialog({ type: 'create-qemu' })}>
              {t('ov.pve.addVm')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => openDialog({ type: 'create-lxc' })}>
              {t('ov.pve.addLxc')}
            </Button>
          </>
        }
      >
        <Show when={!loadError()} fallback={<p class="px-5 py-6 text-sm text-red-400">{loadError()}</p>}>
          <div class="overflow-x-auto">
            <table class={TABLE}>
              <thead class={THEAD}>
                <tr class="border-b border-border">
                  <th class={TH}>Name</th>
                  <th class={`${TH} ${FROM_SM}`}>Status</th>
                  <th class={`${TH} hidden w-40 md:table-cell`}>CPU</th>
                  <th class={`${TH} hidden w-44 md:table-cell`}>{t('ov.memory')}</th>
                  <th class={`${TH} hidden lg:table-cell`}>{t('ov.pve.disk')}</th>
                  <th class={TH}>
                    <span class="sr-only">{t('ov.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <For
                  each={guests()}
                  fallback={
                    <tr>
                      <td colSpan={6} class="px-5 py-10 text-center text-muted">
                        <Show when={overview()} fallback={t('ov.loading')}>
                          {t('ov.pve.empty')}
                        </Show>
                      </td>
                    </tr>
                  }
                >
                  {(g) => {
                    const running = () => g.status === 'running';
                    return (
                      <tr class={TROW}>
                        <td class={TD}>
                          <div class="font-medium text-base-content">{guestName(g)}</div>
                          <div class={`${META} whitespace-nowrap`}>
                            {kindLabel(g.type)} {g.vmid}
                            <Show when={sectionProps.ips?.[g.vmid]}>
                              <span class="hidden sm:inline"> · {sectionProps.ips?.[g.vmid]}</span>
                            </Show>
                          </div>
                          <div class="mt-1 text-[13px] sm:hidden">
                            <StatusDot tone={statusTone(g.status)}>{statusLabel(g.status)}</StatusDot>
                          </div>
                        </td>
                        <td class={`${TD} ${FROM_SM}`}>
                          <StatusDot tone={statusTone(g.status)}>
                            {statusLabel(g.status)}
                            <Show when={g.lock}>
                              <span class={META}>({g.lock})</span>
                            </Show>
                          </StatusDot>
                        </td>
                        <td class={`${TD} hidden md:table-cell`}>
                          <div class={`${META} tabular-nums`}>
                            {running()
                              ? t(g.maxcpu === 1 ? 'ov.pve.cpuOfSg' : 'ov.pve.cpuOfPl', {
                                  percent: ((g.cpu ?? 0) * 100).toFixed(0),
                                  count: g.maxcpu ?? '–',
                                })
                              : t(g.maxcpu === 1 ? 'ov.pve.coresSg' : 'ov.pve.coresPl', { count: g.maxcpu ?? '–' })}
                          </div>
                          <Show when={running()}>
                            <UsageBar class="mt-1.5" percent={(g.cpu ?? 0) * 100} />
                          </Show>
                        </td>
                        <td class={`${TD} hidden md:table-cell`}>
                          <div class={`${META} tabular-nums`}>
                            {running() ? t('ov.usedOfGb', { used: gib(g.mem), total: gib(g.maxmem) }) : `${gib(g.maxmem)} GB`}
                          </div>
                          <Show when={running()}>
                            <UsageBar class="mt-1.5" percent={percent(g.mem, g.maxmem)} />
                          </Show>
                        </td>
                        <td class={`${TD} hidden whitespace-nowrap tabular-nums text-muted lg:table-cell`}>{gib(g.maxdisk)} GB</td>
                        <td class={TD}>
                          <div class="flex items-center justify-end gap-2">
                            <Show
                              when={running()}
                              fallback={
                                <Button variant="secondary" size="sm" class="whitespace-nowrap" disabled={pending()[g.vmid]} onClick={() => power(g, 'start')}>
                                  {t('ov.pve.start')}
                                </Button>
                              }
                            >
                              <Button variant="secondary" size="sm" class="whitespace-nowrap" onClick={() => openDialog({ type: 'console', guest: g })}>
                                {t('ov.pve.openConsole')}
                              </Button>
                            </Show>
                            <MoreButton
                              label={t('ov.pve.moreActions', { name: guestName(g) })}
                              open={menu()?.vmid === g.vmid}
                              onOpen={(button) =>
                                setMenu(menu()?.vmid === g.vmid ? null : { vmid: g.vmid, position: menuPosition(button, 6) })
                              }
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  }}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </SectionCard>
      <ActionMenu
        label={t('ov.pve.guestActions')}
        position={menuItems().length ? (menu()?.position ?? null) : null}
        items={menuItems()}
        onClose={() => setMenu(null)}
      />

      <Show when={dialog().type === 'create-lxc'}>
        <CreateLxc />
      </Show>
      <Show when={dialog().type === 'create-qemu'}>
        <CreateQemu />
      </Show>
      <Show when={dialog().type === 'images'}>
        <Images />
      </Show>
      <Show when={dialog().type === 'edit' ? (dialog() as { guest: Guest }).guest : undefined} keyed>
        {(guest) => <EditGuest guest={guest} />}
      </Show>
      <Show when={dialog().type === 'console' ? (dialog() as { guest: Guest }).guest : undefined} keyed>
        {(guest) => <GuestConsole guest={guest} onClose={() => setDialog({ type: 'none' })} />}
      </Show>
      <Show when={dialog().type === 'backups' ? (dialog() as { guest: Guest }).guest : undefined} keyed>
        {(guest) => (
          <GuestBackups
            guest={guests().find((g) => g.vmid === guest.vmid) ?? guest}
            run={run}
            onClose={() => setDialog({ type: 'none' })}
          />
        )}
      </Show>
      <Show when={dialog().type === 'delete' ? (dialog() as { guest: Guest }).guest : undefined} keyed>
        {(guest) => <DeleteGuest guest={guest} />}
      </Show>
    </div>
  );
};
