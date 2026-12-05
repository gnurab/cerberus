import { Show, createSignal, createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { EmailProviderSelect } from '@/components/Alerts/EmailProviderSelect';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { Toggle } from '@/components/shared/Toggle';
import type { UIEmailConfig } from './types';
import { AlertDestinationOffSummary } from './AlertDestinationOffSummary';

interface AlertEmailDestinationsSectionProps {
  config: UIEmailConfig;
  setConfig: (config: UIEmailConfig) => void;
  setHasUnsavedChanges: (value: boolean) => void;
  onTest: () => void;
  testing: boolean;
}

export function AlertEmailDestinationsSection(props: AlertEmailDestinationsSectionProps) {
  const titleId = `alert-email-destinations-${createUniqueId()}-title`;
  const [showSettings, setShowSettings] = createSignal(false);
  let settingsRegion: HTMLDivElement | undefined;
  // The summary's button unmounts as the form renders, so hand keyboard focus
  // to the first revealed control instead of dropping it on the document.
  const revealSettings = () => {
    setShowSettings(true);
    settingsRegion?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  };

  return (
    <SettingsPanel
      titleId={titleId}
      title={t('alertf.destinationsEmailPanelTitle')}
      description={t('alertf.destinationsEmailPanelDescription')}
      action={
        <Toggle
          checked={props.config.enabled}
          onChange={(event) => {
            props.setConfig({
              ...props.config,
              enabled: event.currentTarget.checked,
            });
            props.setHasUnsavedChanges(true);
          }}
          containerClass="sm:self-start"
          ariaLabelledBy={titleId}
          label={
            <span class="text-xs font-medium text-muted">
              {t(props.config.enabled ? 'alertf.c.enabled' : 'alertf.c.disabled')}
            </span>
          }
        />
      }
      class="min-w-0"
      bodyClass=""
    >
      <Show
        when={props.config.enabled || showSettings()}
        fallback={
          <AlertDestinationOffSummary
            message={t('alertf.destinationsEmailOffMessage')}
            onShowSettings={revealSettings}
          />
        }
      >
        <div ref={settingsRegion}>
          <EmailProviderSelect
            config={props.config}
            onChange={(config) => {
              props.setConfig(config);
              props.setHasUnsavedChanges(true);
            }}
            onTest={props.onTest}
            testing={props.testing}
          />
        </div>
      </Show>
    </SettingsPanel>
  );
}
