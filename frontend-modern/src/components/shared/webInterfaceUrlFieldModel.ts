import { t } from '@/i18n';
export interface WebInterfaceUrlFieldProps {
  metadataKind: 'guest' | 'agent' | 'docker' | 'docker-host';
  metadataId?: string;
  targetLabel?: string;
  title?: string;
  customUrl?: string;
  onCustomUrlChange?: (url: string) => void;
  embedded?: boolean;
  class?: string;
}

export function normalizeWebInterfaceUrl(value?: string | null): string {
  return (value || '').trim();
}

export type WebInterfaceUrlClassification =
  | { status: 'missing'; url: '' }
  | { status: 'invalid'; url: string; error: string }
  | { status: 'valid'; url: string };

export function classifyWebInterfaceUrl(value?: string | null): WebInterfaceUrlClassification {
  const url = normalizeWebInterfaceUrl(value);
  if (!url) {
    return { status: 'missing', url: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      status: 'invalid',
      url,
      error: t('shared.webInterface.errInvalid'),
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      status: 'invalid',
      url,
      error: t('shared.webInterface.errProtocol'),
    };
  }

  if (!parsed.hostname) {
    return {
      status: 'invalid',
      url,
      error: t('shared.webInterface.errHost'),
    };
  }

  return { status: 'valid', url };
}

export function validateWebInterfaceCustomUrl(value: string): string | null {
  const result = classifyWebInterfaceUrl(value);
  return result.status === 'invalid' ? result.error : null;
}

export function getWebInterfaceTargetLabel(
  metadataKind: WebInterfaceUrlFieldProps['metadataKind'],
  targetLabel?: string,
): string {
  const trimmed = normalizeWebInterfaceUrl(targetLabel);
  if (trimmed) return trimmed;
  return metadataKind === 'agent' ? 'agent' : 'workload';
}
