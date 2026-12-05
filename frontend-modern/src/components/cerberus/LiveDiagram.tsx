import { createEffect, onCleanup, type Component } from 'solid-js';

import '@/vendor/taste/diagram.css';
import { mount, type DiagramHandle } from '@/vendor/taste/diagram.js';

/*
 * How requests reach the guests, drawn live: the web sites on the left, the
 * server in the middle, the containers and VMs on the right, with a light
 * running along the lines. The drawing is tasteskill's diagram.js ("bowtie");
 * this component only hands it the real names.
 */

export interface DiagramNode {
  label: string;
  sub?: string;
  icon: string;
}

export const LiveDiagram: Component<{ sources: DiagramNode[]; core: string; targets: DiagramNode[]; alt: string }> = (props) => {
  let host: HTMLDivElement | undefined;
  let handle: DiagramHandle | undefined;
  let drawn = '';

  createEffect(() => {
    const spec = {
      layout: 'bowtie',
      alt: props.alt,
      ground: 'glow dots',
      sources: props.sources.slice(0, 6),
      core: { label: props.core, icon: 'ui:server' },
      targets: props.targets.slice(0, 6),
    };
    const key = JSON.stringify(spec);
    // Only a change of names or states redraws; a refresh with the same data leaves the loop alone.
    if (!host || key === drawn || !props.core || spec.targets.length === 0) return;
    drawn = key;
    handle?.destroy();
    host.replaceChildren();
    handle = mount(host, spec, { iconBase: '/taste/icons/' });
  });
  onCleanup(() => handle?.destroy());

  return <div class="dg" ref={host} role="img" aria-label={props.alt} />;
};
