export interface Orientation {
  alpha: number | null;
  absolute: boolean;
  webkitCompassHeading?: number;
}

/** Degrees clockwise from north that the top of the phone points to, when the phone knows north. */
export const compassHeading = ({ alpha, absolute, webkitCompassHeading }: Orientation): number | undefined =>
  webkitCompassHeading ?? (absolute && alpha !== null ? (360 - alpha) % 360 : undefined);
