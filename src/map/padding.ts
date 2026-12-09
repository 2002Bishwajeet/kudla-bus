/** Keeps what the camera frames clear of the attribution, the centre-on-me button and the sheet's overlap, with room for names beside the dots. */
export const EDGES = { top: 48, right: 96, bottom: 112, left: 96 };
const MIN_BOX_PX = 64;

const shrink = (size: number, sum: number) => Math.min(1, Math.max(0, size - MIN_BOX_PX) / sum);

/** `EDGES`, shrunk on each axis just enough to leave a framing box of at least `MIN_BOX_PX`, so short or narrow maps still fit their bounds. See issue 174. */
export function edges(width: number, height: number): typeof EDGES {
  const x = shrink(width, EDGES.left + EDGES.right);
  const y = shrink(height, EDGES.top + EDGES.bottom);
  return { top: EDGES.top * y, right: EDGES.right * x, bottom: EDGES.bottom * y, left: EDGES.left * x };
}
