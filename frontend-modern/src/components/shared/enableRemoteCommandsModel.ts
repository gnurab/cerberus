import { t } from '@/i18n';
import {
  buildUnixAgentInstallCommand,
  buildWindowsAgentInstallCommand,
  powerShellQuote,
  resolveAgentCommandPlatform,
  type AgentCommandPlatform,
} from '@/utils/agentInstallCommand';
import { asTrimmedString } from '@/utils/stringUtils';
import {
  stripAgentPrefix,
  type EnableRemoteCommandsInstallerStep,
  type EnableRemoteCommandsTarget,
  type HostCommandAccessContext,
} from './hostCommandAccessContext';

export {
  extractConnectionCommandAccessContext,
  extractHostCommandAccessContext,
  type EnableRemoteCommandsActionKind,
  type EnableRemoteCommandsInstallerStep,
  type EnableRemoteCommandsTarget,
  type HostCommandAccessContext,
} from './hostCommandAccessContext';

const shellQuoteArg = (value: string) => `'${value.replace(/'/g, `'\"'\"'`)}'`;

export function isLeastPrivilegeAgentTarget(
  target: Pick<HostCommandAccessContext, 'collectionMode'> | null | undefined,
): boolean {
  return (asTrimmedString(target?.collectionMode) ?? '').toLowerCase() === 'typed-helper-summary';
}

export function resolveCommandAccessInstallerStep(
  target: Pick<HostCommandAccessContext, 'hostProfile'> | null | undefined,
): EnableRemoteCommandsInstallerStep {
  const profile = (asTrimmedString(target?.hostProfile) ?? '').toLowerCase();
  if (profile === 'unraid' || profile === 'docker' || profile === 'kubernetes') {
    return profile;
  }
  return 'agent';
}

export function resolveTargetCommandPlatform(
  target: Pick<HostCommandAccessContext, 'platform'> | null | undefined,
): AgentCommandPlatform {
  return resolveAgentCommandPlatform(target?.platform);
}

export function buildEnableCommandsTokenName(hostName: string): string {
  const trimmed = asTrimmedString(hostName) || 'host';
  const raw = `Remote commands (${trimmed})`;
  return raw.length > 64 ? `${raw.slice(0, 61)}...` : raw;
}

export function buildEnableRemoteCommandsScript(options: {
  baseUrl: string;
  target: Pick<HostCommandAccessContext, 'agentId' | 'hostname' | 'platform'>;
  token?: string | null;
  insecure?: boolean;
  caCertPath?: string | null;
}): string {
  const platform = resolveTargetCommandPlatform(options.target);
  const agentId = stripAgentPrefix(options.target.agentId);
  const hostname = asTrimmedString(options.target.hostname) ?? '';
  const insecure = options.insecure === true;
  const caCertPath = asTrimmedString(options.caCertPath) || undefined;

  if (platform === 'windows') {
    const extraEnvAssignments = ['$env:PULSE_ENABLE_COMMANDS="true"'];
    if (agentId) {
      extraEnvAssignments.push(`$env:PULSE_AGENT_ID="${powerShellQuote(agentId)}"`);
    }
    if (hostname) {
      extraEnvAssignments.push(`$env:PULSE_HOSTNAME="${powerShellQuote(hostname)}"`);
    }
    return buildWindowsAgentInstallCommand({
      baseUrl: options.baseUrl,
      token: options.token,
      insecure,
      caCertPath,
      extraEnvAssignments,
    });
  }

  const extraArgs = ['--update', '--enable-commands'];
  if (agentId) {
    extraArgs.push(`--agent-id ${shellQuoteArg(agentId)}`);
  }
  if (hostname) {
    extraArgs.push(`--hostname ${shellQuoteArg(hostname)}`);
  }
  return buildUnixAgentInstallCommand({
    baseUrl: options.baseUrl,
    token: options.token,
    insecure,
    caCertPath,
    extraArgs,
  });
}

const ENABLE_COMMANDS_INTRO_ACTION_KEYS = {
  update: 'shared.remoteCmd.introCannotUpdate',
  start: 'shared.remoteCmd.introCannotStart',
  stop: 'shared.remoteCmd.introCannotStop',
  restart: 'shared.remoteCmd.introCannotRestart',
} as const;

const ENABLE_COMMANDS_CONTINUE_ACTION_KEYS = {
  update: 'shared.remoteCmd.continueUpdate',
  start: 'shared.remoteCmd.continueStart',
  stop: 'shared.remoteCmd.continueStop',
  restart: 'shared.remoteCmd.continueRestart',
} as const;

export function getEnableCommandsIntroCopy(target: EnableRemoteCommandsTarget): string {
  const host = asTrimmedString(target.hostName) || t('shared.remoteCmd.thisHost');
  const container = asTrimmedString(target.containerName);
  if (target.actionKind === 'update' && container) {
    return t('shared.remoteCmd.introUpdate', { container, host });
  }
  if (target.actionKind && container) {
    return t(ENABLE_COMMANDS_INTRO_ACTION_KEYS[target.actionKind], { container, host });
  }
  return t('shared.remoteCmd.introGeneric', { host });
}

export function getEnableCommandsTerminalInstruction(target: HostCommandAccessContext): string {
  const host = asTrimmedString(target.hostName) || t('shared.remoteCmd.thisHost');
  const platform = resolveTargetCommandPlatform(target);
  if (platform === 'windows') {
    return t('shared.remoteCmd.runWindows', { host });
  }
  if ((asTrimmedString(target.hostProfile) ?? '').toLowerCase() === 'unraid') {
    return t('shared.remoteCmd.runUnraid', { host });
  }
  return t('shared.remoteCmd.runTerminal', { host });
}

export function getEnableCommandsContinueLabel(target: EnableRemoteCommandsTarget): string {
  const container = asTrimmedString(target.containerName);
  if (target.actionKind && container) {
    return t(ENABLE_COMMANDS_CONTINUE_ACTION_KEYS[target.actionKind], { container });
  }
  return t('shared.remoteCmd.continue');
}
