import { Show } from 'solid-js';
import { t } from '@/i18n';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { DestinationSeveritySelect } from '@/components/Alerts/DestinationSeveritySelect';

interface AlertPushDestinationsSectionProps {
  relayLicensed: boolean;
  minimumSeverity?: 'all' | 'critical';
  onMinimumSeverityChange?: (value: 'all' | 'critical') => void;
}

// Pulse Mobile is being retired on 31 March 2027 and is no longer sold, so the
// panel only appears on instances that already have it; there is no upsell.
export function AlertPushDestinationsSection(props: AlertPushDestinationsSectionProps) {
  return (
    <Show when={props.relayLicensed}>
      <SettingsPanel
        title={t('alertf.destinationsPushPanelTitle')}
        description={t('alertf.destinationsPushPanelDescription')}
        class="min-w-0"
        bodyClass=""
      >
        <div class="flex flex-col gap-4">
          <p class="text-sm text-muted">{t('alertf.destinationsPushReadyMessage')}</p>
          <DestinationSeveritySelect
            id="alert-push-minimum-severity"
            value={props.minimumSeverity ?? 'all'}
            includeWarning={false}
            onChange={(value) =>
              props.onMinimumSeverityChange?.(value === 'warning' ? 'all' : value)
            }
            help={t('alertf.destinationsPushMinimumSeverityHelp')}
          />
          <a
            href="/settings/system-relay"
            class="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            {t('alertf.destinationsPushSetupLinkLabel')} →
          </a>
        </div>
      </SettingsPanel>
    </Show>
  );
}
