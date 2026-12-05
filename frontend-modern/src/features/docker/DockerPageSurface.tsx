import { t } from '@/i18n';
import { useLocation, useSearchParams } from '@solidjs/router';
import { Show, lazy, createEffect, createMemo, createSignal } from 'solid-js';
import BoxIcon from 'lucide-solid/icons/box';
import { ButtonLink } from '@/components/shared/Button';
import { getPlatformIcon } from '@/features/platformPage/platformIcon';
import { useUnifiedResources, type UnifiedResourceFacets } from '@/hooks/useUnifiedResources';
import {
  PlatformErrorState,
  PlatformSectionTabs,
  PlatformTableEmptyState,
  PlatformTableLoadingState,
  PlatformTableToolbar,
  type PlatformTableFilterOption,
  withPlatformStatusCounts,
} from '@/features/platformPage/sharedPlatformPage';
import { filterChipStatusDot } from '@/components/shared/FilterBar';
import { DockerAlertsTable } from './DockerAlertsTable';
import { DockerConfigsTable } from './DockerConfigsTable';
import { DockerContainersTable } from './DockerContainersTable';
import { DockerHostsTable } from './DockerHostsTable';
import { DockerImagesTable } from './DockerImagesTable';
import { DockerNetworksTable } from './DockerNetworksTable';
import { DockerSecretsTable } from './DockerSecretsTable';
import { DockerServicesTable } from './DockerServicesTable';
import { DockerStorageUsageTable } from './DockerStorageUsageTable';
import { DockerSwarmNodesTable } from './DockerSwarmNodesTable';
import { DockerTasksTable } from './DockerTasksTable';
import { DockerVolumesTable } from './DockerVolumesTable';
import {
  DOCKER_TAB_SPECS,
  buildDockerPageModel,
  filterDockerStorageResources,
  getDockerPageTabSpecs,
  hasDockerEngineStorageUsage,
  hasDockerStorageInventory,
  hasDockerSwarmEvidence,
  hasDockerSwarmInventory,
  resolveDockerPageTabId,
  type DockerPageModel,
  type DockerPageTabId,
  type DockerStorageFilter,
} from './dockerPageModel';
import {
  DockerHostIdentitiesProvider,
  buildDockerHostIdentities,
  getDockerHostRowName,
  useDockerHostIdentities,
} from './dockerHostIdentity';
import {
  collectOutdatedAgentHosts,
  formatAgentVersionDisplay,
} from '@/features/platformPage/agentVersion';
import { PlatformOutdatedAgentNotice } from '@/features/platformPage/PlatformOutdatedAgentNotice';
import {
  PlatformHostScopedTableTitle,
  createPlatformHostScopeFocus,
} from '@/features/platformPage/PlatformHostScope';
import { collectIdentityConflictHosts } from './dockerIdentityConflict';
import { DockerIdentityConflictNotice } from './DockerIdentityConflictNotice';
import { DockerPortChecksNotice } from './DockerPortChecksNotice';
import { updateStore } from '@/stores/updates';
import {
  buildInfrastructureAgentUpdatesPath,
  buildInfrastructureOnboardingPath,
} from '@/components/Settings/infrastructureWorkspaceModel';
import { DOCKER_QUERY_PARAMS, buildStandalonePath } from '@/routing/resourceLinks';
import { asTrimmedString } from '@/utils/stringUtils';
import { isPulseAgentPlatformResource } from '@/utils/agentResources';
import type { Resource } from '@/types/resource';
import { buildPlatformResourceSearchSuggestions } from '@/features/platformPage/platformSearchSuggestions';

const DOCKER_RESOURCE_QUERY_BY_TAB: Record<Exclude<DockerPageTabId, 'applications'>, string> = {
  overview: 'type=agent,docker-host,vm,system-container,app-container&source=docker',
  images: 'type=agent,docker-host,vm,system-container,app-container,docker-image&source=docker',
  storage: 'type=agent,docker-host,vm,system-container,docker-volume&source=docker',
  networks:
    'type=agent,docker-host,vm,system-container,app-container,docker-service,docker-task,docker-network&source=docker',
  swarm:
    'type=agent,docker-host,vm,system-container,docker-service,docker-task,docker-swarm-node,docker-secret,docker-config&source=docker',
};

