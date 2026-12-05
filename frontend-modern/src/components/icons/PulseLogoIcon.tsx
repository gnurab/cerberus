import { Show, type Component } from 'solid-js';

interface PulseLogoIconProps {
  class?: string;
  title?: string;
  decorative?: boolean;
  'aria-hidden'?: boolean | 'true' | 'false';
}

/**
 * Monochrome Cerberus logo icon (three concentric circles).
 * Uses a mask to cut transparent gaps so the ring and center dot
 * are visible even at small sizes with a single color.
 */
export const PulseLogoIcon: Component<PulseLogoIconProps> = (props) => {
  const isDecorative = () =>
    Boolean(props.decorative) || props['aria-hidden'] === true || props['aria-hidden'] === 'true';

  return (
    <svg
      class={props.class}
      role={isDecorative() ? undefined : 'img'}
      viewBox="0 0 256 256"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={isDecorative() ? 'true' : undefined}
      aria-label={isDecorative() ? undefined : (props.title ?? 'Cerberus')}
    >
      <Show when={!isDecorative()}>
        <title>{props.title ?? 'Cerberus'}</title>
      </Show>
      <g transform="translate(128 131) scale(1.02) translate(-128 -128)" fill="currentColor">
        <path opacity="0.6" d="M64 60 L54 100 L46 114 L22 146 L26 156 L42 166 L68 170 L92 156 L80 134 L84 104 L78 98 Z" />
        <path opacity="0.6" d="M192 60 L202 100 L210 114 L234 146 L230 156 L214 166 L188 170 L164 156 L176 134 L172 104 L178 98 Z" />
        <path d="M128 98 L112 100 L98 52 L86 106 L82 134 L98 162 L114 190 L128 198 L142 190 L158 162 L174 134 L170 106 L158 52 L144 100 Z" />
        <path opacity="0.6" d="M70 174 L128 206 L186 174 L176 200 L128 228 L80 200 Z" />
      </g>
    </svg>
  );
};
