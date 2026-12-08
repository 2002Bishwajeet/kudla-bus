import type { ComponentChildren } from 'preact';

export function RideStrip({ children }: { children: ComponentChildren }) {
  return <ol class="ride-strip">{children}</ol>;
}

/** A hollow dot boards or marks a stop on the way, a filled dot gets off; walk and passed stops are dotted grey. */
export function RideStop({
  kind,
  aside,
  children,
}: {
  kind?: 'walk' | 'passed' | 'off';
  aside?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <li class={kind ? `ride-stop ride-${kind}` : 'ride-stop'}>
      <span>{children}</span>
      {aside && <span class="ride-aside">{aside}</span>}
    </li>
  );
}
