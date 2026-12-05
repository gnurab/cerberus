/* Types for tasteskill's diagram.js (assets/diagrams), which is kept here unchanged. */
export interface DiagramHandle {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  destroy(): void;
  T: number;
}
export function mount(el: HTMLElement, spec: unknown, opts?: { iconBase?: string }): DiagramHandle;
declare const api: { mount: typeof mount };
export default api;
