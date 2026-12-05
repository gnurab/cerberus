import { t } from '@/i18n';
import type { Component, JSX } from 'solid-js';
import {
  compactDetailRows,
  compactDetailSections,
  makeDetailRow,
  type DetailSection,
} from '@/components/shared/DetailSectionTable';
import { TableCell, TableHead } from '@/components/shared/Table';
import {
  getPlatformTableCellClassForKind,
  getPlatformTableHeadClassForKind,
  withPlatformStatusCounts,
} from '@/features/platformPage/sharedPlatformPage';
import { PlatformAlertsTable } from '@/features/platformPage/PlatformAlertsTable';
import { getPlatformAlertSeverityFilterOptions } from '@/features/platformPage/platformAlertSeverityFilterOptions';
import {
  formatPlatformAlertCode,
  formatPlatformAlertDetailDateTime,
  formatPlatformAlertResourceType,
  formatPlatformAlertStartedAt,
} from '@/utils/alertDetailPresentation';
import {
  formatAlertSeverityLabel,
  getAlertSeverityDetailTone,
} from '@/utils/alertSeverityPresentation';
import {
  filterDockerIncidents,
  type DockerIncidentRow,
  type DockerIncidentSeverityFilter,
} from './dockerPageModel';
import { useDockerHostIdentities, type DockerHostIdentities } from './dockerHostIdentity';

const DOCKER_INCIDENT_STATUS_OPTIONS =
  getPlatformAlertSeverityFilterOptions<DockerIncidentSeverityFilter>();

const buildAlertDetailSections = (
  incident: DockerIncidentRow,
  hostIdentities: DockerHostIdentities,
): DetailSection[] => {
  const docker = incident.resource.docker;
  return compactDetailSections([
    {
      label: t('dock.alerts.alert'),
      rows: compactDetailRows([
        makeDetailRow(t('dock.alerts.severity'), formatAlertSeverityLabel(incident.severity), {
          tone: getAlertSeverityDetailTone(incident.severityBucket),
        }),
        makeDetailRow(t('dock.alerts.signal'), incident.label),
        makeDetailRow('Code', formatPlatformAlertCode(incident.code, 'docker'), {
          title: incident.code,
        }),
      ]),
    },
    {
      label: t('dock.alerts.affected'),
      rows: compactDetailRows([
        makeDetailRow(t('dock.common.name'), incident.resourceName),
        makeDetailRow(t('dock.common.type'), formatPlatformAlertResourceType(incident.resourceType, 'docker')),
        makeDetailRow(t('dock.common.host'), docker?.hostname && hostIdentities.labelFor(incident.resource)),
        makeDetailRow(t('dock.alerts.runtime'), docker?.runtime),
        makeDetailRow(t('dock.alerts.swarmCluster'), docker?.swarm?.clusterName),
        makeDetailRow(t('dock.alerts.resourceId'), incident.resourceId),
      ]),
    },
    {
      label: t('dock.common.source'),
      rows: compactDetailRows([
        makeDetailRow(t('dock.common.started'), formatPlatformAlertDetailDateTime(incident.startedAt)),
        makeDetailRow(t('dock.alerts.provider'), incident.source),
      ]),
    },
    {
      label: t('dock.alerts.action'),
      rows: compactDetailRows([makeDetailRow(t('dock.alerts.recommended'), incident.action)]),
    },
  ]);
};

export const DockerAlertsTable: Component<{
  incidents: DockerIncidentRow[];
  emptyIcon: JSX.Element;
  emptyTitle: string;
  emptyDescription: string;
  showToolbar?: boolean;
}> = (props) => {
  const hostIdentities = useDockerHostIdentities();

  return (
    <PlatformAlertsTable
      platform="docker"
      attrPrefix="docker"
      incidents={props.incidents}
      emptyIcon={props.emptyIcon}
      emptyTitle={props.emptyTitle}
      emptyDescription={props.emptyDescription}
      showToolbar={props.showToolbar}
      searchPlaceholder={t('dock.alerts.search')}
      rowNoun={t('dock.alerts.rowNoun')}
      filteredEmptyNoun={t('dock.alerts.filteredNoun')}
      shellTitle={t('dock.alerts.title')}
      initialStatus={'all' as DockerIncidentSeverityFilter}
      filter={filterDockerIncidents}
      statusOptions={(countForStatus) =>
        withPlatformStatusCounts(DOCKER_INCIDENT_STATUS_OPTIONS, countForStatus)
      }
      resourceColClass="platform-table-mobile-w-30 w-[28%] md:w-[22%]"
      summaryColClass="platform-table-mobile-w-20 w-[25%] md:w-[34%]"
      colspan={6}
      buildDetailSections={(incident) => buildAlertDetailSections(incident, hostIdentities())}
      trailingHeaders={
        <>
          <TableHead
            class={`${getPlatformTableHeadClassForKind('text')} platform-table-mobile-w-15 w-[15%] md:w-[14%]`}
          >
            {t('dock.common.host')}
          </TableHead>
          <TableHead
            class={`${getPlatformTableHeadClassForKind('numeric-value')} platform-table-mobile-w-10 w-[15%] md:w-[10%]`}
          >
            {t('dock.common.started')}
          </TableHead>
          <TableHead
            class={`${getPlatformTableHeadClassForKind('text')} platform-table-narrow-hidden hidden xl:table-cell md:w-[10%]`}
          >
            {t('dock.alerts.action')}
          </TableHead>
        </>
      }
      renderTrailingCells={(incident, now) => {
        const docker = () => incident.resource.docker;
        const hostLabel = () =>
          docker()?.hostname
            ? hostIdentities().labelFor(incident.resource)
            : docker()?.swarm?.clusterName;
        return (
          <>
            <TableCell class={getPlatformTableCellClassForKind('text')}>
              <span
                class="block truncate text-base-content"
                title={[
                  hostLabel(),
                  docker()?.runtime || formatPlatformAlertCode(incident.code, 'docker'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {hostLabel() || '-'}
              </span>
            </TableCell>
            <TableCell
              class={`${getPlatformTableCellClassForKind('numeric-value')} text-base-content`}
            >
              <span title={formatPlatformAlertDetailDateTime(incident.startedAt)}>
                {formatPlatformAlertStartedAt(incident.startedAt, now())}
              </span>
            </TableCell>
            <TableCell
              class={`${getPlatformTableCellClassForKind('text')} platform-table-narrow-hidden hidden text-base-content xl:table-cell`}
            >
              <span class="block truncate" title={incident.action}>
                {incident.action}
              </span>
            </TableCell>
          </>
        );
      }}
    />
  );
};

export default DockerAlertsTable;