const DOCKER_TAB_LABEL_KEYS = {
  overview: 'dock.tab.overview',
  applications: 'dock.tab.applications',
  images: 'dock.tab.images',
  storage: 'dock.tab.storage',
  networks: 'dock.tab.networks',
  swarm: 'dock.tab.swarm',
} as const satisfies Record<DockerPageTabId, string>;

const DockerIcon = getPlatformIcon('docker');
const dockerIcon = () => <DockerIcon class="h-6 w-6 text-slate-400" />;

const DockerApplications = lazy(() =>
  import('./DockerApplications').then((module) => ({ default: module.DockerApplications })),
);

export function DockerPageSurface() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const requestedTab = createMemo<DockerPageTabId>(() => {
    const segment = location.pathname.split('/').filter(Boolean)[1];
    return resolveDockerPageTabId(segment);
  });
  const [navigationResources, setNavigationResources] = createSignal<Resource[]>([]);
  const [resourceFacets, setResourceFacets] = createSignal<UnifiedResourceFacets | null>(null);
  const navigationModel = createMemo(() => buildDockerPageModel(navigationResources()));
  const tabs = createMemo(() => {
    const facets = resourceFacets();
    return facets
      ? getDockerPageTabSpecs(navigationModel(), facets.byType)
      : navigationResources().length > 0
        ? getDockerPageTabSpecs(navigationModel())
        : DOCKER_TAB_SPECS;
  });
  const localizedTabs = createMemo(() =>
    tabs().map((tab) => ({ ...tab, label: t(DOCKER_TAB_LABEL_KEYS[tab.id]) })),
  );
  const activeTab = createMemo<DockerPageTabId>(() =>
    tabs().some((tab) => tab.id === requestedTab()) ? requestedTab() : 'overview',
  );
  const shouldHydrateTab = (tab: DockerPageTabId) => activeTab() === tab;
  const overviewResources = useUnifiedResources({
    query: DOCKER_RESOURCE_QUERY_BY_TAB.overview,
    cacheKey: 'docker-overview',
    initialHydration: 'prefer-ws-then-rest',
    enabled: () => shouldHydrateTab('overview') || shouldHydrateTab('applications'),
    realtimeEnabled: () => shouldHydrateTab('overview') || shouldHydrateTab('applications'),
  });
  const imageResources = useUnifiedResources({
    query: DOCKER_RESOURCE_QUERY_BY_TAB.images,
    cacheKey: 'docker-images',
    initialHydration: 'prefer-ws-then-rest',
    enabled: () => shouldHydrateTab('images'),
    realtimeEnabled: () => shouldHydrateTab('images'),
  });
  const storageResources = useUnifiedResources({
    query: DOCKER_RESOURCE_QUERY_BY_TAB.storage,
    cacheKey: 'docker-storage',
    initialHydration: 'prefer-ws-then-rest',
    enabled: () => shouldHydrateTab('storage'),
    realtimeEnabled: () => shouldHydrateTab('storage'),
  });
  const networkResources = useUnifiedResources({
    query: DOCKER_RESOURCE_QUERY_BY_TAB.networks,
    cacheKey: 'docker-networks',
    initialHydration: 'prefer-ws-then-rest',
    enabled: () => shouldHydrateTab('networks'),
    realtimeEnabled: () => shouldHydrateTab('networks'),
  });
  const swarmResources = useUnifiedResources({
    query: DOCKER_RESOURCE_QUERY_BY_TAB.swarm,
    cacheKey: 'docker-swarm',
    initialHydration: 'prefer-ws-then-rest',
    enabled: () => shouldHydrateTab('swarm'),
    realtimeEnabled: () => shouldHydrateTab('swarm'),
  });
  const resourceState = createMemo(() => {
    switch (activeTab()) {
      case 'images':
        return imageResources;
      case 'storage':
        return storageResources;
      case 'networks':
        return networkResources;
      case 'swarm':
        return swarmResources;
      default:
        return overviewResources;
    }
  });
  const resources = () => resourceState().resources();
  const loading = () => resourceState().loading();
  const error = () => resourceState().error();
  const refetch = () => resourceState().refetch();
  createEffect(() => {
    const state = resourceState();
    setNavigationResources(state.resources());
    const nextFacets = state.facets?.();
    if (nextFacets) setResourceFacets(nextFacets);
  });
  const model = createMemo(() => buildDockerPageModel(resources()));
  const hostIdentities = createMemo(() => buildDockerHostIdentities(model().hosts));

  const hostFilter = createMemo(() => {
    const rawHost = searchParams[DOCKER_QUERY_PARAMS.host];
    return typeof rawHost === 'string' ? rawHost.trim() : '';
  });
  const agentUpdateTargetVersion = createMemo(
    () => updateStore.versionInfo()?.agentUpdateTargetVersion,
  );
  const outdatedAgentHosts = createMemo(() =>
    collectOutdatedAgentHosts(model().hosts, agentUpdateTargetVersion()),
  );
  const identityConflictHosts = createMemo(() => collectIdentityConflictHosts(model().hosts));
  const outdatedAgentUpdatePath = createMemo(() =>
    buildInfrastructureAgentUpdatesPath(outdatedAgentHosts().map((host) => host.agentId)),
  );
  const serverVersionDisplay = createMemo(() =>
    formatAgentVersionDisplay(agentUpdateTargetVersion()),
  );
  const refreshDockerResources = async () => {
    await refetch();
  };
  // Lets the port-check offer notice a container that was started later.
  const containerSignature = createMemo(() =>
    model()
      .containers.map((container) => container.id)
      .sort()
      .join('|'),
  );

  return (
    <DockerHostIdentitiesProvider value={hostIdentities}>
      <div data-testid="docker-page" class="pulse-wide-data-surface space-y-3">
        <PlatformSectionTabs
          tabs={localizedTabs()}
          active={activeTab()}
          ariaLabel={t('dock.page.sectionsAria')}
        />

        <Show
          when={!loading() || model().resources.length > 0}
          fallback={
            <PlatformTableLoadingState
              title={t('dock.page.loadingTitle')}
              description={t('dock.page.loadingDesc')}
            />
          }
        >
          <Show
            when={!error()}
            fallback={
              <PlatformErrorState
                title={t('dock.page.errorTitle')}
                description={t('dock.page.errorDesc')}
                onRefresh={() => void refetch()}
              />
            }
          >
            <Show
              when={model().resources.length > 0}
              fallback={
                <PlatformTableEmptyState
                  icon={dockerIcon()}
                  title={t('dock.page.noHostsTitle')}
                  description={t('dock.page.noHostsDesc')}
                  actions={
                    <ButtonLink
                      href={buildInfrastructureOnboardingPath('docker')}
                      variant="primary"
                      size="sm"
                      class="gap-2"
                    >
                      <BoxIcon class="h-3.5 w-3.5" aria-hidden="true" />
                      {t('dock.page.setup')}
                    </ButtonLink>
                  }
                />
              }
            >
              <DockerIdentityConflictNotice hosts={identityConflictHosts()} />
              <PlatformOutdatedAgentNotice
                hosts={outdatedAgentHosts()}
                targetVersion={serverVersionDisplay()}
                missingLabel={t('dock.page.outdatedMissing')}
                actionHref={outdatedAgentUpdatePath()}
                actionLabel={t('dock.page.openUpgradeCommands')}
              />
              <Show when={activeTab() === 'overview'}>
                <DockerPortChecksNotice
                  containerSignature={containerSignature()}
                  onChecksAdded={() => void refreshDockerResources()}
                />
                <div class="space-y-4">
                  <DockerOverview
                    hosts={model().hosts}
                    hostSourceCount={model().hosts.length}
                    hostFilter={hostFilter()}
                    containers={model().containers}
                    incidents={model().incidents}
                    onLifecycleActionSettled={refreshDockerResources}
                  />
                </div>
              </Show>
              <Show when={activeTab() === 'applications'}>
                <DockerApplications
                  hosts={model().hosts}
                  containers={model().containers}
                  refresh={refreshDockerResources}
                />
              </Show>
              <Show when={activeTab() === 'images'}>
                <DockerImagesTable
                  resources={model().images}
                  relatedContainers={model().containers}
                  emptyIcon={dockerIcon()}
                  emptyTitle={t('dock.page.noImagesTitle')}
                  emptyDescription={t('dock.page.noImagesDesc')}
                />
              </Show>
              <Show when={activeTab() === 'networks'}>
                <DockerNetworksTable
                  resources={model().networks}
                  relatedResources={model().resources}
                  emptyIcon={dockerIcon()}
                  emptyTitle={t('dock.page.noNetworksTitle')}
                  emptyDescription={t('dock.page.noNetworksDesc')}
                />
              </Show>
              <Show when={activeTab() === 'storage'}>
                <DockerStorage model={model()} />
              </Show>
              <Show when={activeTab() === 'swarm'}>
                <DockerSwarm model={model()} />
              </Show>
            </Show>
          </Show>
        </Show>
      </div>
    </DockerHostIdentitiesProvider>
  );
}

