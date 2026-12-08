import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { busFilter, type BusFilter } from '../storage';

const OPTIONS: [BusFilter, string][] = [
  ['all', 'filter.all'],
  ['private', 'operator.private'],
  ['ksrtc', 'operator.ksrtc'],
];

/** The saved bus filter and a setter that saves it, so every screen opens with the last choice. */
export function useBusFilter() {
  const [filter, setFilter] = useState(busFilter.get);
  const pick = (f: BusFilter) => {
    busFilter.set(f);
    setFilter(f);
  };
  return [filter, pick] as const;
}

export function OperatorFilter({
  value,
  onChange,
  showLabel,
}: {
  value: BusFilter;
  onChange: (v: BusFilter) => void;
  showLabel?: boolean;
}) {
  return (
    <fieldset class="operator-filter">
      <legend class={showLabel ? 'list-header' : 'visually-hidden'}>{t('filter.label')}</legend>
      <div class="segmented">
        {OPTIONS.map(([v, key]) => (
          <label class="segment" key={v}>
            <input class="visually-hidden" type="radio" name="bus-filter" checked={value === v} onChange={() => onChange(v)} />
            <span>{t(key)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
