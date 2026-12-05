import Database from 'lucide-solid/icons/database';
import HardDrive from 'lucide-solid/icons/hard-drive';
import Server from 'lucide-solid/icons/server';

import { ThresholdsTableResourceSection } from './ThresholdsTableResourceSection';
import type { ThresholdsTableSectionProps } from '@/features/alerts/thresholds/thresholdsTableSectionProps';
import { getDiskTemperatureByTypeItems } from '@/features/alerts/thresholds/trueNASDiskTemperature';
import { FACTORY_AGENT_DEFAULTS } from '@/utils/alertThresholdDefaults';
import type { AlertResourceGlobalDefaultFallback } from './alertResourceTableModel';
import { getAlertThresholdsDefaultsSummary } from '@/utils/alertThresholdsSectionPresentation';
import { t } from '@/i18n';

const TRUENAS_SYSTEM_COLUMNS = [
  'CPU %',
  'Memory %',
  'Disk %',
  'Temp °C',
  'Disk R MB/s',
  'Disk W MB/s',
  'Net In MB/s',
  'Net Out MB/s',
];
const TRUENAS_STORAGE_COLUMNS = ['Usage %'];
const TRUENAS_DISK_COLUMNS = ['Temp °C'];
const getTrueNASDiskColumnTooltips = () => ({
  'Temp °C': t('alertc.truenasDiskTempTooltip'),
});
const getTrueNASEmptyMessage = () => t('alertc.truenasEmpty');

export function ThresholdsTableTrueNASTab(props: ThresholdsTableSectionProps) {
  const trueNASDefaults = () => props.tableProps.trueNASDefaults ?? {};
  const trueNASStorageDefaults = () => ({ usage: trueNASDefaults().usage ?? 85 });
  const trueNASDiskDefaults = () => props.tableProps.trueNASDiskDefaults ?? {};
  const toggleDisableAllTrueNAS = () =>
    props.tableProps.setDisableAllTrueNAS(!props.tableProps.disableAllTrueNAS());
  const storageFactoryDefaults = () =>
    props.tableProps.factoryTrueNASDefaults?.usage !== undefined
      ? { usage: props.tableProps.factoryTrueNASDefaults.usage }
      : undefined;
  const setStorageDefaults = (
    value:
      | Record<string, number | undefined>
      | ((prev: Record<string, number | undefined>) => Record<string, number | undefined>),
  ) => {
    if (!props.tableProps.setTrueNASDefaults) return;
    props.tableProps.setTrueNASDefaults((prev) => {
      const next = typeof value === 'function' ? value({ usage: prev.usage }) : value;
      return { ...prev, usage: next.usage ?? 85 };
    });
  };
  const diskTemperatureByType = () =>
    getDiskTemperatureByTypeItems({
      agentDiskTemperature: props.tableProps.agentDefaults.diskTemperature,
      diskTempByType: props.tableProps.diskTempByType,
    });
  // Unset, TrueNAS disks follow Disk temperature by type, so the header names
  // the per-type triggers rather than one number.
  const trueNASDiskDefaultsSummary = () => {
    if (trueNASDiskDefaults().temperature !== undefined) return undefined;
    return getAlertThresholdsDefaultsSummary(
      TRUENAS_DISK_COLUMNS,
      diskTemperatureByType().length > 0 ? {} : { temperature: 0 },
      { ruleItems: diskTemperatureByType() },
    );
  };
  // When the agent Disk Temp default is off, Disk temperature by type is off
  // too, so the unset cell reads Off and switching it on stages a TrueNAS-wide
  // value at the factory disk temperature trigger.
  const trueNASDiskTemperatureFallback = (): Record<string, AlertResourceGlobalDefaultFallback> => {
    const items = diskTemperatureByType();
    return {
      temperature: {
        label: t('alertc.byType'),
        title:
          items.length > 0
            ? t('alertc.truenasFollowsByType', { items: items.join(', ') })
            : t('alertc.truenasOffBecauseAgent'),
        off: items.length === 0,
        enableValue: FACTORY_AGENT_DEFAULTS.diskTemperature,
      },
    };
  };

  return (
    <>
      <ThresholdsTableResourceSection
        {...props}
        id="trueNASSystems"
        title={t('alertc.titleSystems')}
        resources={props.state.trueNASSystemsWithOverrides}
        columns={TRUENAS_SYSTEM_COLUMNS}
        icon={<Server class="w-5 h-5" />}
        typeKey="truenas-system"
        emptyMessage={getTrueNASEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllTrueNAS}
        onToggleGlobalDisable={toggleDisableAllTrueNAS}
        defaults={trueNASDefaults()}
        factoryDefaults={props.tableProps.factoryTrueNASDefaults}
        setGlobalDefaults={props.tableProps.setTrueNASDefaults}
        onResetDefaults={props.tableProps.resetTrueNASDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="trueNASPools"
        title={t('alertc.titlePools')}
        resources={props.state.trueNASPoolsWithOverrides}
        columns={TRUENAS_STORAGE_COLUMNS}
        icon={<Database class="w-5 h-5" />}
        typeKey="truenas-pool"
        emptyMessage={getTrueNASEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllTrueNAS}
        onToggleGlobalDisable={toggleDisableAllTrueNAS}
        defaults={trueNASStorageDefaults()}
        factoryDefaults={storageFactoryDefaults()}
        setGlobalDefaults={setStorageDefaults}
        onResetDefaults={props.tableProps.resetTrueNASDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="trueNASDatasets"
        title={t('alertc.titleDatasets')}
        resources={props.state.trueNASDatasetsWithOverrides}
        columns={TRUENAS_STORAGE_COLUMNS}
        icon={<Database class="w-5 h-5" />}
        typeKey="truenas-dataset"
        emptyMessage={getTrueNASEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllTrueNAS}
        onToggleGlobalDisable={toggleDisableAllTrueNAS}
        defaults={trueNASStorageDefaults()}
        factoryDefaults={storageFactoryDefaults()}
        setGlobalDefaults={setStorageDefaults}
        onResetDefaults={props.tableProps.resetTrueNASDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="trueNASDisks"
        title={t('alertc.titleDisks')}
        resources={props.state.trueNASDisksWithOverrides}
        columns={TRUENAS_DISK_COLUMNS}
        icon={<HardDrive class="w-5 h-5" />}
        typeKey="truenas-disk"
        emptyMessage={getTrueNASEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllTrueNAS}
        onToggleGlobalDisable={toggleDisableAllTrueNAS}
        defaults={trueNASDiskDefaults()}
        defaultsSummary={trueNASDiskDefaultsSummary()}
        globalDefaultFallbacks={trueNASDiskTemperatureFallback()}
        columnTooltips={getTrueNASDiskColumnTooltips()}
        note={t('alertc.truenasDisksNote')}
        factoryDefaults={props.tableProps.factoryTrueNASDiskDefaults}
        setGlobalDefaults={props.tableProps.setTrueNASDiskDefaults}
        onResetDefaults={props.tableProps.resetTrueNASDiskDefaults}
      />
    </>
  );
}
