export const BRAND = 'Mangalore Bus';
export const HOME_TITLE = `${BRAND}: city bus routes, stops & timings`;

export function BrandMark() {
  return (
    <span class="brand-mark">
      <span class="plate brand-plate" aria-hidden="true">
        MB
      </span>
      {BRAND}
    </span>
  );
}
