import { For, Show, type Component } from 'solid-js';

import { t } from '@/i18n';

import { SectionCard } from './manageUi';

/* Read-only overview sections fed by the server-side collector. */

export interface SiteInfo {
  host: string;
  target: string;
  status: number;
  ok: boolean;
  ms: number;
  certDays: number | null;
}

export interface DatabaseInfo {
  kind: string;
  name: string;
  path: string;
  guest: string;
  vmid: number;
  size?: number;
  modified?: number;
  tables?: number;
  lastBackup?: string;
  state: string;
}

export interface Extras {
  available?: boolean;
  collected?: number;
  guests?: { vmid: number; name: string; status: string; ip: string }[];
  databases?: DatabaseInfo[];
  sites?: SiteInfo[];
  forwards?: { port: number; ip: string; targetPort: number; guest: string }[];
  security?: { firewall: boolean; fail2ban: boolean; banned: number; twoFactor: boolean; sshPassword: boolean };
}

export const sizeText = (bytes?: number) => {
  if (!bytes) return '–';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(bytes >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

export const agoText = (unixSeconds?: number) => {
  if (!unixSeconds) return '–';
  const seconds = Math.max(0, Date.now() / 1000 - unixSeconds);
  if (seconds < 90) return t('ovx.extras.justNow');
  if (seconds < 3600) return t('ovx.extras.agoMin', { count: Math.round(seconds / 60) });
  if (seconds < 86400) return t('ovx.extras.agoHours', { count: Math.round(seconds / 3600) });
  const days = Math.round(seconds / 86400);
  return days === 1 ? t('ovx.extras.agoDaySg', { count: days }) : t('ovx.extras.agoDayPl', { count: days });
};

const HEAD = 'whitespace-nowrap px-4 py-2 font-medium';

export const SitesSection: Component<{ sites: SiteInfo[]; loaded: boolean }> = (props) => {
  const down = () => props.sites.filter((s) => !s.ok).length;
  const certClass = (days: number | null) =>
    days === null ? 'text-muted' : days < 7 ? 'text-red-400' : days < 21 ? 'text-amber-400' : 'text-muted';
  return (
    <SectionCard
      title={t('ovx.extras.sites')}
      summary={
        props.sites.length
          ? down()
            ? t('ovx.extras.sitesDown', { down: down(), count: props.sites.length })
            : t('ovx.extras.sitesAllUp', { count: props.sites.length })
          : undefined
      }
    >
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase tracking-wide text-muted">
            <tr class="border-b border-border">
              <th class={HEAD}>{t('ovx.extras.colAddress')}</th>
              <th class={HEAD}>{t('ovx.extras.colStatus')}</th>
              <th class={HEAD}>{t('ovx.extras.colRunsIn')}</th>
              <th class={`${HEAD} text-right`}>{t('ovx.extras.colCert')}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <For
              each={props.sites}
              fallback={
                <tr>
                  <td colSpan={4} class="px-4 py-8 text-center text-muted">
                    {props.loaded ? t('ovx.extras.noSites') : t('ovx.extras.loading')}
                  </td>
                </tr>
              }
            >
              {(site) => (
                <tr class="hover:bg-surface-hover">
                  <td class="px-4 py-2.5">
                    <a
                      href={`https://${site.host}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-medium text-base-content hover:text-blue-400"
                    >
                      {site.host}
                    </a>
                  </td>
                  <td class="px-4 py-2.5">
                    <span class="inline-flex items-center gap-2 whitespace-nowrap text-base-content">
                      <span class={`h-2 w-2 rounded-full ${site.ok ? 'bg-emerald-500' : 'bg-red-500'}`} />
                      {site.ok ? t('ovx.extras.reachable') : site.status ? t('ovx.extras.siteError', { status: site.status }) : t('ovx.extras.noResponse')}
                      <Show when={site.ok}>
                        <span class="text-xs text-muted">{site.ms} ms</span>
                      </Show>
                    </span>
                  </td>
                  <td class="px-4 py-2.5 text-muted">{site.target}</td>
                  <td class={`whitespace-nowrap px-4 py-2.5 text-right text-xs ${certClass(site.certDays)}`}>
                    {site.certDays === null
                      ? '–'
                      : site.certDays === 1
                        ? t('ovx.extras.certDaySg', { count: site.certDays })
                        : t('ovx.extras.certDayPl', { count: site.certDays })}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
};

export const DatabasesSection: Component<{ databases: DatabaseInfo[]; loaded: boolean }> = (props) => {
  const total = () => props.databases.reduce((sum, db) => sum + (db.size ?? 0), 0);
  return (
    <SectionCard
      title={t('ovx.extras.databases')}
      summary={
        props.databases.length
          ? t('ovx.extras.dbSummary', { count: props.databases.length, size: sizeText(total()) })
          : undefined
      }
    >
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase tracking-wide text-muted">
            <tr class="border-b border-border">
              <th class={HEAD}>{t('ovx.extras.colDatabase')}</th>
              <th class={HEAD}>{t('ovx.extras.colRunsIn')}</th>
              <th class={HEAD}>{t('ovx.extras.colSize')}</th>
              <th class={HEAD}>{t('ovx.extras.colModified')}</th>
              <th class={`${HEAD} text-right`}>{t('ovx.extras.colBackup')}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <For
              each={props.databases}
              fallback={
                <tr>
                  <td colSpan={5} class="px-4 py-8 text-center text-muted">
                    {props.loaded
                      ? t('ovx.extras.noDatabases')
                      : t('ovx.extras.loading')}
                  </td>
                </tr>
              }
            >
              {(db) => (
                <tr class="hover:bg-surface-hover">
                  <td class="px-4 py-2.5">
                    <div class="flex items-center gap-2">
                      <span class="font-medium text-base-content">{db.name}</span>
                      <span class="rounded-sm bg-surface-hover px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                        {db.kind}
                      </span>
                    </div>
                    <div class="max-w-[20rem] truncate font-mono text-xs text-muted" title={db.path}>
                      {db.path}
                      <Show when={(db.tables ?? -1) >= 0}>
                        {' '}
                        · {db.tables === 1 ? t('ovx.extras.tablesSg', { count: 1 }) : t('ovx.extras.tablesPl', { count: db.tables ?? 0 })}
                      </Show>
                    </div>
                  </td>
                  <td class="px-4 py-2.5 text-muted">{db.guest}</td>
                  <td class="whitespace-nowrap px-4 py-2.5 text-muted">{db.size ? sizeText(db.size) : db.state}</td>
                  <td class="whitespace-nowrap px-4 py-2.5 text-muted">{agoText(db.modified)}</td>
                  <td class="whitespace-nowrap px-4 py-2.5 text-right text-xs">
                    <Show when={db.lastBackup} fallback={<span class="text-amber-400">{t('ovx.extras.noBackupKnown')}</span>}>
                      <span class="text-muted">{db.lastBackup}</span>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
};
