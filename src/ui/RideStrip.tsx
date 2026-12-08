import type { ComponentChildren } from 'preact';

export function RideStrip({ children }: { children: ComponentChildren }) {
  return <ol class="ride-strip">{children}</ol>;
}

export function RideStop({
  kind,
  aside,
  current,
  children,
}: {
  kind?: 'walk' | 'passed' | 'off';
  aside?: ComponentChildren;
  current?: boolean;
  children: ComponentChildren;
}) {
  return (
    <li class={kind ? `ride-stop ride-${kind}` : 'ride-stop'} aria-current={current ? 'step' : undefined}>
      <span>{children}</span>
      {aside && <span class="ride-aside">{aside}</span>}
    </li>
  );
}
