import { createUniqueId } from 'solid-js';
import { t } from '@/i18n';

import { formHelpText } from '@/components/shared/Form';
import { FormSelect } from '@/components/shared/FormSelect';
import { SettingsPanel } from '@/components/shared/SettingsPanel';
import { getAlertConfigEscalationNotifyLabel } from '@/utils/alertConfigPresentation';

import type { NotificationDeliveryTarget } from './types';

interface AlertDeliveryRoutingSectionProps {
  initialNotify: NotificationDeliveryTarget;
  setInitialNotifyTarget: (value: NotificationDeliveryTarget) => void;
}

export function AlertDeliveryRoutingSection(props: AlertDeliveryRoutingSectionProps) {
  const fieldId = `alert-initial-delivery-${createUniqueId()}`;

  return (
    <SettingsPanel
      title={t('alertf.configDeliveryTitle')}
      description={t('alertf.configDeliveryDescription')}
    >
      <div class="space-y-3">
        <FormSelect
          id={fieldId}
          label={t('alertf.configDeliveryTargetLabel')}
          value={props.initialNotify}
          onChange={(event) =>
            props.setInitialNotifyTarget(event.currentTarget.value as NotificationDeliveryTarget)
          }
        >
          <option value="all">{getAlertConfigEscalationNotifyLabel('all')}</option>
          <option value="email">{t('alertf.c.email')}</option>
          <option value="webhook">{t('alertf.c.webhooks')}</option>
          <option value="apprise">{getAlertConfigEscalationNotifyLabel('apprise')}</option>
        </FormSelect>
        <p class={formHelpText}>{t('alertf.configDeliveryHelp')}</p>
      </div>
    </SettingsPanel>
  );
}
