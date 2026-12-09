import { useId, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { labelOf } from '../names';
import { feedback } from '../report';
import { search } from '../routing/search';
import { ChipGroup } from '../ui/ChipGroup';
import { Report } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';

const FOUND = 5;
const NONE = '';

interface PickProps {
  kind: 'stop' | 'route';
  data: NetworkData;
  value?: string;
  onChange: (id?: string) => void;
}

/** An optional stop or bus for the report, found with the app's search. */
export function Pick({ kind, data, value, onChange }: PickProps) {
  const [query, setQuery] = useState('');
  const id = useId();
  const lang = getLang();
  const legend = t(`report.${kind}`);
  const found = search(data.network.searchIndex, query)
    .filter((r) => r.kind === kind && r.id !== value)
    .slice(0, FOUND)
    .map((r) => r.id);
  const ids = value ? [value, ...found] : found;
  const label = (i: string) => (kind === 'route' ? <RoutePlate number={labelOf(data, kind, i, lang)!} /> : labelOf(data, kind, i, lang));
  return (
    <>
      <label for={id}>{legend}</label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={query}
        onInput={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      {ids.length > 0 && (
        <ChipGroup
          name={id}
          legend={legend}
          legendClass="visually-hidden"
          options={[NONE, ...ids].map((i) => [i, i ? label(i) : t('report.none')])}
          value={value ?? NONE}
          onChange={(v) => onChange(v || undefined)}
        />
      )}
    </>
  );
}

/** Report a problem from Settings → About, about a stop or bus the rider may choose. */
export function ProblemReport({ data }: { data?: NetworkData }) {
  const [stopId, setStopId] = useState<string>();
  const [route, setRoute] = useState<string>();
  return (
    <Report
      label="report.problem"
      toReport={(text, client) => {
        setStopId(undefined);
        setRoute(undefined);
        return feedback(text, client, { stopId, route });
      }}
    >
      {data && (
        <>
          <Pick kind="stop" data={data} value={stopId} onChange={setStopId} />
          <Pick kind="route" data={data} value={route} onChange={setRoute} />
        </>
      )}
    </Report>
  );
}
