import { createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { Toggle } from '@/components/shared/Toggle';
import { formHelpText } from '@/components/shared/Form';

interface AlertRecoverySectionProps {
  notifyOnResolve: boolean;
  setNotifyOnResolveEnabled: (value: boolean) => void;
}

export function AlertRecoverySection(props: AlertRecoverySectionProps) {
  const titleId = `alert-recovery-${createUniqueId()}-title`;

  return (
    <SettingsPanel
      titleId={titleId}
      title={t('alertf.configRecoveryTitle')}
      description={t('alertf.configRecoveryDescription')}
      action={
        <Toggle
          checked={props.notifyOnResolve}
          onChange={(event) => props.setNotifyOnResolveEnabled(event.currentTarget.checked)}
          containerClass="sm:self-start"
          ariaLabelledBy={titleId}
          label={
            <span class="text-xs font-medium text-muted">
              {t(props.notifyOnResolve ? 'alertf.c.enabled' : 'alertf.c.disabled')}
            </span>
          }
        />
      }
      class="space-y-3"
    >
      <p class={formHelpText}>{t('alertf.configRecoveryHelp')}</p>
    </SettingsPanel>
  );
}
