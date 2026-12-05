import { For, Show } from 'solid-js';
import ShieldAlert from 'lucide-solid/icons/shield-alert';

import { TogglePrimitive } from '@/components/shared/Toggle';
import type { ThresholdsTableSectionProps } from '@/features/alerts/thresholds/thresholdsTableSectionProps';
import { t } from '@/i18n';

interface SmartNumericRule {
  readonly key: string;
  readonly labelKey: Parameters<typeof t>[0];
  readonly helpKey: Parameters<typeof t>[0];
  readonly ariaSuffix: 'threshold' | 'percentage';
  readonly max?: number;
}

const SMART_NUMERIC_RULES: readonly SmartNumericRule[] = [
  {
    key: 'smartReallocated',
    labelKey: 'alertc.smartReallocated',
    helpKey: 'alertc.smartReallocatedHelp',
    ariaSuffix: 'threshold',
  },
  {
    key: 'smartPending',
    labelKey: 'alertc.smartPending',
    helpKey: 'alertc.smartPendingHelp',
    ariaSuffix: 'threshold',
  },
  {
    key: 'smartUncorrectable',
    labelKey: 'alertc.smartUncorrectable',
    helpKey: 'alertc.smartUncorrectableHelp',
    ariaSuffix: 'threshold',
  },
  {
    key: 'smartMediaErrors',
    labelKey: 'alertc.smartMediaErrors',
    helpKey: 'alertc.smartMediaErrorsHelp',
    ariaSuffix: 'threshold',
  },
  {
    key: 'smartCrcErrorDelta',
    labelKey: 'alertc.smartCrc',
    helpKey: 'alertc.smartCrcHelp',
    ariaSuffix: 'threshold',
  },
  {
    key: 'smartLifeWarning',
    labelKey: 'alertc.smartLifeWarning',
    helpKey: 'alertc.smartWarnBelow',
    ariaSuffix: 'percentage',
    max: 100,
  },
  {
    key: 'smartLifeCritical',
    labelKey: 'alertc.smartLifeCritical',
    helpKey: 'alertc.smartCriticalAtOrBelow',
    ariaSuffix: 'percentage',
    max: 100,
  },
  {
    key: 'smartSpareWarning',
    labelKey: 'alertc.smartSpareWarning',
    helpKey: 'alertc.smartWarnBelow',
    ariaSuffix: 'percentage',
    max: 100,
  },
  {
    key: 'smartSpareCritical',
    labelKey: 'alertc.smartSpareCritical',
    helpKey: 'alertc.smartCriticalAtOrBelow',
    ariaSuffix: 'percentage',
    max: 100,
  },
];

const SMART_RULE_CARD_CLASS = 'rounded-md border border-border bg-surface-alt/30 px-3 py-2.5';
const SMART_NUMERIC_INPUT_CLASS =
  'min-h-11 w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-base-content transition-colors focus:border-blue-500 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 sm:min-h-0';

export function ThresholdsTableSMARTDefaultsCard(props: ThresholdsTableSectionProps) {
  const updateValue = (key: string, value: number) => {
    const normalized = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
    props.tableProps.setAgentDefaults((previous) => ({ ...previous, [key]: normalized }));
    props.tableProps.setHasUnsavedChanges(true);
  };

  const handleNumericInput = (rule: SmartNumericRule, rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.trunc(parsed));
    updateValue(rule.key, rule.max !== undefined ? Math.min(rule.max, clamped) : clamped);
  };

  const handleNumericBlur = (key: string, input: HTMLInputElement) => {
    input.value = String(props.tableProps.agentDefaults[key] ?? 0);
  };

  return (
    <section
      class="rounded-lg border border-border bg-surface p-4"
      aria-labelledby="smart-alert-defaults-title"
    >
      <div class="flex items-start gap-3">
        <ShieldAlert
          class="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <div>
          <h3 id="smart-alert-defaults-title" class="font-semibold text-base-content">
            {t('alertc.smartTitle')}
          </h3>
          <p class="mt-1 text-sm text-muted">
            {t('alertc.smartDescription')}
          </p>
        </div>
      </div>

      <div class={`mt-4 flex min-h-11 items-center justify-between gap-4 ${SMART_RULE_CARD_CLASS}`}>
        <div>
          <span class="block text-sm font-medium text-base-content">
            {t('alertc.smartFailedHealth')}
          </span>
          <span class="block text-xs text-muted">
            {t('alertc.smartFailedHealthHelp')}
          </span>
        </div>
        <TogglePrimitive
          size="sm"
          checked={(props.tableProps.agentDefaults.smartHealthFailure ?? 1) > 0}
          onChange={(event) =>
            updateValue('smartHealthFailure', event.currentTarget.checked ? 1 : 0)
          }
          ariaLabel={t('alertc.smartFailedHealthAria')}
        />
      </div>

      <div class="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <For each={SMART_NUMERIC_RULES}>
          {(rule) => (
            <label class={`block ${SMART_RULE_CARD_CLASS}`}>
              <span class="block text-sm font-medium text-base-content">{t(rule.labelKey)}</span>
              <span class="block min-h-8 text-xs text-muted">{t(rule.helpKey)}</span>
              <div class="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max={rule.max}
                  step="1"
                  class={SMART_NUMERIC_INPUT_CLASS}
                  value={props.tableProps.agentDefaults[rule.key] ?? 0}
                  onInput={(event) => handleNumericInput(rule, event.currentTarget.value)}
                  onBlur={(event) => handleNumericBlur(rule.key, event.currentTarget)}
                  aria-label={t(
                    rule.ariaSuffix === 'threshold'
                      ? 'alertc.smartAriaThreshold'
                      : 'alertc.smartAriaPercentage',
                    { label: t(rule.labelKey) },
                  )}
                />
                <Show when={rule.max === 100}>
                  <span class="text-sm text-muted">%</span>
                </Show>
              </div>
            </label>
          )}
        </For>
      </div>
    </section>
  );
}
