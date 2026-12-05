import { For, Show, createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { controlClass, formField, labelClass } from '@/components/shared/Form';
import { FormSelect } from '@/components/shared/FormSelect';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { Toggle } from '@/components/shared/Toggle';
import {
  getAlertQuietDayButtonClass,
  getAlertQuietSuppressCardClass,
  getAlertQuietSuppressCheckboxClass,
} from '@/utils/alertSchedulePresentation';

import { ALERT_SCHEDULE_DAYS, getAlertScheduleTimezoneOptions } from './useAlertScheduleState';
import { getQuietHoursValidationError, isValidQuietHoursTime } from './helpers';
import type { QuietHoursConfig } from './types';

interface QuietSuppressOption {
  key: keyof QuietHoursConfig['suppress'];
  label: string;
  description: string;
}

interface AlertQuietHoursSectionProps {
  quietHours: QuietHoursConfig;
  quietHourSuppressOptions: QuietSuppressOption[];
  weekdaysOnly: boolean;
  weekendsOnly: boolean;
  setQuietHoursEnabled: (value: boolean) => void;
  setQuietHoursStart: (value: string) => void;
  setQuietHoursEnd: (value: string) => void;
  setQuietHoursTimezone: (value: string) => void;
  toggleQuietDay: (day: keyof QuietHoursConfig['days']) => void;
  setQuietSuppressCategory: (category: keyof QuietHoursConfig['suppress'], value: boolean) => void;
}

const QUIET_DAY_LABEL_KEYS = {
  monday: { short: 'alertf.day.monday.short', full: 'alertf.day.monday' },
  tuesday: { short: 'alertf.day.tuesday.short', full: 'alertf.day.tuesday' },
  wednesday: { short: 'alertf.day.wednesday.short', full: 'alertf.day.wednesday' },
  thursday: { short: 'alertf.day.thursday.short', full: 'alertf.day.thursday' },
  friday: { short: 'alertf.day.friday.short', full: 'alertf.day.friday' },
  saturday: { short: 'alertf.day.saturday.short', full: 'alertf.day.saturday' },
  sunday: { short: 'alertf.day.sunday.short', full: 'alertf.day.sunday' },
} as const;

export function AlertQuietHoursSection(props: AlertQuietHoursSectionProps) {
  const fieldIdPrefix = `alert-quiet-hours-${createUniqueId()}`;
  const fieldIds = {
    title: `${fieldIdPrefix}-title`,
    start: `${fieldIdPrefix}-start`,
    end: `${fieldIdPrefix}-end`,
    timezone: `${fieldIdPrefix}-timezone`,
  };
  const timezoneOptions = () => getAlertScheduleTimezoneOptions(props.quietHours.timezone);
  const validationError = () => getQuietHoursValidationError(props.quietHours);
  const startInvalid = () =>
    props.quietHours.enabled && !isValidQuietHoursTime(props.quietHours.start);
  const endInvalid = () => props.quietHours.enabled && !isValidQuietHoursTime(props.quietHours.end);

  return (
    <SettingsPanel
      titleId={fieldIds.title}
      title={t('alertf.configQuietHoursTitle')}
      description={t('alertf.configQuietHoursDescription')}
      action={
        <Toggle
          checked={props.quietHours.enabled}
          onChange={(event) => props.setQuietHoursEnabled(event.currentTarget.checked)}
          containerClass="sm:self-start"
          ariaLabelledBy={fieldIds.title}
          label={
            <span class="text-xs font-medium text-muted">
              {t(props.quietHours.enabled ? 'alertf.c.enabled' : 'alertf.c.disabled')}
            </span>
          }
        />
      }
      class="space-y-4"
      noPadding={!props.quietHours.enabled}
    >
      <Show when={props.quietHours.enabled}>
        <div class="space-y-4">
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div class={formField}>
              <label for={fieldIds.start} class={labelClass('text-xs uppercase tracking-[0.08em]')}>
                {t('alertf.configQuietHoursStartTimeLabel')}
              </label>
              <input
                id={fieldIds.start}
                type="time"
                value={props.quietHours.start}
                aria-invalid={startInvalid() ? 'true' : undefined}
                onChange={(event) => props.setQuietHoursStart(event.currentTarget.value)}
                class={controlClass('font-mono')}
              />
            </div>
            <div class={formField}>
              <label for={fieldIds.end} class={labelClass('text-xs uppercase tracking-[0.08em]')}>
                {t('alertf.configQuietHoursEndTimeLabel')}
              </label>
              <input
                id={fieldIds.end}
                type="time"
                value={props.quietHours.end}
                aria-invalid={endInvalid() ? 'true' : undefined}
                onChange={(event) => props.setQuietHoursEnd(event.currentTarget.value)}
                class={controlClass('font-mono')}
              />
            </div>
            <FormSelect
              id={fieldIds.timezone}
              label={t('alertf.configQuietHoursTimezoneLabel')}
              labelClass="text-xs uppercase tracking-[0.08em]"
              fieldClass="sm:col-span-2"
              value={props.quietHours.timezone}
              onChange={(event) => props.setQuietHoursTimezone(event.currentTarget.value)}
              selectBaseClass={controlClass('pr-8')}
            >
              <For each={timezoneOptions()}>
                {(timezone) => <option value={timezone}>{timezone}</option>}
              </For>
            </FormSelect>
          </div>

          <Show when={validationError()}>
            {(error) => (
              <p
                role="alert"
                class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
              >
                {error()}
              </p>
            )}
          </Show>

          <div>
            <span class={`${labelClass('text-xs uppercase tracking-[0.08em]')} mb-2 block`}>
              {t('alertf.quiet.days')}
            </span>
            <div class="grid grid-cols-7 gap-1">
              <For each={ALERT_SCHEDULE_DAYS}>
                {(day) => (
                  <button
                    type="button"
                    onClick={() => props.toggleQuietDay(day.id)}
                    title={t(QUIET_DAY_LABEL_KEYS[day.id].full)}
                    aria-label={t(QUIET_DAY_LABEL_KEYS[day.id].full)}
                    aria-pressed={props.quietHours.days[day.id]}
                    class={getAlertQuietDayButtonClass(props.quietHours.days[day.id])}
                  >
                    {t(QUIET_DAY_LABEL_KEYS[day.id].short)}
                  </button>
                )}
              </For>
            </div>
            <p class="mt-2 text-xs text-muted">
              <Show when={props.weekdaysOnly}>{t('alertf.quiet.weekdaysOnly')}</Show>
              <Show when={props.weekendsOnly}>{t('alertf.quiet.weekendsOnly')}</Show>
            </p>
          </div>

          <div class="space-y-3 border-t border-border pt-4">
            <span class={`${labelClass('text-xs uppercase tracking-[0.08em]')} block`}>
              {t('alertf.quiet.suppressCategories')}
            </span>
            <p class="text-xs text-muted">
              {t('alertf.quiet.suppressHelp')}
            </p>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
              <For each={props.quietHourSuppressOptions}>
                {(option) => (
                  <label
                    class={`${getAlertQuietSuppressCardClass(props.quietHours.suppress[option.key])} w-full`}
                  >
                    <input
                      type="checkbox"
                      checked={props.quietHours.suppress[option.key]}
                      onChange={(event) =>
                        props.setQuietSuppressCategory(option.key, event.currentTarget.checked)
                      }
                      class="sr-only"
                    />
                    <div
                      class={getAlertQuietSuppressCheckboxClass(
                        props.quietHours.suppress[option.key],
                      )}
                    >
                      <Show when={props.quietHours.suppress[option.key]}>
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
                    <div>
                      <p class="text-sm font-medium text-base-content">{option.label}</p>
                      <p class="text-xs text-muted">{option.description}</p>
                    </div>
                  </label>
                )}
              </For>
            </div>
          </div>
        </div>
      </Show>
    </SettingsPanel>
  );
}
