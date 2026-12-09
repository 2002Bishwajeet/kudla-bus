import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { busFilter, type BusFilter } from '../storage';
import { ChipGroup } from './ChipGroup';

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

export const OperatorFilter = ({ value, onChange, showLabel }: { value: BusFilter; onChange: (v: BusFilter) => void; showLabel?: boolean }) => (
  <ChipGroup
    class="operator-filter"
    name="bus-filter"
    legend={t('filter.label')}
    legendClass={showLabel ? 'list-header' : 'visually-hidden'}
    options={OPTIONS.map(([v, key]) => [v, t(key)])}
    value={value}
    onChange={onChange}
  />
);
