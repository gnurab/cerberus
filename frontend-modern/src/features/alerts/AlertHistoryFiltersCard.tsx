import { FilterBar, filterChipStatusDot, type FilterDef } from '@/components/shared/FilterBar';
import { t } from '@/i18n';
import {
  PLATFORM_ESTATE_COUNTS_STORAGE_KEY,
  deserializePlatformEstateCountsVisibility,
} from '@/features/platformPage/platformEstateOverviewModel';
import { usePersistentSignal } from '@/hooks/usePersistentSignal';
import { STORAGE_KEYS } from '@/utils/localStorage';
import { ALERT_HISTORY_ALL_TIME_FILTER_LABEL } from '@/utils/alertOverviewPresentation';
import type { AlertHistoryRange, AlertSeverityFilter } from './alertHistoryModel';
import type { AlertHistoryState } from './useAlertHistoryState';

interface AlertHistoryFiltersCardProps {
  state: AlertHistoryState;
  isMobile: boolean;
}

export function AlertHistoryFiltersCard(props: AlertHistoryFiltersCardProps) {
  // Same estate-wide preference that gates the platform tables' chip counts,
  // so hiding inventory totals quiets this facet too.
  const [countsVisible] = usePersistentSignal(PLATFORM_ESTATE_COUNTS_STORAGE_KEY, true, {
    deserialize: deserializePlatformEstateCountsVisibility,
  });
  const severityCount = (value: AlertSeverityFilter): number | undefined =>
    countsVisible() && !props.state.loading() && !props.state.historyLoadError()
      ? props.state.countForSeverity(value)
      : undefined;
  const buildFilters = (): FilterDef[] => [
    {
      id: 'alert-period',
      label: t('alertf.history.period'),
      group: 'scope',
      inline: true,
      value: props.state.timeFilter,
      setValue: (value: string) => props.state.setTimeFilter(value as AlertHistoryRange),
      defaultValue: '7d',
      options: () => [
        { value: '24h', label: t('alertf.history.last24h') },
        { value: '7d', label: t('alertf.history.last7d') },
        { value: '30d', label: t('alertf.history.last30d') },
        { value: 'all', label: ALERT_HISTORY_ALL_TIME_FILTER_LABEL },
      ],
    },
    {
      id: 'alert-severity',
      label: t('alertf.c.severity'),
      group: 'status',
      inline: true,
      value: props.state.severityFilter,
      setValue: (value: string) => props.state.setSeverityFilter(value as AlertSeverityFilter),
      defaultValue: 'all',
      options: () => [
        { value: 'all', label: t('alertf.c.all'), count: severityCount('all') },
        {
          value: 'critical',
          label: t('alertf.c.critical'),
          leading: filterChipStatusDot('bg-red-500'),
          tone: 'danger',
          count: severityCount('critical'),
        },
        {
          value: 'warning',
          label: t('alertf.c.warning'),
          leading: filterChipStatusDot('bg-amber-500'),
          tone: 'warning',
          count: severityCount('warning'),
        },
        {
          value: 'info',
          label: t('alertf.c.info'),
          leading: filterChipStatusDot('bg-blue-500'),
          count: severityCount('info'),
        },
      ],
    },
  ];

  return (
    <FilterBar
      role="group"
      ariaLabel={t('alertf.history.filtersAria')}
      isMobile={() => props.isMobile}
      search={{
        value: props.state.searchTerm,
        setValue: props.state.setSearchTerm,
        placeholder: t('alertf.historySearchPlaceholder'),
        historyKey: STORAGE_KEYS.ALERTS_SEARCH_HISTORY,
        clearOnEscape: true,
      }}
      filters={buildFilters()}
      onClearAll={props.state.clearFilters}
      showClearAll={() => props.state.activeFilterCount() > 0}
    />
  );
}
