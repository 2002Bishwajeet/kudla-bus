import { useId } from 'preact/hooks';

// The one motif: overlapping arcs of Mangalore clay roof tiles, two staggered rows per 16 px.
// 16 px tall it is the top app bar's bottom edge; taller (class "roof-field") the pattern
// repeats down into a whole roof for empty states. Colour and opacity come from components.css.
export function RoofEdge({ class: className }: { class?: string }) {
  const id = useId();
  return (
    <svg class={className ? `roof-edge ${className}` : 'roof-edge'} aria-hidden="true" focusable="false">
      <pattern id={id} width="20" height="16" patternUnits="userSpaceOnUse">
        <path
          d="M-10 1a10 10 0 0 0 20 0a10 10 0 0 0 20 0M0 5a10 10 0 0 0 20 0"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        />
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
