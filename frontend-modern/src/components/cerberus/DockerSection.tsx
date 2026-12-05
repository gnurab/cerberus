import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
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

/* Cerberus Docker management: containers on the Docker hosts from manage.json. */

interface DockerPort {
  PrivatePort: number;
  PublicPort?: number;
  Type: string;
  IP?: string;
}

export interface DockerContainer {
  Id: string;
  Names: string[];
  Image: string;
  State: string;
  Status: string;
  Ports?: DockerPort[];
}

export interface DockerHost {
  name: string;
  error?: string;
  info?: { NCPU?: number; MemTotal?: number; ServerVersion?: string; ContainersRunning?: number; Containers?: number };
  containers?: DockerContainer[];
}

type DialogState =
  | { type: 'none' }
  | { type: 'create' }
  | { type: 'edit'; container: DockerContainer }
  | { type: 'delete'; container: DockerContainer };

const nameOf = (c: DockerContainer) => (c.Names[0] ?? c.Id.slice(0, 12)).replace(/^\//, '');
const lines = (text: string) =>
  text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);
const portText = (c: DockerContainer) => {
  const seen = new Set<string>();
  for (const p of c.Ports ?? []) {
    seen.add(p.PublicPort ? `${p.PublicPort}→${p.PrivatePort}/${p.Type}` : `${p.PrivatePort}/${p.Type}`);
  }
  return [...seen].join(', ') || '–';
};

