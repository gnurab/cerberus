import Boxes from 'lucide-solid/icons/boxes';
import Network from 'lucide-solid/icons/network';
import Server from 'lucide-solid/icons/server';
import SquareStack from 'lucide-solid/icons/square-stack';
import Tags from 'lucide-solid/icons/tags';

import { ThresholdsTableResourceSection } from './ThresholdsTableResourceSection';
import type { ThresholdsTableSectionProps } from '@/features/alerts/thresholds/thresholdsTableSectionProps';
import { t } from '@/i18n';

const KUBERNETES_WORKLOAD_COLUMNS = [
  'CPU %',
  'Memory %',
  'Disk %',
  'Disk R MB/s',
  'Disk W MB/s',
  'Net In MB/s',
  'Net Out MB/s',
];
const KUBERNETES_NODE_COLUMNS = ['CPU %', 'Memory %', 'Disk %'];
const getKubernetesEmptyMessage = () => t('alertc.k8sEmpty');

export function ThresholdsTableKubernetesTab(props: ThresholdsTableSectionProps) {
  const defaults = () => props.tableProps.kubernetesDefaults ?? {};
  const toggleDisableAllKubernetes = () =>
    props.tableProps.setDisableAllKubernetes(!props.tableProps.disableAllKubernetes());

  return (
    <>
      <ThresholdsTableResourceSection
        {...props}
        id="kubernetesClusters"
        title={t('alertc.titleClusters')}
        resources={props.state.kubernetesClustersWithOverrides}
        columns={KUBERNETES_WORKLOAD_COLUMNS}
        icon={<Network class="w-5 h-5" />}
        typeKey="k8s-cluster"
        emptyMessage={getKubernetesEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllKubernetes}
        onToggleGlobalDisable={toggleDisableAllKubernetes}
        defaults={defaults()}
        factoryDefaults={props.tableProps.factoryKubernetesDefaults}
        setGlobalDefaults={props.tableProps.setKubernetesDefaults}
        onResetDefaults={props.tableProps.resetKubernetesDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="kubernetesNodes"
        title={t('alertc.titleNodes')}
        resources={props.state.kubernetesNodesWithOverrides}
        columns={KUBERNETES_NODE_COLUMNS}
        icon={<Server class="w-5 h-5" />}
        typeKey="k8s-node"
        emptyMessage={getKubernetesEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllKubernetes}
        onToggleGlobalDisable={toggleDisableAllKubernetes}
        defaults={defaults()}
        factoryDefaults={props.tableProps.factoryKubernetesDefaults}
        setGlobalDefaults={props.tableProps.setKubernetesDefaults}
        onResetDefaults={props.tableProps.resetKubernetesDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="kubernetesNamespaces"
        title={t('alertc.titleNamespaces')}
        resources={props.state.kubernetesNamespacesWithOverrides}
        columns={[]}
        icon={<Tags class="w-5 h-5" />}
        typeKey="k8s-namespace"
        emptyMessage={getKubernetesEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllKubernetes}
        onToggleGlobalDisable={toggleDisableAllKubernetes}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="kubernetesDeployments"
        title={t('alertc.titleDeployments')}
        resources={props.state.kubernetesDeploymentsWithOverrides}
        columns={KUBERNETES_WORKLOAD_COLUMNS}
        icon={<SquareStack class="w-5 h-5" />}
        typeKey="k8s-deployment"
        emptyMessage={getKubernetesEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllKubernetes}
        onToggleGlobalDisable={toggleDisableAllKubernetes}
        defaults={defaults()}
        factoryDefaults={props.tableProps.factoryKubernetesDefaults}
        setGlobalDefaults={props.tableProps.setKubernetesDefaults}
        onResetDefaults={props.tableProps.resetKubernetesDefaults}
      />
      <ThresholdsTableResourceSection
        {...props}
        id="kubernetesPods"
        title={t('alertc.titlePods')}
        resources={props.state.kubernetesPodsWithOverrides}
        columns={KUBERNETES_WORKLOAD_COLUMNS}
        icon={<Boxes class="w-5 h-5" />}
        typeKey="pod"
        emptyMessage={getKubernetesEmptyMessage()}
        globalDisableFlag={props.tableProps.disableAllKubernetes}
        onToggleGlobalDisable={toggleDisableAllKubernetes}
        defaults={defaults()}
        factoryDefaults={props.tableProps.factoryKubernetesDefaults}
        setGlobalDefaults={props.tableProps.setKubernetesDefaults}
        onResetDefaults={props.tableProps.resetKubernetesDefaults}
      />
    </>
  );
}
