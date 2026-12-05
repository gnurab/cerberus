import { A } from '@solidjs/router';
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type Component, type JSX } from 'solid-js';

import { DockerSection, type DockerHost } from '@/components/cerberus/DockerSection';
import { DatabasesSection, SitesSection, agoText, type Extras } from '@/components/cerberus/ExtrasSections';
import { GitLabSection, type GitLabSummary } from '@/components/cerberus/GitLabSection';
import { LiveDiagram, type DiagramNode } from '@/components/cerberus/LiveDiagram';
import { ProxmoxSection, type Overview as PveOverview } from '@/components/cerberus/ProxmoxSection';
import { ServerSection } from '@/components/cerberus/ServerSection';
import { SshSection, type SshSummary } from '@/components/cerberus/SshSection';
import { call, gib } from '@/components/cerberus/manageUi';
import { Button } from '@/components/shared/Button';
import { t } from '@/i18n';
import { apiFetch } from '@/utils/apiClient';

/*
 * Cerberus start page.
 *
 * First screen (the hero, "split"): one sentence that says how the server is
 * doing, the facts behind it, the load as four figures, and beside it the live
 * drawing of how requests reach the guests. Below it the work area: one area
 * at a time, chosen with the tabs.
 *
 * Motion (tasteskill, references/motion.md): the hero enters once on load, the
 * four figures count up once, the drawing pulses, buttons step and press, the
 * tab pill slides. Nothing moves because the page scrolled.
 */

interface ActiveAlert {
  level?: string;
  acknowledged?: boolean;
}

const TABS = ['gaeste', 'docker', 'webseiten', 'datenbanken', 'sicherung', 'zugang', 'server'] as const;
type TabId = (typeof TABS)[number];

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const uptimeText = (seconds?: number) => {
  if (!seconds) return '';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return t(days === 1 ? 'ov.uptimeDaySg' : 'ov.uptimeDayPl', { days, hours });
  const minutes = Math.floor((seconds % 3600) / 60);
  return t('ov.uptimeHours', { hours, minutes });
};

/** One figure of the hero: counts up once when its value first arrives, then follows it. */
const Stat: Component<{
  label: string;
  value: number | null;
  unit?: string;
  detail: JSX.Element;
  percent?: number;
  tone?: 'warn' | 'bad';
  href?: string;
}> = (props) => {
  const [shown, setShown] = createSignal<number | null>(null);
  let counted = false;
  let frame = 0;
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (value === null) return;
        cancelAnimationFrame(frame);
        if (counted || reducedMotion() || value === 0) {
          counted = true;
          setShown(value);
          return;
        }
        counted = true;
        const start = performance.now();
        const tick = (now: number) => {
          const progress = Math.min(1, (now - start) / 1000);
          setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))));
          if (progress < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
    ),
  );
  onCleanup(() => cancelAnimationFrame(frame));

  const meterTone = () =>
    (props.percent ?? 0) >= 90 ? 'bg-red-500' : (props.percent ?? 0) >= 75 ? 'bg-amber-500' : '';
  const body = (
    <>
      <dt class="cb-label text-muted">{props.label}</dt>
      <dd class="mt-2">
        <span
          class={`cb-stat ${props.tone === 'bad' ? 'text-red-400' : props.tone === 'warn' ? 'text-amber-400' : 'text-base-content'}`}
        >
          {shown() === null ? '–' : shown()}
          <Show when={props.unit && shown() !== null}>
            <span class="ml-1 text-[0.5em] font-normal tracking-normal text-muted">{props.unit}</span>
          </Show>
        </span>
        <Show when={props.percent !== undefined} fallback={<div class="mt-3 h-[2px]" />}>
          <div class="cb-meter mt-3" aria-hidden="true">
            <i class={meterTone()} style={{ transform: `scaleX(${Math.max(0, Math.min(100, props.percent ?? 0)) / 100})` }} />
          </div>
        </Show>
        <div class="mt-2 truncate text-[13px] text-muted">{props.detail}</div>
      </dd>
    </>
  );
  return (
    <Show when={props.href} fallback={<div>{body}</div>}>
      {(href) => (
        <A href={href()} class="block rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500">
          {body}
        </A>
      )}
    </Show>
  );
};

