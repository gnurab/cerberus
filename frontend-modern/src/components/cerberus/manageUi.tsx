import EllipsisIcon from 'lucide-solid/icons/ellipsis';
import { Index, Show, createEffect, onCleanup, type Component, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';

import { t } from '@/i18n';
import { apiFetch } from '@/utils/apiClient';

/* Shared pieces of the Cerberus "Verwalten" pages (Proxmox and Docker). */

const BASE = '/api/cerberus/manage/';

export const INPUT =
  'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-base-content placeholder:text-muted focus:border-blue-500 focus-visible:ring-1 focus-visible:ring-blue-500';
export const LABEL = 'mb-1 block text-xs font-medium text-muted';

export async function call<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  const response = await apiFetch(
    BASE + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  );
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    /* empty or non-JSON body */
  }
  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : t('ov.ui.errorStatus', { status: response.status }));
  }
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const gib = (bytes?: number) =>
  bytes ? (bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0) : '0';

/*
 * Dialogs are mounted on <body> (Portal), not where they are written: the page
 * content is a layer of its own below the fixed bar on top, and a dialog left
 * inside it would have its top edge, and its close button, covered by that bar.
 */
export const Modal: Component<{ title: string; onClose: () => void; children: JSX.Element; wide?: boolean }> = (
  props,
) => (
  <Portal>
  <div
    class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
    role="dialog"
    aria-modal="true"
    aria-label={props.title}
    onClick={(event) => {
      if (event.target === event.currentTarget) props.onClose();
    }}
  >
    <div
      class={`w-full ${props.wide ? 'max-w-2xl' : 'max-w-lg'} rounded-lg border border-border bg-surface p-6 shadow-2xl`}
    >
      <div class="mb-4 flex items-center justify-between gap-4">
        <h2 class="text-xl font-medium tracking-[-0.02em] text-base-content">{props.title}</h2>
        <button
          type="button"
          class="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-hover hover:text-base-content"
          onClick={props.onClose}
          aria-label={t('ov.ui.close')}
        >
          ✕
        </button>
      </div>
      {props.children}
    </div>
  </div>
  </Portal>
);

export const Field: Component<{ label: string; children: JSX.Element; hint?: string }> = (props) => (
  <label class="block">
    <span class={LABEL}>{props.label}</span>
    {props.children}
    <Show when={props.hint}>
      <span class="mt-1 block text-xs text-muted">{props.hint}</span>
    </Show>
  </label>
);

export type Notice = { kind: 'ok' | 'error' | 'busy'; text: string } | null;

