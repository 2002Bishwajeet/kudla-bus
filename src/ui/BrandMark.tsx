export const BRAND = 'Kudla Bus';

export function BrandMark() {
  return (
    <span class="brand-mark">
      <span class="plate brand-plate" aria-hidden="true">
        KB
      </span>
      {BRAND}
    </span>
  );
}
