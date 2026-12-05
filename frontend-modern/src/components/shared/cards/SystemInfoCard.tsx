import { t } from '@/i18n';
import { Component, Show } from 'solid-js';
import type { Agent, Node } from '@/types/api';
import { InfoCardFrame, InfoCardKeyValueRow } from '@/components/shared/InfoCardFrame';
import { formatUptime } from '@/utils/format';

type SystemInfoCardProps = { variant: 'node'; node: Node } | { variant: 'agent'; agent: Agent };

export const SystemInfoCard: Component<SystemInfoCardProps> = (props) => {
  if (props.variant === 'node') {
    const node = props.node;
    return (
      <InfoCardFrame>
        <div class="text-[11px] font-medium uppercase tracking-wide text-base-content mb-2">
          {t('nav.aria.system')}
        </div>
        <div class="space-y-1.5 text-[11px]">
          <InfoCardKeyValueRow
            label={t('proxnode.colNode')}
            value={node.name}
            valueClass="select-all truncate"
            valueTitle={node.name}
          />
          <InfoCardKeyValueRow
            label={t('proxnode.colVersion')}
            value={node.pveVersion}
            valueClass="truncate"
            valueTitle={node.pveVersion}
          />
          <InfoCardKeyValueRow
            label={t('shared.cards.kernel')}
            value={node.kernelVersion}
            valueClass="truncate"
            valueTitle={node.kernelVersion}
          />
          <Show when={node.uptime}>
            <InfoCardKeyValueRow label={t('proxnode.colUptime')} value={formatUptime(node.uptime!)} />
          </Show>
        </div>
      </InfoCardFrame>
    );
  }

  const agentInfo = props.agent;
  return (
    <InfoCardFrame>
      <div class="text-[11px] font-medium uppercase tracking-wide text-base-content mb-2">
        {t('nav.aria.system')}
      </div>
      <div class="space-y-1.5 text-[11px]">
        <InfoCardKeyValueRow
          label={t('shared.cards.hostname')}
          value={agentInfo.hostname}
          valueClass="select-all truncate"
          valueTitle={agentInfo.hostname}
        />
        <InfoCardKeyValueRow
          label={t('shared.cards.os')}
          value={
            agentInfo.osName
              ? `${agentInfo.osName}${agentInfo.osVersion ? ` ${agentInfo.osVersion}` : ''}`
              : agentInfo.platform || t('proxsh.unknown')
          }
          valueClass="truncate"
          valueTitle={
            agentInfo.osName
              ? `${agentInfo.osName}${agentInfo.osVersion ? ` ${agentInfo.osVersion}` : ''}`
              : agentInfo.platform || t('proxsh.unknown')
          }
        />
        <InfoCardKeyValueRow
          label={t('shared.cards.kernel')}
          value={agentInfo.kernelVersion}
          valueClass="truncate"
          valueTitle={agentInfo.kernelVersion}
        />
        <InfoCardKeyValueRow label={t('shared.cards.architecture')} value={agentInfo.architecture} />
        <Show when={agentInfo.uptimeSeconds}>
          <InfoCardKeyValueRow label={t('proxnode.colUptime')} value={formatUptime(agentInfo.uptimeSeconds!)} />
        </Show>
      </div>
    </InfoCardFrame>
  );
};
