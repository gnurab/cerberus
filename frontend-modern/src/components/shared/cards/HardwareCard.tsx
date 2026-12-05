import { t } from '@/i18n';
import { Component } from 'solid-js';
import type { Agent, Node } from '@/types/api';
import { InfoCardFrame, InfoCardKeyValueRow } from '@/components/shared/InfoCardFrame';
import { formatBytes } from '@/utils/format';

type HardwareCardProps = { variant: 'node'; node: Node } | { variant: 'agent'; agent: Agent };

export const HardwareCard: Component<HardwareCardProps> = (props) => {
  if (props.variant === 'node') {
    const node = props.node;
    return (
      <InfoCardFrame>
        <div class="text-[11px] font-medium uppercase tracking-wide text-base-content mb-2">
          {t('shared.cards.hardware')}
        </div>
        <div class="space-y-1.5 text-[11px]">
          <InfoCardKeyValueRow
            label={t('shared.cards.cpuModel')}
            value={node.cpuInfo?.model || t('proxsh.unknown')}
            valueClass="truncate"
            valueTitle={node.cpuInfo?.model || t('proxsh.unknown')}
          />
          <InfoCardKeyValueRow label={t('shared.cards.cores')} value={node.cpuInfo?.cores || 0} />
          <InfoCardKeyValueRow label={t('proxnode.colMemory')} value={formatBytes(node.memory?.total || 0)} />
        </div>
      </InfoCardFrame>
    );
  }

  const agentInfo = props.agent;
  return (
    <InfoCardFrame>
      <div class="text-[11px] font-medium uppercase tracking-wide text-base-content mb-2">
        {t('shared.cards.hardware')}
      </div>
      <div class="space-y-1.5 text-[11px]">
        <InfoCardKeyValueRow label="CPU" value={t('shared.cards.coresCount', { count: agentInfo.cpuCount })} />
        <InfoCardKeyValueRow label={t('proxnode.colMemory')} value={formatBytes(agentInfo.memory?.total || 0)} />
        <InfoCardKeyValueRow label="Agent" value={agentInfo.agentVersion} />
      </div>
    </InfoCardFrame>
  );
};
