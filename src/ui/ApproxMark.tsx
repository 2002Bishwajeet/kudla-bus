import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { stopName } from '../names';
import { placed, rideEnds, towardAfter } from '../routing/boarding';
import { HereButton, HereReport } from '../screens/HereReport';
import type { Ride } from '../trip';

interface ApproxMarkProps {
  data: NetworkData;
  ride: Ride;
  end: 'board' | 'alight';
}

/** Says the ride's board or get-off stop is only roughly placed and lets a rider standing there mark it; nothing when it is placed. */
export function ApproxMark({ data, ride, end }: ApproxMarkProps) {
  const [open, setOpen] = useState(false);
  const route = data.routeById.get(ride.routeId)!;
  const boarding = end === 'board';
  const stop = data.stopById.get(boarding ? ride.boardStopId : ride.alightStopId)!;
  if (!placed(stop, rideEnds(data.stopById, ride, route)[end]).approx) return null;
  return (
    <div class="approx-mark">
      <p class="card-meta">{t('approx.note')}</p>
      <HereButton open={open} onToggle={setOpen} name={stopName(stop, getLang())} label="approx.mark" />
      {open && (
        <HereReport
          stopId={stop.id}
          name={stop.name.en}
          route={route}
          toward={boarding ? ride.stopIds[1] : towardAfter(route, ride)}
          data={data}
          onSent={() => setOpen(false)}
        />
      )}
    </div>
  );
}
