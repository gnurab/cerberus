import { Show, createSignal, createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { TlsVerificationWarningBanner } from '@/components/shared/TlsVerificationWarningBanner';
import { Toggle } from '@/components/shared/Toggle';
import { formControl, formField, formHelpText, labelClass } from '@/components/shared/Form';
import { FormSelect } from '@/components/shared/FormSelect';
import { FormTextarea } from '@/components/shared/FormTextarea';
import { DestinationSeveritySelect } from '@/components/Alerts/DestinationSeveritySelect';
import type { UIAppriseConfig } from './types';
import { AlertDestinationOffSummary } from './AlertDestinationOffSummary';
import {
  ALERT_DESTINATIONS_APPRISE_API_KEY_HEADER_PLACEHOLDER,
  ALERT_DESTINATIONS_APPRISE_CLI_PATH_PLACEHOLDER,
  ALERT_DESTINATIONS_APPRISE_CONFIG_KEY_PLACEHOLDER,
  ALERT_DESTINATIONS_APPRISE_SERVER_URL_PLACEHOLDER,
  ALERT_DESTINATIONS_APPRISE_TARGETS_PLACEHOLDER,
} from '@/utils/alertDestinationsPresentation';

interface AlertAppriseDestinationsSectionProps {
  config: UIAppriseConfig;
  updateApprise: (partial: Partial<UIAppriseConfig>) => void;
  setHasUnsavedChanges: (value: boolean) => void;
  onTest: () => void;
  testing: boolean;
}

export function AlertAppriseDestinationsSection(props: AlertAppriseDestinationsSectionProps) {
  const fieldIdPrefix = `alert-apprise-${createUniqueId()}`;
  const fieldIds = {
    title: `${fieldIdPrefix}-title`,
    targets: `${fieldIdPrefix}-targets`,
    cliPath: `${fieldIdPrefix}-cli-path`,
    serverUrl: `${fieldIdPrefix}-server-url`,
    configKey: `${fieldIdPrefix}-config-key`,
    apiKey: `${fieldIdPrefix}-api-key`,
    apiKeyHeader: `${fieldIdPrefix}-api-key-header`,
    skipTlsVerify: `${fieldIdPrefix}-skip-tls-verify`,
    timeout: `${fieldIdPrefix}-timeout`,
    minimumSeverity: `${fieldIdPrefix}-minimum-severity`,
  };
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
      titleId={fieldIds.title}
      title={t('alertf.destinationsApprisePanelTitle')}
      description={t('alertf.destinationsApprisePanelDescription')}
      action={
        <div class="flex items-center gap-3 sm:self-start">
          <Toggle
            checked={props.config.enabled}
            onChange={(event) => {
              props.updateApprise({ enabled: event.currentTarget.checked });
              props.setHasUnsavedChanges(true);
            }}
            ariaLabelledBy={fieldIds.title}
            label={
              <span class="text-xs font-medium text-muted">
                {t(props.config.enabled ? 'alertf.c.enabled' : 'alertf.c.disabled')}
              </span>
            }
          />
          <Show when={props.config.enabled || showSettings()}>
            <button
              type="button"
              class="min-h-11 rounded-sm border border-blue-500 px-3 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 dark:border-blue-400 dark:text-blue-300 dark:hover:bg-blue-900/25 dark:focus-visible:ring-offset-surface"
              disabled={!props.config.enabled || props.testing}
              onClick={props.onTest}
            >
              {props.testing ? t('alertf.apprise.testing') : t('alertf.apprise.sendTest')}
            </button>
          </Show>
        </div>
      }
      class="min-w-0"
      bodyClass="space-y-4"
    >
      <Show
        when={props.config.enabled || showSettings()}
        fallback={
          <AlertDestinationOffSummary
            message={t('alertf.destinationsAppriseOffMessage')}
            onShowSettings={revealSettings}
          />
        }
      >
        <div ref={settingsRegion} class="space-y-4">
          <FormSelect
            id="alert-apprise-delivery-mode"
            label={t('alertf.destinationsAppriseModeLabel')}
            labelClass="text-xs uppercase tracking-[0.08em]"
            value={props.config.mode}
            onInput={(event) => {
              props.updateApprise({ mode: event.currentTarget.value as 'cli' | 'http' });
              props.setHasUnsavedChanges(true);
            }}
            selectBaseClass={formControl}
            help={t('alertf.destinationsAppriseModeHelp')}
          >
            <option value="cli">{t('alertf.destinationsAppriseModeCliLabel')}</option>
            <option value="http">{t('alertf.destinationsAppriseModeHttpLabel')}</option>
          </FormSelect>

          <FormTextarea
            id={fieldIds.targets}
            label={t('alertf.destinationsAppriseTargetsLabel')}
            labelClass="text-xs uppercase tracking-[0.08em]"
            rows={4}
            textareaBaseClass={`${formControl} min-h-[120px] font-mono`}
            value={props.config.targetsText}
            placeholder={ALERT_DESTINATIONS_APPRISE_TARGETS_PLACEHOLDER}
            onInput={(event) => {
              props.updateApprise({ targetsText: event.currentTarget.value });
              props.setHasUnsavedChanges(true);
            }}
            help={t(
              props.config.mode === 'http'
                ? 'alertf.apprise.targetsHelpHttp'
                : 'alertf.apprise.targetsHelpCli',
            )}
          />

          <DestinationSeveritySelect
            id={fieldIds.minimumSeverity}
            value={props.config.minimumSeverity ?? 'all'}
            onChange={(minimumSeverity) => {
              props.updateApprise({ minimumSeverity });
              props.setHasUnsavedChanges(true);
            }}
          />

          <Show when={props.config.mode === 'cli'}>
            <div class={formField}>
              <label
                for={fieldIds.cliPath}
                class={labelClass('text-xs uppercase tracking-[0.08em]')}
              >
                {t('alertf.destinationsAppriseCliPathLabel')}
              </label>
              <input
                id={fieldIds.cliPath}
                type="text"
                value={props.config.cliPath}
                class={formControl}
                placeholder={ALERT_DESTINATIONS_APPRISE_CLI_PATH_PLACEHOLDER}
                onInput={(event) => {
                  props.updateApprise({ cliPath: event.currentTarget.value });
                  props.setHasUnsavedChanges(true);
                }}
              />
              <p class={formHelpText}>{t('alertf.destinationsAppriseCliPathHelp')}</p>
            </div>
          </Show>

          <Show when={props.config.mode === 'http'}>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div class={`${formField} sm:col-span-2`}>
                <label
                  for={fieldIds.serverUrl}
                  class={labelClass('text-xs uppercase tracking-[0.08em]')}
                >
                  {t('alertf.destinationsAppriseServerUrlLabel')}
                </label>
                <input
                  id={fieldIds.serverUrl}
                  type="text"
                  value={props.config.serverUrl}
                  class={formControl}
                  placeholder={ALERT_DESTINATIONS_APPRISE_SERVER_URL_PLACEHOLDER}
                  onInput={(event) => {
                    props.updateApprise({ serverUrl: event.currentTarget.value });
                    props.setHasUnsavedChanges(true);
                  }}
                />
                <p class={formHelpText}>{t('alertf.destinationsAppriseServerUrlHelp')}</p>
              </div>
              <div class={formField}>
                <label
                  for={fieldIds.configKey}
                  class={labelClass('text-xs uppercase tracking-[0.08em]')}
                >
                  {t('alertf.destinationsAppriseConfigKeyLabel')}
                </label>
                <input
                  id={fieldIds.configKey}
                  type="text"
                  value={props.config.configKey}
                  class={formControl}
                  placeholder={ALERT_DESTINATIONS_APPRISE_CONFIG_KEY_PLACEHOLDER}
                  onInput={(event) => {
                    props.updateApprise({ configKey: event.currentTarget.value });
                    props.setHasUnsavedChanges(true);
                  }}
                />
                <p class={formHelpText}>{t('alertf.destinationsAppriseConfigKeyHelp')}</p>
              </div>
              <div class={formField}>
                <label
                  for={fieldIds.apiKey}
                  class={labelClass('text-xs uppercase tracking-[0.08em]')}
                >
                  {t('alertf.destinationsAppriseApiKeyLabel')}
                </label>
                <input
                  id={fieldIds.apiKey}
                  type="password"
                  value={props.config.apiKey}
                  class={formControl}
                  placeholder={
                    props.config.hasApiKey
                      ? t('alertf.destinationsAppriseApiKeySavedPlaceholder')
                      : t('alertf.destinationsAppriseApiKeyPlaceholder')
                  }
                  autocomplete="new-password"
                  onInput={(event) => {
                    props.updateApprise({ apiKey: event.currentTarget.value });
                    props.setHasUnsavedChanges(true);
                  }}
                />
                <p class={formHelpText}>{t('alertf.destinationsAppriseApiKeyHelp')}</p>
              </div>
              <div class={formField}>
                <label
                  for={fieldIds.apiKeyHeader}
                  class={labelClass('text-xs uppercase tracking-[0.08em]')}
                >
                  {t('alertf.destinationsAppriseApiKeyHeaderLabel')}
                </label>
                <input
                  id={fieldIds.apiKeyHeader}
                  type="text"
                  value={props.config.apiKeyHeader}
                  class={formControl}
                  placeholder={ALERT_DESTINATIONS_APPRISE_API_KEY_HEADER_PLACEHOLDER}
                  onInput={(event) => {
                    props.updateApprise({ apiKeyHeader: event.currentTarget.value });
                    props.setHasUnsavedChanges(true);
                  }}
                />
                <p class={formHelpText}>{t('alertf.destinationsAppriseApiKeyHeaderHelp')}</p>
              </div>
              <div class={`${formField} sm:col-span-2`}>
                <span class={labelClass('text-xs uppercase tracking-[0.08em]')}>
                  {t('alertf.destinationsAppriseTlsLabel')}
                </span>
                <Show when={props.config.skipTlsVerify}>
                  <TlsVerificationWarningBanner
                    class="mb-3"
                    subject="this Apprise API endpoint"
                    remediation="Install a trusted certificate on the Apprise server before using this in production."
                  />
                </Show>
                <label class="inline-flex items-center gap-2">
                  <input
                    id={fieldIds.skipTlsVerify}
                    type="checkbox"
                    class="h-4 w-4 rounded-sm border border-border"
                    checked={props.config.skipTlsVerify}
                    onChange={(event) => {
                      props.updateApprise({ skipTlsVerify: event.currentTarget.checked });
                      props.setHasUnsavedChanges(true);
                    }}
                  />
                  <span class="text-sm text-muted">
                    {t('alertf.destinationsAppriseTlsCheckboxLabel')}
                  </span>
                </label>
                <p class={formHelpText}>{t('alertf.destinationsAppriseTlsHelp')}</p>
              </div>
            </div>
          </Show>

          <div class={formField}>
            <label for={fieldIds.timeout} class={labelClass('text-xs uppercase tracking-[0.08em]')}>
              {t('alertf.destinationsAppriseTimeoutLabel')}
            </label>
            <input
              id={fieldIds.timeout}
              type="number"
              min="5"
              max="120"
              value={props.config.timeoutSeconds}
              class={formControl}
              onInput={(event) => {
                const raw = event.currentTarget.valueAsNumber;
                const safe = Number.isNaN(raw) ? 15 : Math.min(120, Math.max(5, Math.trunc(raw)));
                props.updateApprise({ timeoutSeconds: safe });
                props.setHasUnsavedChanges(true);
              }}
            />
            <p class={formHelpText}>{t('alertf.destinationsAppriseTimeoutHelp')}</p>
          </div>
        </div>
      </Show>
    </SettingsPanel>
  );
}
