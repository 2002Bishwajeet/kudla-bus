import type { ComponentChildren } from 'preact';

/** Puts `children` where `{slot}` sits in an already translated `text`. */
export function Phrase({ text, slot, children }: { text: string; slot: string; children: ComponentChildren }) {
  const [before, after] = text.split(`{${slot}}`);
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}
