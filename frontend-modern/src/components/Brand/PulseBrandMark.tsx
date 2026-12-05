import { Show, type Component } from 'solid-js';

interface PulseBrandMarkProps {
  class?: string;
  decorative?: boolean;
  title?: string;
}

/**
 * Full-colour Cerberus brand mark (blue disc, white ring, white centre dot).
 * Geometry and palette match docs/images/pulse-logo.svg.
 *
 * Rendered inline rather than as <img src="/logo.svg"> so the colours follow
 * the app's theme class. An <img> can only see the OS colour scheme, which
 * diverges from the app whenever pulseThemePreference is set explicitly.
 *
 * The pulse-brand-logo / pulse-bg / pulse-ring / pulse-center hooks are the
 * animation targets for .animate-pulse-brand in index.css, which runs the
 * header heartbeat while the connection is healthy.
 *
 * For the monochrome nav glyph see PulseLogoIcon.
 */
export const PulseBrandMark: Component<PulseBrandMarkProps> = (props) => {
  const title = () => props.title ?? 'Cerberus Logo';
  const decorative = () => props.decorative === true;

  return (
    <svg
      viewBox="0 0 256 256"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={decorative() ? 'true' : undefined}
      aria-label={decorative() ? undefined : title()}
      class={`pulse-brand-logo${props.class ? ` ${props.class}` : ''}`}
    >
      <Show when={!decorative()}>
        <title>{title()}</title>
      </Show>
      <circle class="pulse-bg" cx="128" cy="128" r="122" fill="#0a0a0a" />
      <circle class="pulse-ring" cx="128" cy="128" r="112" fill="none" stroke="#e11d48" stroke-width="6" opacity="0.9" />
      <g class="pulse-center">
      <g transform="translate(128 131) scale(0.92) translate(-128 -128)">
      <g stroke="#0a0a0a" stroke-width="5" stroke-linejoin="round">
      <path fill="#881337" d="M70 174 L128 206 L186 174 L176 200 L128 228 L80 200 Z" />
      <path fill="#9f1239" d="M80 100 L90 62 L98 108 Z" />
      <path fill="#be123c" d="M64 60 L54 100 L46 114 L22 146 L26 156 L42 166 L68 170 L98 154 L92 106 L78 98 Z" />
      <path fill="#9f1239" d="M176 100 L166 62 L158 108 Z" />
      <path fill="#be123c" d="M192 60 L202 100 L210 114 L234 146 L230 156 L214 166 L188 170 L158 154 L164 106 L178 98 Z" />
      <path fill="#f43f5e" d="M128 98 L112 100 L98 52 L86 106 L82 134 L98 162 L114 190 L128 198 L142 190 L158 162 L174 134 L170 106 L158 52 L144 100 Z" />
      </g>
      <path fill="#e11d48" d="M64 64 L57 100 L49 114 L72 112 L77 100 Z" />
      <path fill="#e11d48" d="M192 64 L199 100 L207 114 L184 112 L179 100 Z" />
      <path fill="#be123c" d="M99 66 L104 99 L91 104 Z" />
      <path fill="#be123c" d="M157 66 L152 99 L165 104 Z" />
      <path fill="#fb7185" d="M128 110 L119 142 L122 177 L134 177 L137 142 Z" />
      <g fill="none" stroke="#0a0a0a" stroke-width="3.5" stroke-linecap="round">
      <path d="M27 154 L54 152" />
      <path d="M229 154 L202 152" />
      </g>
      <g fill="#fff1f2">
      <path d="M96 126 L117 136 L115 143 L98 135 Z" />
      <path d="M160 126 L139 136 L141 143 L158 135 Z" />
      <path d="M48 128 L66 123 L61 132 Z" />
      <path d="M208 128 L190 123 L195 132 Z" />
      </g>
      <g fill="#0a0a0a">
      <path d="M121 178 L135 178 L128 188 Z" />
      <path d="M22 146 L31 143 L29 151 Z" />
      <path d="M234 146 L225 143 L227 151 Z" />
      </g>
      </g>
      </g>
    </svg>
  );
};