const Overview: Component = () => {
  const [pve, setPve] = createSignal<PveOverview | null>(null);
  const [docker, setDocker] = createSignal<DockerHost[] | null>(null);
  const [alerts, setAlerts] = createSignal<ActiveAlert[] | null>(null);
  const [extras, setExtras] = createSignal<Extras | null>(null);
  const [backups, setBackups] = createSignal<GitLabSummary | null>(null);
  const [sshKeys, setSshKeys] = createSignal<SshSummary | null>(null);

  const fromHash = (): TabId | null => {
    const id = window.location.hash.slice(1) as TabId;
    return TABS.includes(id) ? id : null;
  };
  const [tab, setTab] = createSignal<TabId>(fromHash() ?? 'gaeste');
  const toWork = (smooth: boolean) =>
    document.getElementById('verwaltung')?.scrollIntoView({ behavior: smooth && !reducedMotion() ? 'smooth' : 'auto', block: 'start' });
  const choose = (id: TabId) => {
    setTab(id);
    window.history.replaceState(window.history.state, '', `#${id}`);
  };
  const onHash = () => {
    const id = fromHash();
    if (id) setTab(id);
  };

  const loadAlerts = async () => {
    try {
      const response = await apiFetch('/api/alerts/active');
      if (response.ok) setAlerts(((await response.json()) as ActiveAlert[]) ?? []);
    } catch {
      /* the figure simply keeps its last value */
    }
  };
  const loadExtras = async () => {
    try {
      setExtras(await call<Extras>('extras'));
    } catch {
      /* sections keep their last values */
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  createEffect(() => {
    document.title = `${t('ov.title')} · Cerberus`;
  });
  onMount(() => {
    void loadAlerts();
    void loadExtras();
    timer = setInterval(() => {
      void loadAlerts();
      void loadExtras();
    }, 15000);
    window.addEventListener('hashchange', onHash);
    // A link to one area (…/overview#sicherung) opens at the work area, not at the hero.
    if (fromHash()) requestAnimationFrame(() => toWork(false));
  });
  onCleanup(() => {
    if (timer) clearInterval(timer);
    window.removeEventListener('hashchange', onHash);
  });

  const status = () => pve()?.status;
  const cpuPercent = () => (status()?.cpu ?? 0) * 100;
  const memPercent = () => {
    const memory = status()?.memory;
    return memory?.total ? (memory.used / memory.total) * 100 : 0;
  };
  const storage = createMemo(() => {
    const list = (pve()?.storages ?? []).filter((s) => s.active !== 0 && (s.total ?? 0) > 0);
    const total = list.reduce((sum, s) => sum + (s.total ?? 0), 0);
    const used = list.reduce((sum, s) => sum + (s.used ?? (s.total ?? 0) - (s.avail ?? 0)), 0);
    return { total, used, percent: total ? (used / total) * 100 : 0, count: list.length };
  });
  const guests = createMemo(() => (pve()?.guests ?? []).filter((g) => g.node === pve()?.node && !g.template));
  const guestsRunning = () => guests().filter((g) => g.status === 'running').length;
  const containers = createMemo(() => (docker() ?? []).flatMap((h) => h.containers ?? []));
  const containersRunning = () => containers().filter((c) => c.State === 'running').length;
  const openAlerts = createMemo(() => (alerts() ?? []).filter((a) => !a.acknowledged));
  const sites = createMemo(() => extras()?.sites ?? []);
  const sitesDown = () => sites().filter((s) => !s.ok).length;
  const dbs = createMemo(() => extras()?.databases ?? []);
  const guestIps = createMemo(() => {
    const map: Record<number, string> = {};
    for (const g of extras()?.guests ?? []) map[g.vmid] = g.ip;
    return map;
  });
  const criticalAlerts = () => openAlerts().filter((a) => String(a.level).toLowerCase() === 'critical').length;

  /* ---------------------------------------------------------------- the hero's words */

  const ready = () => pve() !== null && extras() !== null;
  const headline = createMemo(() => {
    if (!ready()) return '';
    if (criticalAlerts() === 1) return t('ov.headCriticalSg');
    if (criticalAlerts() > 1) return t('ov.headCriticalPl', { count: criticalAlerts() });
    if (sitesDown() === 1) return t('ov.headSiteDownSg');
    if (sitesDown() > 1) return t('ov.headSiteDownPl', { count: sitesDown() });
    if ((backups()?.failed ?? 0) === 1) return t('ov.headBackupFailedSg');
    if ((backups()?.failed ?? 0) > 1) return t('ov.headBackupFailedPl', { count: backups()?.failed ?? 0 });
    if (guests().length > 0 && guestsRunning() < guests().length) return t('ov.headGuestsRunning', { running: guestsRunning(), total: guests().length });
    return t('ov.headAllGood');
  });
  const words = createMemo(() => headline().split(' ').filter(Boolean));
  const lead = createMemo(() => {
    if (!ready()) return '';
    const parts: string[] = [];
    if (guests().length) parts.push(t('ov.leadGuests', { running: guestsRunning(), total: guests().length }));
    if (sites().length) parts.push(t('ov.leadSites', { ok: sites().length - sitesDown(), total: sites().length }));
    const first = parts.length ? `${parts.join(', ')}.` : t('ov.leadNoGuests');
    const b = backups();
    const second = !b
      ? ''
      : !b.connected
        ? ` ${t('ov.leadNoGitlab')}`
        : b.lastTime
          ? ` ${t('ov.leadLastBackup', { ago: agoText(b.lastTime).replace(/\.$/, '') })}`
          : ` ${t('ov.leadNothingSaved')}`;
    return first + second;
  });

  /* ---------------------------------------------------------------- the drawing */

  const sources = createMemo<DiagramNode[]>(() =>
    sites().map((s) => ({ label: s.host, icon: 'ui:globe', sub: s.ok ? t('ov.siteReachable') : t('ov.siteNoAnswer') })),
  );
  const targets = createMemo<DiagramNode[]>(() =>
    guests()
      .slice()
      .sort((a, b) => a.vmid - b.vmid)
      .map((g) => ({
        label: g.name || String(g.vmid),
        icon: g.type === 'lxc' ? 'ui:container' : 'ui:monitor',
        sub: g.status === 'running' ? guestIps()[g.vmid] || t('ov.running') : t('ov.stopped'),
      })),
  );
  const diagramAlt = () =>
    t('ov.diagramAlt', { sites: sites().length, node: pve()?.node ?? '', guests: guests().length });

  /* ---------------------------------------------------------------- tabs */

  const tabs = createMemo<{ id: TabId; label: string; count?: string; alert?: boolean }[]>(() => [
    { id: 'gaeste', label: t('ov.tabGuests'), count: pve() ? `${guestsRunning()}/${guests().length}` : undefined },
    { id: 'docker', label: 'Docker', count: docker() ? `${containersRunning()}/${containers().length}` : undefined },
    {
      id: 'webseiten',
      label: t('ov.tabSites'),
      count: extras() ? `${sites().length - sitesDown()}/${sites().length}` : undefined,
      alert: sitesDown() > 0,
    },
    { id: 'datenbanken', label: t('ov.tabDatabases'), count: extras() ? String(dbs().length) : undefined },
    {
      id: 'sicherung',
      label: t('ov.tabBackup'),
      count: backups()?.connected ? `${backups()?.saved}/${backups()?.total}` : undefined,
      alert: (backups()?.failed ?? 0) > 0,
    },
    { id: 'zugang', label: t('ov.tabSshKeys'), count: sshKeys() ? String(sshKeys()?.keys) : undefined, alert: (sshKeys()?.passwordLogins ?? 0) > 0 },
    { id: 'server', label: 'Server' },
  ]);

  // The pill takes the new tab's size at once, starts where the old one was and settles (transform only).
  let tablist: HTMLDivElement | undefined;
  let pill: HTMLSpanElement | undefined;
  let pillAt = { left: 0, width: 0 };
  const placePill = (slide: boolean) => {
    const target = document.getElementById(`tab-${tab()}`);
    if (!target || !pill) return;
    const next = { left: target.offsetLeft, width: target.offsetWidth };
    if (next.width === 0) return;
    pill.classList.remove('is-moving');
    pill.style.width = `${next.width}px`;
    if (slide && pillAt.width > 0 && !reducedMotion()) {
      pill.style.transform = `translateX(${pillAt.left}px) scaleX(${pillAt.width / next.width})`;
      void pill.offsetWidth;
      pill.classList.add('is-moving');
    }
    pill.style.transform = `translateX(${next.left}px)`;
    pillAt = next;
  };
  createEffect(on(tab, () => placePill(true), { defer: true }));
  onMount(() => {
    placePill(false);
    if (tablist) {
      const observer = new ResizeObserver(() => placePill(false));
      for (const child of Array.from(tablist.children)) observer.observe(child);
      observer.observe(tablist);
      onCleanup(() => observer.disconnect());
    }
  });

  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const at = TABS.indexOf(tab());
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? TABS.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    choose(TABS[next]);
    document.getElementById(`tab-${TABS[next]}`)?.focus();
  };

  const Panel: Component<{ id: TabId; children: JSX.Element }> = (panel) => (
    <div
      role="tabpanel"
      id={`panel-${panel.id}`}
      aria-labelledby={`tab-${panel.id}`}
      class="space-y-4"
      classList={{ hidden: tab() !== panel.id }}
    >
      {panel.children}
    </div>
  );

  return (
    <div class="cb-topglow px-4 sm:px-3 lg:px-0">
      <section
        class="grid items-stretch gap-x-6 gap-y-10 pb-12 pt-8 lg:min-h-[calc(100svh-65px)] lg:grid-cols-12 lg:pb-16 lg:pt-14"
        aria-labelledby="hero-h"
      >
        <div class="flex min-w-0 flex-col lg:col-span-5">
          <Show when={ready()} fallback={<h1 id="hero-h" class="sr-only">{t('ov.title')}</h1>}>
            <div class="cb-enter flex flex-1 flex-col">
              <p class="cb-label cb-up text-muted">
                <span class="text-base-content">{pve()?.node}</span>
                <Show when={status()?.uptime}> · {uptimeText(status()?.uptime)}</Show>
              </p>
              <h1 id="hero-h" class="cb-display cb-h1 mt-5 text-base-content" aria-label={headline()}>
                <For each={words()}>
                  {(word, index) => (
                    <>
                      <span class="cb-line" aria-hidden="true">
                        <span class={`cb-i${Math.min(index(), 3)}`}>{word}</span>
                      </span>{' '}
                    </>
                  )}
                </For>
              </h1>
              <p class="cb-lead cb-up cb-i1 mt-6 max-w-[42ch] text-muted">
                {lead()}
              </p>
              <div class="cb-up cb-i2 mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
                <Button variant="primary" size="md" class="h-11 px-5 text-[15px]" onClick={() => toWork(true)}>
                  {t('ov.manageGuests')}
                  <span class="cb-arrow" aria-hidden="true" />
                </Button>
                <A href="/alerts" class="cb-link text-[15px] font-medium text-base-content">
                  {t('ov.viewAlerts')}
                </A>
              </div>

              <dl class="cb-up cb-i3 mt-auto grid grid-cols-2 gap-x-8 gap-y-8 pt-14 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                <Stat
                  label="CPU"
                  value={pve() ? Math.round(cpuPercent()) : null}
                  unit="%"
                  percent={cpuPercent()}
                  detail={status()?.cpuinfo ? t('ov.coresCount', { count: status()?.cpuinfo?.cpus ?? 0 }) : ' '}
                />
                <Stat
                  label={t('ov.memory')}
                  value={pve() ? Math.round(memPercent()) : null}
                  unit="%"
                  percent={memPercent()}
                  detail={status()?.memory ? t('ov.usedOfGb', { used: gib(status()?.memory?.used), total: gib(status()?.memory?.total) }) : ' '}
                />
                <Stat
                  label={t('ov.diskSpace')}
                  value={pve() ? Math.round(storage().percent) : null}
                  unit="%"
                  percent={storage().percent}
                  detail={storage().total ? t('ov.gbFree', { free: gib(storage().total - storage().used) }) : ' '}
                />
                <Stat
                  label={t('ov.alerts')}
                  href="/alerts"
                  value={alerts() ? openAlerts().length : null}
                  tone={criticalAlerts() > 0 ? 'bad' : openAlerts().length > 0 ? 'warn' : undefined}
                  detail={alerts() ? (openAlerts().length === 0 ? t('ov.allQuiet') : criticalAlerts() > 0 ? t('ov.criticalCount', { count: criticalAlerts() }) : t('ov.open')) : ' '}
                />
              </dl>
            </div>
          </Show>
        </div>

        <div class="min-w-0 lg:col-span-6 lg:col-start-7">
          <div class="cb-frame frame h-[420px] sm:h-[520px] lg:h-full lg:min-h-[560px]" classList={{ 'cb-enter': ready() }}>
            <Show when={ready() && targets().length > 0}>
              <div class="cb-settle absolute inset-0">
                <LiveDiagram sources={sources()} core={pve()?.node ?? ''} targets={targets()} alt={diagramAlt()} />
              </div>
            </Show>
          </div>
        </div>
      </section>

      <section id="verwaltung" class="scroll-mt-28 pb-16" aria-labelledby="verwaltung-h">
        <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <h2 id="verwaltung-h" class="cb-display cb-h2 text-base-content">
            {t('ov.management')}
          </h2>
          <div role="tablist" aria-label={t('ov.areas')} class="cb-tabs" onKeyDown={onTabKey} ref={tablist}>
            <span class="cb-tab-ind" ref={pill} aria-hidden="true" />
            {/* The buttons stay the same nodes while their numbers change, so focus and the pill keep their place. */}
            <For each={TABS as readonly TabId[]}>
              {(id) => {
                const entry = () => tabs().find((item) => item.id === id);
                return (
                  <button
                    type="button"
                    role="tab"
                    id={`tab-${id}`}
                    aria-selected={tab() === id ? 'true' : 'false'}
                    aria-controls={`panel-${id}`}
                    tabIndex={tab() === id ? 0 : -1}
                    class="cb-tab"
                    onClick={() => choose(id)}
                  >
                    {entry()?.label}
                    <Show when={entry()?.count}>
                      <span class="font-normal tabular-nums opacity-60">{entry()?.count}</span>
                    </Show>
                    <Show when={entry()?.alert}>
                      <span class="h-1.5 w-1.5 rounded-full bg-red-500" role="img" aria-label={t('ov.needsAttention')} />
                    </Show>
                  </button>
                );
              }}
            </For>
          </div>
        </div>

        <div class="pt-8">
          <Panel id="gaeste">
            <ProxmoxSection onData={setPve} ips={guestIps()} />
          </Panel>
          <Panel id="docker">
            <DockerSection onData={setDocker} />
          </Panel>
          <Panel id="webseiten">
            <SitesSection sites={sites()} loaded={extras() !== null} />
          </Panel>
          <Panel id="datenbanken">
            <DatabasesSection databases={dbs()} loaded={extras() !== null} />
          </Panel>
          <Panel id="sicherung">
            <GitLabSection guests={guests()} node={pve()?.node} onData={setBackups} />
          </Panel>
          <Panel id="zugang">
            <SshSection onData={setSshKeys} />
          </Panel>
          <Panel id="server">
            <ServerSection extras={extras()} />
          </Panel>
        </div>
      </section>
    </div>
  );
};

export default Overview;