export const NoticeBar: Component<{ notice: Notice; onClose: () => void }> = (props) => (
  <Show when={props.notice}>
    {(n) => (
      <div
        class={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2 text-sm ${
          n().kind === 'error'
            ? 'border-red-500/40 bg-red-500/10 text-red-300'
            : n().kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-border bg-surface text-base-content'
        }`}
        role="status"
      >
        <span>{n().text}</span>
        <Show when={n().kind !== 'busy'}>
          <button type="button" class="text-xs opacity-70 hover:opacity-100" onClick={props.onClose}>
            {t('ov.ui.dismiss')}
          </button>
        </Show>
      </div>
    )}
  </Show>
);

/** Colour for a utilisation percentage: calm, getting full, nearly full. */
export const usageTone = (percent: number) =>
  percent >= 90 ? 'bg-red-500' : percent >= 75 ? 'bg-amber-500' : '';

export const UsageBar: Component<{ percent: number; class?: string }> = (props) => (
  <div class={`cb-meter ${props.class ?? ''}`} aria-hidden="true">
    <i class={usageTone(props.percent)} style={{ transform: `scaleX(${Math.max(0, Math.min(100, props.percent)) / 100})` }} />
  </div>
);

/*
 * One look for every section of the overview: one card, one table style, one
 * status mark, one menu. Sections use these instead of their own classes.
 */

/** Section frame: title, one line of summary, actions, body. */
export const SectionCard: Component<{
  title: string;
  summary?: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
}> = (props) => (
  <section class="overflow-hidden rounded-lg border border-border bg-surface">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border px-5 py-4">
      <div class="min-w-0">
        <h3 class="text-xl font-medium tracking-[-0.02em] text-base-content">{props.title}</h3>
        <Show when={props.summary}>
          <p class="mt-0.5 text-[13px] text-muted">{props.summary}</p>
        </Show>
      </div>
      <div class="flex flex-wrap items-center gap-2">{props.actions}</div>
    </div>
    {props.children}
  </section>
);

/* Tables: sentence-case column heads, the same cell padding everywhere. */
export const TABLE = 'w-full text-left text-sm';
export const THEAD = 'text-[13px] text-muted';
// On a phone the gaps between columns shrink; the outer edges stay on the card's 20px line.
export const TH = 'whitespace-nowrap px-2.5 py-2.5 font-medium first:pl-5 last:pr-5 sm:px-5';
export const TD = 'px-2.5 py-3 first:pl-5 last:pr-5 sm:px-5';
export const TROW = 'transition-colors hover:bg-surface-hover';
/** Sub-heading inside a section body. */
export const SUBHEAD = 'px-5 pt-4 text-[13px] font-medium text-muted';
/** Second line under a name in a table cell. */
export const META = 'text-[13px] text-muted';
/** A column that only shows from the given width up; below it the row carries the value another way. */
export const FROM_SM = 'hidden sm:table-cell';

export type Tone = 'ok' | 'warn' | 'bad' | 'off' | 'busy';

const TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-emerald-500 dark:bg-[var(--p-accent)]',
  warn: 'bg-amber-500',
  bad: 'bg-red-500',
  off: 'bg-slate-500',
  busy: 'animate-pulse bg-blue-400',
};

/** A state as a coloured dot with its word; the word carries the meaning, the dot only helps. */
export const StatusDot: Component<{ tone: Tone; children: JSX.Element; title?: string }> = (props) => (
  <span class="inline-flex items-center gap-2 whitespace-nowrap text-base-content" title={props.title}>
    <span class={`h-2 w-2 shrink-0 rounded-full ${TONE_CLASS[props.tone]}`} aria-hidden="true" />
    {props.children}
  </span>
);

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a line above this entry. */
  divider?: boolean;
}

export interface MenuPosition {
  top?: number;
  bottom?: number;
  right: number;
}

/** Where a menu opened from this button goes: under it, or above it near the bottom of the window. */
export const menuPosition = (button: HTMLElement, rows: number): MenuPosition => {
  const rect = button.getBoundingClientRect();
  const right = Math.max(8, window.innerWidth - rect.right);
  const height = rows * 40 + 16;
  return window.innerHeight - rect.bottom < height && rect.top > height
    ? { bottom: window.innerHeight - rect.top + 4, right }
    : { top: rect.bottom + 4, right };
};

/** The "more" button of a table row. The menu itself is one ActionMenu per section. */
export const MoreButton: Component<{ label: string; open?: boolean; disabled?: boolean; onOpen: (button: HTMLElement) => void }> = (
  props,
) => (
  <button
    type="button"
    class="inline-flex h-11 w-11 items-center justify-center cb-btn rounded-sm border border-border bg-transparent text-base-content hover:bg-surface-hover focus:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 sm:h-[30px] sm:w-[30px]"
    aria-haspopup="menu"
    aria-expanded={props.open ? 'true' : 'false'}
    aria-label={props.label}
    title={props.label}
    disabled={props.disabled}
    onClick={(event) => props.onOpen(event.currentTarget)}
  >
    <EllipsisIcon class="h-4 w-4" />
  </button>
);

/**
 * The menu of a "more" button. It is rendered once per section, outside the
 * table, so a refresh of the rows neither clips nor closes it.
 */
export const ActionMenu: Component<{ position: MenuPosition | null; items: MenuItem[]; onClose: () => void; label: string }> = (
  props,
) => {
  let menu: HTMLDivElement | undefined;
  const entries = () => Array.from(menu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);

  const onPointer = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (menu?.contains(target) || target?.closest('[aria-haspopup="menu"]')) return;
    props.onClose();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      props.onClose();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const list = entries();
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list[next].focus();
  };
  const onScroll = (event: Event) => {
    if (!menu?.contains(event.target as Node)) props.onClose();
  };

  let listening = false;
  const listen = (on: boolean) => {
    if (on === listening) return;
    listening = on;
    const change = on ? document.addEventListener.bind(document) : document.removeEventListener.bind(document);
    change('pointerdown', onPointer, true);
    change('keydown', onKey as EventListener, true);
    change('scroll', onScroll, true);
    (on ? window.addEventListener : window.removeEventListener).call(window, 'resize', props.onClose);
  };
  createEffect(() => {
    const open = props.position !== null;
    listen(open);
    if (open) queueMicrotask(() => entries()[0]?.focus());
  });
  onCleanup(() => listen(false));

  return (
    <Show when={props.position}>
      {(position) => (
        <Portal>
          <div
            ref={menu}
            role="menu"
            aria-label={props.label}
            class="fixed z-[60] min-w-44 rounded-md border border-border bg-[var(--color-bg-surface-alt)] p-1 shadow-xl"
            style={{
              top: position().top !== undefined ? `${position().top}px` : undefined,
              bottom: position().bottom !== undefined ? `${position().bottom}px` : undefined,
              right: `${position().right}px`,
            }}
          >
            <Index each={props.items}>
              {(item) => (
                <>
                  <Show when={item().divider}>
                    <div class="my-1 border-t border-border" role="separator" />
                  </Show>
                  <button
                    type="button"
                    role="menuitem"
                    class={`flex min-h-9 w-full items-center rounded-md px-3 text-left text-sm transition-colors hover:bg-surface-hover focus:bg-surface-hover focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 ${
                      item().danger ? 'text-red-600 dark:text-red-300' : 'text-base-content'
                    }`}
                    disabled={item().disabled}
                    onClick={() => {
                      props.onClose();
                      item().onSelect();
                    }}
                  >
                    {item().label}
                  </button>
                </>
              )}
            </Index>
          </div>
        </Portal>
      )}
    </Show>
  );
};