export const DockerSection: Component<{ onData?: (hosts: DockerHost[]) => void }> = (sectionProps) => {
  const [hosts, setHosts] = createSignal<DockerHost[]>([]);
  const [selected, setSelected] = createSignal('');
  const [loaded, setLoaded] = createSignal(false);
  const [loadError, setLoadError] = createSignal('');
  const [notice, setNotice] = createSignal<Notice>(null);
  const [dialog, setDialog] = createSignal<DialogState>({ type: 'none' });
  const [pending, setPending] = createSignal<Record<string, boolean>>({});
  const [submitting, setSubmitting] = createSignal(false);
  const [formError, setFormError] = createSignal('');

  const host = createMemo(() => hosts().find((h) => h.name === selected()) ?? hosts()[0]);
  const containers = createMemo(() =>
    [...(host()?.containers ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
  );

  const load = async () => {
    try {
      const data = await call<{ hosts: DockerHost[] }>('docker/overview');
      setHosts(data.hosts ?? []);
      sectionProps.onData?.(data.hosts ?? []);
      setLoadError('');
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setLoaded(true);
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void load();
    timer = setInterval(() => void load(), 5000);
  });
  onCleanup(() => timer && clearInterval(timer));

  const act = async (label: string, id: string, work: () => Promise<unknown>) => {
    setPending((p) => ({ ...p, [id]: true }));
    setNotice({ kind: 'busy', text: `${label} läuft …` });
    try {
      await work();
      setNotice({ kind: 'ok', text: `${label} abgeschlossen.` });
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) });
      throw error;
    } finally {
      setPending((p) => ({ ...p, [id]: false }));
      void load();
    }
  };

  const power = (c: DockerContainer, action: 'start' | 'stop' | 'restart') => {
    const labels = { start: 'Start', stop: 'Stopp', restart: 'Neustart' };
    void act(`${labels[action]} von ${nameOf(c)}`, c.Id, () =>
      call('docker/action', { host: host()?.name, id: c.Id, action }),
    ).catch(() => undefined);
  };

  const submit = async (work: () => Promise<void>) => {
    setFormError('');
    setSubmitting(true);
    try {
      await work();
      setDialog({ type: 'none' });
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setSubmitting(false);
    }
  };

  const openDialog = (next: DialogState) => {
    setFormError('');
    setDialog(next);
  };

  /** Image pulls run on the server as a job; follow it until it ends. */
  const followJob = async (jobId: string, label: string) => {
    for (let attempt = 0; attempt < 900; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const data = await call<{ job: { state: string; step: string; error?: string } }>(
        `docker/job?id=${encodeURIComponent(jobId)}`,
      );
      if (data.job.state === 'error') throw new Error(data.job.error || `${label} fehlgeschlagen`);
      if (data.job.state === 'done') return;
      setNotice({ kind: 'busy', text: `${label}: ${data.job.step}` });
    }
    throw new Error(`${label} dauert ungewöhnlich lange`);
  };

  const DialogFooter: Component<{ confirm: string; onConfirm: () => void; danger?: boolean; disabled?: boolean }> = (
    props,
  ) => (
    <>
      <Show when={formError()}>
        <p class="mt-4 text-sm text-red-400">{formError()}</p>
      </Show>
      <div class="mt-5 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'none' })}>
          Abbrechen
        </Button>
        <Button
          variant={props.danger ? 'danger' : 'primary'}
          size="sm"
          disabled={submitting() || props.disabled}
          onClick={props.onConfirm}
        >
          {submitting() ? 'Bitte warten …' : props.confirm}
        </Button>
      </div>
    </>
  );

  const Create: Component = () => {
    const [name, setName] = createSignal('');
    const [image, setImage] = createSignal('');
    const [ports, setPorts] = createSignal('');
    const [env, setEnv] = createSignal('');
    const [volumes, setVolumes] = createSignal('');
    const [restart, setRestart] = createSignal('unless-stopped');
    const [memory, setMemory] = createSignal(0);
    const [cpus, setCpus] = createSignal(0);
    const [start, setStart] = createSignal(true);

    const create = () =>
      submit(async () => {
        const label = `Erstellen von ${name().trim()}`;
        setNotice({ kind: 'busy', text: `${label} läuft …` });
        try {
          const data = await call<{ job: string }>('docker/create', {
            host: host()?.name,
            name: name().trim(),
            image: image().trim(),
            ports: lines(ports()),
            env: env()
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
            volumes: lines(volumes()),
            restart: restart(),
            memoryMB: memory(),
            cpus: cpus(),
            start: start(),
          });
          await followJob(data.job, label);
          setNotice({ kind: 'ok', text: `${label} abgeschlossen.` });
        } catch (error) {
          setNotice(null);
          throw error;
        } finally {
          void load();
        }
      });

    return (
      <Modal title="Docker-Container erstellen" onClose={() => setDialog({ type: 'none' })} wide>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input class={INPUT} value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="z. B. webserver" />
          </Field>
          <Field label="Image" hint="Wie bei docker run, z. B. nginx:alpine">
            <input class={INPUT} value={image()} onInput={(e) => setImage(e.currentTarget.value)} placeholder="nginx:alpine" />
          </Field>
          <div class="sm:col-span-2">
            <Field label="Ports" hint="Host:Container, mehrere mit Komma – z. B. 8080:80, 8443:443">
              <input class={INPUT} value={ports()} onInput={(e) => setPorts(e.currentTarget.value)} placeholder="8080:80" />
            </Field>
          </div>
          <Field label="Umgebungsvariablen" hint="Eine pro Zeile: NAME=Wert">
            <textarea class={`${INPUT} h-24 font-mono text-xs`} value={env()} onInput={(e) => setEnv(e.currentTarget.value)} />
          </Field>
          <Field label="Volumes" hint="Eine pro Zeile: name:/pfad oder /host/pfad:/pfad">
            <textarea class={`${INPUT} h-24 font-mono text-xs`} value={volumes()} onInput={(e) => setVolumes(e.currentTarget.value)} />
          </Field>
          <Field label="Arbeitsspeicher-Limit (MB)" hint="0 = kein Limit">
            <input class={INPUT} type="number" min="0" step="64" value={memory()} onInput={(e) => setMemory(Number(e.currentTarget.value))} />
          </Field>
          <Field label="CPU-Limit (Kerne)" hint="0 = kein Limit, z. B. 0.5 oder 2">
            <input class={INPUT} type="number" min="0" step="0.1" value={cpus()} onInput={(e) => setCpus(Number(e.currentTarget.value))} />
          </Field>
          <Field label="Neustart-Regel">
            <select class={INPUT} value={restart()} onChange={(e) => setRestart(e.currentTarget.value)}>
              <option value="unless-stopped">Immer, außer manuell gestoppt</option>
              <option value="always">Immer</option>
              <option value="on-failure">Nur bei Absturz</option>
              <option value="no">Nie</option>
            </select>
          </Field>
          <label class="flex items-center gap-2 self-end pb-2 text-sm text-base-content">
            <input type="checkbox" checked={start()} onChange={(e) => setStart(e.currentTarget.checked)} />
            Nach dem Erstellen starten
          </label>
        </div>
        <DialogFooter confirm="Erstellen" disabled={!name().trim() || !image().trim()} onConfirm={create} />
      </Modal>
    );
  };

  const Edit: Component<{ container: DockerContainer }> = (props) => {
    const [memory, setMemory] = createSignal(0);
    const [cpus, setCpus] = createSignal(0);
    const [ready, setReady] = createSignal(false);
    onMount(() => {
      void call<{ memoryMB: number; cpus: number }>(
        `docker/inspect?host=${encodeURIComponent(host()?.name ?? '')}&id=${props.container.Id}`,
      )
        .then((data) => {
          setMemory(data.memoryMB);
          setCpus(data.cpus);
          setReady(true);
        })
        .catch((error) => setFormError(errorText(error)));
    });
    const save = () =>
      submit(() =>
        act(`Ändern von ${nameOf(props.container)}`, props.container.Id, () =>
          call('docker/update', { host: host()?.name, id: props.container.Id, memoryMB: memory(), cpus: cpus() }),
        ),
      );
    return (
      <Modal title={`${nameOf(props.container)} – Limits`} onClose={() => setDialog({ type: 'none' })}>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label="Arbeitsspeicher-Limit (MB)" hint="0 = unverändert lassen">
            <input class={INPUT} type="number" min="0" step="64" value={memory()} onInput={(e) => setMemory(Number(e.currentTarget.value))} />
          </Field>
          <Field label="CPU-Limit (Kerne)" hint="0 = unverändert lassen">
            <input class={INPUT} type="number" min="0" step="0.1" value={cpus()} onInput={(e) => setCpus(Number(e.currentTarget.value))} />
          </Field>
        </div>
        <p class="mt-3 text-xs text-muted">
          Limits greifen sofort, auch bei laufendem Container. Ports, Volumes und Image lassen sich nachträglich nicht
          ändern – dafür den Container neu erstellen.
        </p>
        <DialogFooter confirm="Speichern" disabled={!ready() || (memory() === 0 && cpus() === 0)} onConfirm={save} />
      </Modal>
    );
  };

  const Delete: Component<{ container: DockerContainer }> = (props) => {
    const [confirm, setConfirm] = createSignal('');
    const name = () => nameOf(props.container);
    const running = () => props.container.State === 'running';
    const remove = () =>
      submit(() =>
        act(`Löschen von ${name()}`, props.container.Id, () =>
          call('docker/delete', { host: host()?.name, id: props.container.Id, confirm: confirm() }),
        ),
      );
    return (
      <Modal title="Docker-Container löschen" onClose={() => setDialog({ type: 'none' })}>
        <p class="text-sm text-base-content">
          <strong>{name()}</strong> wird endgültig gelöscht. Benannte Volumes bleiben erhalten, alles andere im
          Container geht verloren.
        </p>
        <Show when={running()}>
          <p class="mt-2 text-sm text-amber-400">Der Container läuft noch. Stoppe ihn zuerst.</p>
        </Show>
        <div class="mt-4">
          <Field label={`Zur Bestätigung den Namen eingeben: ${name()}`}>
            <input class={INPUT} value={confirm()} onInput={(e) => setConfirm(e.currentTarget.value)} autocomplete="off" />
          </Field>
        </div>
        <DialogFooter confirm="Endgültig löschen" danger disabled={confirm().trim() !== name() || running()} onConfirm={remove} />
      </Modal>
    );
  };

  const stateTone = (state: string): Tone =>
    state === 'running' ? 'ok' : state === 'exited' || state === 'created' ? 'off' : 'warn';
  const stateLabel = (state: string) =>
    ({ running: 'läuft', exited: 'gestoppt', created: 'erstellt', paused: 'pausiert', restarting: 'startet neu', dead: 'defekt' })[
      state
    ] ?? state;
  const [menu, setMenu] = createSignal<{ id: string; position: MenuPosition } | null>(null);
  const menuItems = createMemo<MenuItem[]>(() => {
    const c = containers().find((container) => container.Id === menu()?.id);
    if (!c) return [];
    const busy = Boolean(pending()[c.Id]);
    const powerItems: MenuItem[] =
      c.State === 'running'
        ? [
            { label: 'Neu starten', disabled: busy, onSelect: () => power(c, 'restart') },
            { label: 'Stoppen', disabled: busy, danger: true, onSelect: () => power(c, 'stop') },
          ]
        : [];
    return [
      ...powerItems,
      { label: 'Limits ändern', divider: powerItems.length > 0, disabled: busy, onSelect: () => openDialog({ type: 'edit', container: c }) },
      { label: 'Löschen', divider: true, danger: true, disabled: busy, onSelect: () => openDialog({ type: 'delete', container: c }) },
    ];
  });
  const summary = () => {
    const h = host();
    if (!h) return loaded() ? 'Kein Docker-Host eingerichtet' : undefined;
    if (h.error) return undefined;
    const running = containers().filter((c) => c.State === 'running').length;
    const count = containers().length;
    return `${count === 0 ? 'Noch keine Container' : `${running} von ${count} laufen`} · Host ${h.name} · Docker ${h.info?.ServerVersion ?? ''}`;
  };

  return (
    <div class="space-y-3">
      <NoticeBar notice={notice()} onClose={() => setNotice(null)} />

      <SectionCard
        title="Docker"
        summary={summary()}
        actions={
          <>
            <Show when={hosts().length > 1}>
              <select class={`${INPUT} w-auto py-1.5`} value={host()?.name} onChange={(e) => setSelected(e.currentTarget.value)} aria-label="Docker-Host">
                <For each={hosts()}>{(entry) => <option value={entry.name}>{entry.name}</option>}</For>
              </select>
            </Show>
            <Button variant="primary" size="sm" disabled={!host() || Boolean(host()?.error)} onClick={() => openDialog({ type: 'create' })}>
              Container anlegen
            </Button>
          </>
        }
      >
        <Show when={!(loadError() || host()?.error)} fallback={<p class="px-5 py-6 text-sm text-red-400">{loadError() || host()?.error}</p>}>
          <div class="overflow-x-auto">
            <table class={TABLE}>
              <thead class={THEAD}>
                <tr class="border-b border-border">
                  <th class={TH}>Name</th>
                  <th class={TH}>Status</th>
                  <th class={`${TH} hidden md:table-cell`}>Ports</th>
                  <th class={TH}>
                    <span class="sr-only">Aktionen</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                <For
                  each={containers()}
                  fallback={
                    <tr>
                      <td colSpan={4} class="px-5 py-10 text-center text-muted">
                        <Show when={loaded()} fallback="Wird geladen …">
                          <Show when={host()} fallback="Es ist noch kein Docker-Host eingerichtet.">
                            Noch keine Docker-Container. Lege mit „Container anlegen“ den ersten an.
                          </Show>
                        </Show>
                      </td>
                    </tr>
                  }
                >
                  {(c) => (
                    <tr class={TROW}>
                      <td class={TD}>
                        <div class="font-medium text-base-content">{nameOf(c)}</div>
                        <div class={`${META} max-w-[10rem] truncate font-mono sm:max-w-[18rem]`}>{c.Image}</div>
                      </td>
                      <td class={TD}>
                        <StatusDot tone={stateTone(c.State)} title={c.Status}>
                          {stateLabel(c.State)}
                        </StatusDot>
                      </td>
                      <td class={`${TD} hidden font-mono text-[13px] text-muted md:table-cell`}>{portText(c)}</td>
                      <td class={TD}>
                        <div class="flex items-center justify-end gap-2">
                          <Show when={c.State !== 'running'}>
                            <Button variant="secondary" size="sm" disabled={pending()[c.Id]} onClick={() => power(c, 'start')}>
                              Starten
                            </Button>
                          </Show>
                          <MoreButton
                            label={`Weitere Aktionen für ${nameOf(c)}`}
                            open={menu()?.id === c.Id}
                            onOpen={(button) => setMenu(menu()?.id === c.Id ? null : { id: c.Id, position: menuPosition(button, 4) })}
                          />
                        </div>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </SectionCard>
      <ActionMenu
        label="Aktionen für den Container"
        position={menuItems().length ? (menu()?.position ?? null) : null}
        items={menuItems()}
        onClose={() => setMenu(null)}
      />

      <Show when={dialog().type === 'create'}>
        <Create />
      </Show>
      <Show when={dialog().type === 'edit' ? (dialog() as { container: DockerContainer }).container : undefined} keyed>
        {(container) => <Edit container={container} />}
      </Show>
      <Show when={dialog().type === 'delete' ? (dialog() as { container: DockerContainer }).container : undefined} keyed>
        {(container) => <Delete container={container} />}
      </Show>
    </div>
  );
};
