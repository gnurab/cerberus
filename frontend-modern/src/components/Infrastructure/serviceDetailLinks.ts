import { t } from '@/i18n';
import type { Resource } from '@/types/resource';
import { PMG_THRESHOLDS_PATH } from '@/routing/resourceLinks';
import { getPreferredInfrastructureDisplayName } from '@/utils/resourceIdentity';

export type ServiceDetailLink = {
  href: string;
  label: string;
  compactLabel: string;
  ariaLabel: string;
};

export const buildServiceDetailLinks = (resource: Resource): ServiceDetailLink[] => {
  const label = getPreferredInfrastructureDisplayName(resource);

  if (resource.type === 'pmg') {
    return [
      {
        href: PMG_THRESHOLDS_PATH,
        label: t('infra.openPmgThresholds'),
        compactLabel: t('infra.thresholds'),
        ariaLabel: t('infra.openPmgThresholdsFor', { label }),
      },
    ];
  }

  return [];
};