export default DockerPageSurface;

const getDockerStorageFilterOptions = (): PlatformTableFilterOption<DockerStorageFilter>[] => [
  { value: 'all', label: t('dock.common.all') },
  {
    value: 'reclaimable',
    label: t('dock.common.reclaimable'),
    tone: 'warning',
    leading: filterChipStatusDot('bg-amber-500'),
  },
  {
    value: 'active',
    label: t('dock.common.active'),
    tone: 'success',
    leading: filterChipStatusDot('bg-emerald-500'),
  },
];

function DockerStorage(props: { model: DockerPageModel }) {
  const hasEngineUsage = createMemo(() => props.model.hosts.some(hasDockerEngineStorageUsage));
  const [search, setSearch] = createSignal('');
  const [storageFilter, setStorageFilter] = createSignal<DockerStorageFilter>('all');
  const storageHosts = createMemo(() => props.model.hosts.filter(hasDockerEngineStorageUsage));
  const searchSuggestions = createMemo(() =>
    buildPlatformResourceSearchSuggestions([...storageHosts(), ...props.model.volumes]),
  );
  const totalRows = createMemo(() => storageHosts().length + props.model.volumes.length);
  // The toolbar governs both stacked tables, so visible rows and chip counts
  // sum the same per-section predicate.
  const countForFilter = (value: DockerStorageFilter): number =>
    filterDockerStorageResources(storageHosts(), search(), value).length +
    filterDockerStorageResources(props.model.volumes, search(), value).length;
  const visibleRows = createMemo(() => countForFilter(storageFilter()));
  const hasActiveFilters = createMemo(
    () => search().trim().length > 0 || storageFilter() !== 'all',
  );
  const resetFilters = () => {
    setSearch('');
    setStorageFilter('all');
  };

  return (
    <Show
      when={hasDockerStorageInventory(props.model)}
      fallback={
        <PlatformTableEmptyState
          icon={dockerIcon()}
          title={t('dock.page.noStorageInvTitle')}
          description={t('dock.page.noStorageInvDesc')}
        />
      }
    >
      <div class="space-y-4">
        <PlatformTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={t('dock.page.searchStorage')}
          searchSuggestions={searchSuggestions}
          status={storageFilter()}
          onStatusChange={setStorageFilter}
          statusOptions={withPlatformStatusCounts(getDockerStorageFilterOptions(), countForFilter)}
          visible={visibleRows()}
          total={totalRows()}
          rowNoun={t('dock.common.rows')}
          hasActiveFilters={hasActiveFilters()}
          onResetFilters={resetFilters}
        />
        <Show when={hasEngineUsage()}>
          <DockerStorageUsageTable
            hosts={props.model.hosts}
            sourceCount={props.model.hosts.length}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noStorageUsageTitle')}
            emptyDescription={t('dock.page.noStorageUsageDesc')}
            showToolbar={false}
            externalSearch={search}
            externalFilter={storageFilter}
          />
        </Show>
        <Show when={props.model.volumes.length > 0}>
          <DockerVolumesTable
            resources={props.model.volumes}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noVolumesTitle')}
            emptyDescription={t('dock.page.noVolumesDesc')}
            showToolbar={false}
            externalSearch={search}
            externalFilter={storageFilter}
          />
        </Show>
      </div>
    </Show>
  );
}

