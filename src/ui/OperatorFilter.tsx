import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { busFilter, type BusFilter } from '../storage';
import { Check } from './icons';

const OPTIONS: [BusFilter, string][] = [
  ['all', 'filter.all'],
  ['private', 'operator.private'],
  ['ksrtc', 'operator.ksrtc'],
];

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
      <div class="filter-chips">
        {OPTIONS.map(([v, key]) => (
          <label class="filter-chip" key={v}>
            <input class="visually-hidden" type="radio" name="bus-filter" checked={value === v} onChange={() => onChange(v)} />
            <span>
              {value === v && <Check />}
              {t(key)}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
