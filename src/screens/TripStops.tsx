import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { number } from '../format';
import { getLang, t } from '../i18n/t';
import { stopLabel } from '../names';
import type { TripOption } from '../routing/plan';
import { rides } from '../trip';
import { RideStop, RideStrip } from '../ui/RideStrip';

interface TripStopsProps {
  option: TripOption;
  /** Stops already passed on the trip in progress; left out while planning, where boarding is marked like getting off. */
  gone?: number;
  data: NetworkData;
}

export function TripStops({ option, gone, data }: TripStopsProps) {
  const lang = getLang();
  const [showPassed, setShowPassed] = useState(false);
  const all = rides(option);
  const planning = gone === undefined;
  const passed = gone ?? 0;
  const folds = passed > 1;
  const rows = all.flatMap((r, l) =>
    r.stopIds.map((id, i) => {
      const isExit = i === r.stopIds.length - 1;
      const name = stopLabel(data, id, lang);
      const text =
        i === 0 ? t('plan.board', { stop: name }) : isExit ? t(l < all.length - 1 ? 'plan.changeAt' : 'plan.getOff', { stop: name }) : name;
      return { key: `${l}-${i}`, text, isExit, marked: isExit || (planning && i === 0) };
    }),
  );

  return (
    <RideStrip>
      {folds && (
        <RideStop kind="passed">
          <button class="btn-text ride-fold" type="button" aria-expanded={showPassed} onClick={() => setShowPassed(!showPassed)}>
            {t('trip.stopsPassed', { n: number(passed, lang) })}
          </button>
        </RideStop>
      )}
      {rows
        .map(({ key, text, isExit, marked }, k) => {
          const next = !planning && k === passed;
          return (
            <RideStop
              key={key}
              kind={k < passed ? 'passed' : isExit ? 'off' : undefined}
              aside={k < passed ? t('trip.passed') : next ? t('trip.next') : undefined}
              current={next}
            >
              {next || marked ? <strong>{text}</strong> : text}
            </RideStop>
          );
        })
        .slice(folds && !showPassed ? passed : 0)}
    </RideStrip>
  );
}
