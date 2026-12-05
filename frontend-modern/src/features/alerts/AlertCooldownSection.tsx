import { Show, createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { controlClass, formHelpText, formField, labelClass } from '@/components/shared/Form';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { Toggle } from '@/components/shared/Toggle';

import type { CooldownConfig } from './types';

interface AlertCooldownSectionProps {
  cooldown: CooldownConfig;
  setCooldownEnabled: (value: boolean) => void;
  setCooldownMinutes: (value: string) => void;
  setCooldownMaxAlerts: (value: string) => void;
}

export function AlertCooldownSection(props: AlertCooldownSectionProps) {
  const fieldIdPrefix = `alert-cooldown-${createUniqueId()}`;
  const fieldIds = {
    title: `${fieldIdPrefix}-title`,
    minutes: `${fieldIdPrefix}-minutes`,
    maxAlerts: `${fieldIdPrefix}-max-alerts`,
  };

  return (
    <SettingsPanel
      titleId={fieldIds.title}
      title={t('alertf.configCooldownTitle')}
      description={t('alertf.configCooldownDescription')}
      action={
        <Toggle
          checked={props.cooldown.enabled}
          onChange={(event) => props.setCooldownEnabled(event.currentTarget.checked)}
          containerClass="sm:self-start"
          ariaLabelledBy={fieldIds.title}
          label={
            <span class="text-xs font-medium text-muted">
              {t(props.cooldown.enabled ? 'alertf.c.enabled' : 'alertf.c.disabled')}
            </span>
          }
        />
      }
      class="space-y-4"
      noPadding={!props.cooldown.enabled}
    >
      <Show when={props.cooldown.enabled}>
        <div class="space-y-4">
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div class={formField}>
              <label
                for={fieldIds.minutes}
                class={labelClass('text-xs uppercase tracking-[0.08em]')}
              >
                {t('alertf.configCooldownPeriodLabel')}
              </label>
              <div class="relative">
                <input
                  id={fieldIds.minutes}
                  type="number"
                  min="5"
                  max="120"
                  value={props.cooldown.minutes}
                  onChange={(event) => props.setCooldownMinutes(event.currentTarget.value)}
                  class={controlClass('pr-16')}
                />
                <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">
                  {t('alertf.configCooldownPeriodSuffix')}
                </span>
              </div>
              <p class={`${formHelpText} mt-1`}>{t('alertf.configCooldownPeriodHelp')}</p>
            </div>

            <div class={formField}>
              <label
                for={fieldIds.maxAlerts}
                class={labelClass('text-xs uppercase tracking-[0.08em]')}
              >
                {t('alertf.configCooldownMaxAlertsLabel')}
              </label>
              <div class="relative">
                <input
                  id={fieldIds.maxAlerts}
                  type="number"
                  min="1"
                  max="10"
                  value={props.cooldown.maxAlerts}
                  onChange={(event) => props.setCooldownMaxAlerts(event.currentTarget.value)}
                  class={controlClass('pr-16')}
                />
                <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">
                  {t('alertf.configCooldownMaxAlertsSuffix')}
                </span>
              </div>
              <p class={`${formHelpText} mt-1`}>{t('alertf.configCooldownMaxAlertsHelp')}</p>
            </div>
          </div>
        </div>
      </Show>
    </SettingsPanel>
  );
}