function DockerSwarm(props: { model: DockerPageModel }) {
  const hasSwarmInventory = createMemo(() => hasDockerSwarmInventory(props.model));
  const swarmHosts = createMemo(() => props.model.hosts.filter(hasDockerSwarmEvidence));
  const hasManagerInventory = createMemo(
    () =>
      props.model.services.length > 0 ||
      props.model.tasks.length > 0 ||
      props.model.nodes.length > 0 ||
      props.model.secrets.length > 0 ||
      props.model.configs.length > 0,
  );

  return (
    <Show
      when={hasSwarmInventory()}
      fallback={
        <PlatformTableEmptyState
          icon={dockerIcon()}
          title={t('dock.page.noSwarmInvTitle')}
          description={t('dock.page.noSwarmInvDesc')}
        />
      }
    >
      <div class="space-y-4">
        <DockerHostsTable
          resources={swarmHosts()}
          sourceCount={swarmHosts().length}
          emptyIcon={dockerIcon()}
          emptyTitle={t('dock.page.noSwarmHostsTitle')}
          emptyDescription={t('dock.page.noSwarmHostsDesc')}
          title={t('dock.page.swarmHosts')}
        />
        <Show when={!hasManagerInventory()}>
          <PlatformTableEmptyState
            icon={dockerIcon()}
            title={t('dock.page.noSwarmMgrTitle')}
            description={t('dock.page.noSwarmMgrDesc')}
          />
        </Show>
        <Show when={props.model.services.length > 0}>
          <DockerServicesTable
            resources={props.model.services}
            sourceCount={props.model.services.length}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noSwarmServicesTitle')}
            emptyDescription={t('dock.page.noSwarmServicesDesc')}
          />
        </Show>
        <Show when={props.model.tasks.length > 0}>
          <DockerTasksTable
            resources={props.model.tasks}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noSwarmTasksTitle')}
            emptyDescription={t('dock.page.noSwarmTasksDesc')}
          />
        </Show>
        <Show when={props.model.nodes.length > 0}>
          <DockerSwarmNodesTable
            resources={props.model.nodes}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noSwarmNodesTitle')}
            emptyDescription={t('dock.page.noSwarmNodesDesc')}
          />
        </Show>
        <Show when={props.model.secrets.length > 0}>
          <DockerSecretsTable
            resources={props.model.secrets}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noSwarmSecretsTitle')}
            emptyDescription={t('dock.page.noSwarmSecretsDesc')}
          />
        </Show>
        <Show when={props.model.configs.length > 0}>
          <DockerConfigsTable
            resources={props.model.configs}
            emptyIcon={dockerIcon()}
            emptyTitle={t('dock.page.noSwarmConfigsTitle')}
            emptyDescription={t('dock.page.noSwarmConfigsDesc')}
          />
        </Show>
      </div>
    </Show>
  );
}

