import RFB from '@novnc/novnc/core/rfb.js';
import { Show, createSignal, onCleanup, onMount, type Component } from 'solid-js';

import { Button } from '@/components/shared/Button';
import { t } from '@/i18n';

import { call, errorText } from './manageUi';

/*
 * Console of a VM or container, shown in the browser. Cerberus asks Proxmox for
 * a one-time console ticket and relays the screen; nothing here talks to
 * Proxmox directly. Approach after the MIT-licensed pve-panel project.
 */

type ConsoleState = 'connecting' | 'connected' | 'closed' | 'error';

export const GuestConsole: Component<{
  guest: { vmid: number; type: 'qemu' | 'lxc'; name?: string };
  onClose: () => void;
}> = (props) => {
  let screen!: HTMLDivElement;
  let frame!: HTMLDivElement;
  let rfb: RFB | undefined;
  const [state, setState] = createSignal<ConsoleState>('connecting');
  const [message, setMessage] = createSignal('');
  const title = () => `${props.guest.type === 'qemu' ? 'VM' : 'Container'} ${props.guest.name || props.guest.vmid}`;

  const connect = async () => {
    setState('connecting');
    setMessage('');
    try {
      const data = await call<{ session: string; password: string }>('guest/console/open', {
        kind: props.guest.type,
        vmid: props.guest.vmid,
      });
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${proto}://${window.location.host}/api/cerberus/manage/guest/console/ws?session=${data.session}`;
      screen.replaceChildren();
      rfb = new RFB(screen, url, { credentials: { password: data.password }, wsProtocols: ['binary'] });
      rfb.scaleViewport = true;
      rfb.resizeSession = false;
      rfb.background = '#000000';
      rfb.addEventListener('connect', () => {
        setState('connected');
        rfb?.focus();
      });
      rfb.addEventListener('disconnect', (event) => {
        setState('closed');
        setMessage(event.detail?.clean ? t('ov.con.ended') : t('ov.con.lost'));
      });
      rfb.addEventListener('credentialsrequired', () => rfb?.sendCredentials({ password: data.password }));
    } catch (error) {
      setState('error');
      setMessage(errorText(error));
    }
  };

  /** Types the clipboard text key by key – the only way to "paste" into a raw console. */
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      for (const ch of text.slice(0, 2000)) {
        const cp = ch.codePointAt(0) ?? 0;
        rfb?.sendKey(ch === '\n' ? 0xff0d : cp < 0x100 ? cp : 0x01000000 + cp);
      }
    } catch {
      setMessage(t('ov.con.clipboardDenied'));
    }
    rfb?.focus();
  };

  onMount(() => void connect());
  onCleanup(() => {
    try {
      rfb?.disconnect();
    } catch {
      /* already closed */
    }
  });

  const dot = () =>
    state() === 'connected' ? 'bg-emerald-500' : state() === 'connecting' ? 'animate-pulse bg-amber-500' : 'bg-red-500';

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${t('ov.con.console')} ${title()}`}
    >
      <div ref={frame} class="flex h-full max-h-[900px] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class={`h-2 w-2 shrink-0 rounded-full ${dot()}`} />
            <h2 class="truncate text-sm font-semibold text-base-content">{t('ov.con.console')} · {title()}</h2>
            <Show when={state() === 'connecting'}>
              <span class="text-xs text-muted">{t('ov.con.connecting')}</span>
            </Show>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Show when={props.guest.type === 'qemu'}>
              <Button variant="secondary" size="xs" disabled={state() !== 'connected'} onClick={() => rfb?.sendCtrlAltDel()}>
                {t('ov.con.ctrlAltDel')}
              </Button>
            </Show>
            <Button variant="secondary" size="xs" disabled={state() !== 'connected'} onClick={() => void paste()}>
              {t('ov.con.paste')}
            </Button>
            <Button variant="secondary" size="xs" onClick={() => void frame.requestFullscreen?.()}>
              {t('ov.con.fullscreen')}
            </Button>
            <Button variant="ghost" size="xs" onClick={props.onClose}>
              {t('ov.ui.close')}
            </Button>
          </div>
        </div>
        <div class="relative min-h-0 flex-1 bg-black">
          <div ref={screen} class="h-full w-full" />
          <Show when={state() === 'closed' || state() === 'error'}>
            <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center">
              <p class={`text-sm ${state() === 'error' ? 'text-red-300' : 'text-base-content'}`}>{message()}</p>
              <Button variant="primary" size="sm" onClick={() => void connect()}>
                {t('ov.con.reconnect')}
              </Button>
            </div>
          </Show>
        </div>
        <Show when={message() && state() === 'connected'}>
          <p class="border-t border-border px-4 py-1.5 text-xs text-amber-300">{message()}</p>
        </Show>
      </div>
    </div>
  );
};
