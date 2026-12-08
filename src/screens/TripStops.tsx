import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { number } from '../format';
import { getLang, t } from '../i18n/t';
import { stopLabel } from '../names';
import { passedStops, rides, type ActiveTrip } from '../trip';
import { RideStop, RideStrip } from '../ui/RideStrip';

export function TripStops({ trip, data }: { trip: ActiveTrip; data: NetworkData }) {
  const lang = getLang();
  const [showPassed, setShowPassed] = useState(false);
  const all = rides(trip.option);
  const gone = passedStops(trip);
  const folds = gone > 1;
  const rows = all.flatMap((r, l) =>
    r.stopIds.map((id, i) => {
      const isExit = i === r.stopIds.length - 1;
      const name = stopLabel(data, id, lang);
      const text =
        i === 0 ? t('plan.board', { stop: name }) : isExit ? t(l < all.length - 1 ? 'plan.changeAt' : 'plan.getOff', { stop: name }) : name;
      return { key: `${l}-${i}`, text, isExit };
    }),
  );

  return (
    <RideStrip>
      {folds && (
        <RideStop kind="passed">
          <button class="btn-text ride-fold" type="button" aria-expanded={showPassed} onClick={() => setShowPassed(!showPassed)}>
            {t('trip.stopsPassed', { n: number(gone, lang) })}
          </button>
        </RideStop>
      )}
      {rows
        .map(({ key, text, isExit }, k) => {
          const next = k === gone;
          return (
            <RideStop
              key={key}
              kind={k < gone ? 'passed' : isExit ? 'off' : undefined}
              aside={k < gone ? t('trip.passed') : next ? t('trip.next') : undefined}
              current={next}
            >
              {next || isExit ? <strong>{text}</strong> : text}
            </RideStop>
          );
        })
        .slice(folds && !showPassed ? gone : 0)}
    </RideStrip>
  );
}