const DOCKER_CONTAINERS_SECTION_ID = 'docker-containers-section';

function DockerOverview(props: {
  hosts: ReturnType<typeof buildDockerPageModel>['hosts'];
  hostSourceCount: number;
  hostFilter: string;
  containers: ReturnType<typeof buildDockerPageModel>['containers'];
  incidents: ReturnType<typeof buildDockerPageModel>['incidents'];
  onLifecycleActionSettled?: () => void | Promise<void>;
}) {
  const hostMatchesFilter = (resource: Resource, hostFilter: string): boolean => {
    const normalized = hostFilter.trim();
    if (!normalized) return true;
    return [
      resource.docker?.hostname,
      resource.name,
      resource.displayName,
      resource.id,
      resource.docker?.hostSourceId,
    ].some((candidate) => asTrimmedString(candidate) === normalized);
  };
  const hasMachineInventory = createMemo(() => props.hosts.some(isPulseAgentPlatformResource));
  const hostIdentities = useDockerHostIdentities();
  // A host row narrows the containers table to that host through the URL host
  // scope the table already reads, as a Proxmox node row does for its guests.
  // Every host stays listed so another can be picked; the scoped one is marked.
  const [, setSearchParams] = useSearchParams();
  const isScopedHost = (host: Resource) =>
    props.hostFilter.trim() !== '' && hostMatchesFilter(host, props.hostFilter);
  const scopedHostLabel = createMemo(() => {
    const filter = props.hostFilter.trim();
    if (!filter) return null;
    const scoped = props.hosts.filter(isScopedHost);
    // A bare hostname can select several hosts, and then it is the right label.
    return scoped.length === 1 ? getDockerHostRowName(scoped[0], hostIdentities()).label : filter;
  });
  const containersFocus = createPlatformHostScopeFocus();
  const showHostContainers = (host: Resource) => {
    // Containers name their host by its Docker hostname, unless others share it.
    const scope = hostIdentities().scopeFor(host);
    const value = scope !== '—' ? scope : asTrimmedString(host.name) || host.id;
    const next = isScopedHost(host) ? null : value;
    setSearchParams({ [DOCKER_QUERY_PARAMS.host]: next });
    if (next) {
      requestAnimationFrame(() => {
        if (props.hostFilter.trim() === next) containersFocus.reveal();
      });
    }
  };
  const clearHostScope = () => {
    setSearchParams({ [DOCKER_QUERY_PARAMS.host]: null });
    containersFocus.focus();
  };

  return (
    <div class="space-y-4">
      <DockerHostsTable
        resources={props.hosts}
        sourceCount={props.hostSourceCount}
        emptyIcon={dockerIcon()}
        emptyTitle={t('dock.page.noHostsTitle')}
        emptyDescription={t('dock.page.hostsEmptyDesc')}
        actions={
          <Show when={hasMachineInventory()}>
            <ButtonLink href={buildStandalonePath()} variant="secondary" size="sm">
              {t('dock.page.viewAllMachines')}
            </ButtonLink>
          </Show>
        }
        showToolbar={false}
        containerScope={{
          sectionId: DOCKER_CONTAINERS_SECTION_ID,
          isSelected: isScopedHost,
          onShow: showHostContainers,
        }}
      />
      <section
        id={DOCKER_CONTAINERS_SECTION_ID}
        aria-label={t('dock.common.containers')}
        class="scroll-mt-4"
        data-testid="docker-containers-section"
      >
        <DockerContainersTable
          resources={props.containers}
          hosts={props.hosts}
          title={
            <PlatformHostScopedTableTitle
              noun={t('dock.common.containers')}
              hostLabel={scopedHostLabel()}
              clearLabel={t('dock.page.showAllHosts')}
              onClear={clearHostScope}
              headingId="docker-containers-heading"
              headingRef={containersFocus.setHeading}
            />
          }
          emptyIcon={dockerIcon()}
          emptyTitle={t('dock.page.noContainersTitle')}
          emptyDescription={t('dock.page.noContainersDesc')}
          onLifecycleActionSettled={props.onLifecycleActionSettled}
        />
      </section>
      <Show when={props.incidents.length > 0}>
        <DockerAlertsTable
          incidents={props.incidents}
          emptyIcon={dockerIcon()}
          emptyTitle={t('dock.page.noAlertsTitle')}
          emptyDescription={t('dock.page.noAlertsDesc')}
        />
      </Show>
    </div>
  );
}
