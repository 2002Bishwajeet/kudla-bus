import type { ComponentChildren } from 'preact';
import { Check } from './icons';

interface ChipGroupProps<T extends string> {
  /** The radios' shared `name`, unique on the page. */
  name: string;
  legend: string;
  legendClass?: string;
  class?: string;
  options: [T, ComponentChildren][];
  value?: T;
  onChange: (v: T) => void;
}

/** One choice as a row of M3 filter chips over radio buttons. */
export function ChipGroup<T extends string>({ name, legend, legendClass, class: cls, options, value, onChange }: ChipGroupProps<T>) {
  return (
    <fieldset class={cls}>
      <legend class={legendClass}>{legend}</legend>
      <div class="filter-chips">
        {options.map(([v, label]) => (
          <label class="filter-chip" key={v}>
            <input class="visually-hidden" type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            <span>
              {value === v && <Check />}
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
