import { BRAND } from '../brand';
import glyph from './brand-glyph.json';

export function BrandMark() {
  return (
    <span class="brand-mark">
      <span class="plate brand-plate" aria-hidden="true">
        <svg width={glyph.width} height={glyph.height} viewBox={`0 0 ${glyph.width} ${glyph.height}`} fill="currentColor" focusable="false">
          <path fill-rule="evenodd" d={glyph.d} />
        </svg>
      </span>
      {BRAND}
    </span>
  );
}
