import { Show } from 'solid-js';
import { t } from '@/i18n';

import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { getAlertConfigEscalationNotifyLabel } from '@/utils/alertConfigPresentation';

import { getQuietHoursValidationError } from './helpers';
import type {
  CooldownConfig,
  EscalationConfig,
  GroupingConfig,
  NotificationDeliveryTarget,
  QuietHoursConfig,
} from './types';

interface QuietSuppressOption {
  key: keyof QuietHoursConfig['suppress'];
  label: string;
  description: string;
}

interface AlertScheduleSummarySectionProps {
  quietHours: QuietHoursConfig;
  cooldown: CooldownConfig;
  grouping: GroupingConfig;
  initialNotify: NotificationDeliveryTarget;
  notifyOnResolve: boolean;
  escalation: EscalationConfig;
  quietHourSuppressOptions: QuietSuppressOption[];
}

export function AlertScheduleSummarySection(props: AlertScheduleSummarySectionProps) {
  const quietHoursValidationError = () => getQuietHoursValidationError(props.quietHours);

  return (
    <SettingsPanel
      title={t('alertf.configSummaryTitle')}
      description={t('alertf.configSummaryDescription')}
      tone="muted"
      padding="lg"
      bodyClass="space-y-1 text-sm text-blue-800 dark:text-blue-300"
      class="lg:col-span-2"
    >
      <Show when={props.quietHours.enabled}>
        <Show
          when={!quietHoursValidationError()}
          fallback={
            <p class="font-medium text-amber-700 dark:text-amber-300">
              {t('alertf.summary.quietIncomplete', { error: quietHoursValidationError() })}
            </p>
          }
        >
          <p>
            {t('alertf.summary.quietHours', {
              start: props.quietHours.start,
              end: props.quietHours.end,
              timezone: props.quietHours.timezone,
            })}
          </p>
        </Show>
      </Show>
      <Show
        when={
          props.quietHours.enabled &&
          !quietHoursValidationError() &&
          (props.quietHours.suppress.performance ||
            props.quietHours.suppress.storage ||
            props.quietHours.suppress.offline)
        }
      >
        <p>
          {t('alertf.summary.suppressing', {
            items: props.quietHourSuppressOptions
              .filter((option) => props.quietHours.suppress[option.key])
              .map((option) => option.label)
              .join(', '),
          })}
        </p>
      </Show>
      <Show when={props.cooldown.enabled}>
        <p>
          {t('alertf.summary.cooldown', {
            minutes: props.cooldown.minutes,
            maxAlerts: props.cooldown.maxAlerts,
          })}
        </p>
      </Show>
      <Show when={props.grouping.enabled}>
        <p>
          {t(
            props.grouping.byNode && props.grouping.byGuest
              ? 'alertf.summary.groupingByBoth'
              : props.grouping.byNode
                ? 'alertf.summary.groupingByNode'
                : props.grouping.byGuest
                  ? 'alertf.summary.groupingByWorkload'
                  : 'alertf.summary.grouping',
            { minutes: props.grouping.window },
          )}
        </p>
      </Show>
      <p>
        {t('alertf.summary.delivery', {
          target:
            props.initialNotify === 'email'
              ? t('alertf.c.email')
              : props.initialNotify === 'webhook'
                ? t('alertf.c.webhooks')
                : getAlertConfigEscalationNotifyLabel(props.initialNotify),
        })}
      </p>
      <Show when={props.notifyOnResolve}>
        <p>{t('alertf.configSummaryRecoveryEnabled')}</p>
      </Show>
      <Show when={props.escalation.enabled && props.escalation.levels.length > 0}>
        <p>
          {t(
            props.escalation.levels.length === 1
              ? 'alertf.summary.escalationSg'
              : 'alertf.summary.escalationPl',
            { count: props.escalation.levels.length },
          )}
        </p>
      </Show>
      <Show
        when={
          !props.quietHours.enabled &&
          !props.cooldown.enabled &&
          !props.grouping.enabled &&
          !props.escalation.enabled
        }
      >
        <p>{t('alertf.configSummaryAllDisabled')}</p>
      </Show>
    </SettingsPanel>
  );
}
