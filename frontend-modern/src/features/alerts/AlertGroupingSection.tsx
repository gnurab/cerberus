import { Show, createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { formHelpText, formField, labelClass } from '@/components/shared/Form';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { Toggle } from '@/components/shared/Toggle';
import {
  getAlertGroupingCardClass,
  getAlertGroupingCheckboxClass,
} from '@/utils/alertGroupingPresentation';

import type { GroupingConfig } from './types';

interface AlertGroupingSectionProps {
  grouping: GroupingConfig;
  setGroupingEnabled: (value: boolean) => void;
  setGroupingWindow: (value: string) => void;
  setGroupingByNode: (value: boolean) => void;
  setGroupingByGuest: (value: boolean) => void;
}

export function AlertGroupingSection(props: AlertGroupingSectionProps) {
  const fieldIdPrefix = `alert-grouping-${createUniqueId()}`;
  const fieldIds = {
    title: `${fieldIdPrefix}-title`,
    window: `${fieldIdPrefix}-window`,
  };

  return (
    <SettingsPanel
      titleId={fieldIds.title}
      title={t('alertf.configGroupingTitle')}
      description={t('alertf.configGroupingDescription')}
      action={
        <Toggle
          checked={props.grouping.enabled}
          onChange={(event) => props.setGroupingEnabled(event.currentTarget.checked)}
          containerClass="sm:self-start"
          ariaLabelledBy={fieldIds.title}
          label={
            <span class="text-xs font-medium text-muted">
              {t(props.grouping.enabled ? 'alertf.c.enabled' : 'alertf.c.disabled')}
            </span>
          }
        />
      }
      class="space-y-4"
      noPadding={!props.grouping.enabled}
    >
      <Show when={props.grouping.enabled}>
        <div class="space-y-4">
          <div class={formField}>
            <label for={fieldIds.window} class={labelClass('text-xs uppercase tracking-[0.08em]')}>
              {t('alertf.configGroupingWindowLabel')}
            </label>
            <div class="flex items-center gap-3">
              <input
                id={fieldIds.window}
                type="range"
                min="0"
                max="30"
                value={props.grouping.window}
                aria-valuetext={`${props.grouping.window} minutes`}
                onInput={(event) => props.setGroupingWindow(event.currentTarget.value)}
                class="min-h-11 flex-1 cursor-pointer accent-blue-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 sm:min-h-0"
              />
              <div class="w-16 rounded-md bg-surface-alt px-2 py-1 text-center text-sm text-base-content">
                {props.grouping.window} min
              </div>
            </div>
            <p class={`${formHelpText} mt-1`}>{t('alertf.configGroupingWindowHelp')}</p>
          </div>

          <div>
            <span class={`${labelClass('text-xs uppercase tracking-[0.08em]')} mb-2 block`}>
              {t('alertf.configGroupingStrategyLabel')}
            </span>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label class={getAlertGroupingCardClass(props.grouping.byNode ?? false)}>
                <input
                  type="checkbox"
                  checked={props.grouping.byNode}
                  onChange={(event) => props.setGroupingByNode(event.currentTarget.checked)}
                  class="sr-only"
                />
                <div class={getAlertGroupingCheckboxClass(props.grouping.byNode ?? false)}>
                  <Show when={props.grouping.byNode}>
                    <svg
                      aria-hidden="true"
                      class="h-3 w-3 text-white"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      stroke-width="3"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </Show>
                </div>
                <span class="text-sm font-medium text-base-content">
                  {t('alertf.configGroupingByNode')}
                </span>
              </label>

              <label class={getAlertGroupingCardClass(props.grouping.byGuest ?? false)}>
                <input
                  type="checkbox"
                  checked={props.grouping.byGuest}
                  onChange={(event) => props.setGroupingByGuest(event.currentTarget.checked)}
                  class="sr-only"
                />
                <div class={getAlertGroupingCheckboxClass(props.grouping.byGuest ?? false)}>
                  <Show when={props.grouping.byGuest}>
                    <svg
                      aria-hidden="true"
                      class="h-3 w-3 text-white"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      stroke-width="3"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </Show>
                </div>
                <span class="text-sm font-medium text-base-content">
                  {t('alertf.configGroupingByGuest')}
                </span>
              </label>
            </div>
          </div>
        </div>
      </Show>
    </SettingsPanel>
  );
}
