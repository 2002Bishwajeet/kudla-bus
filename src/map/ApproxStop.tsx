import { useState } from 'preact/hooks';
import { useNetwork } from '../data';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen } from '../location';
import { useOnline } from '../online';
import { HereReport } from '../screens/HereReport';
import { stopName } from '../screens/SearchView';
import type { Stop } from '../types';
import { Close } from '../ui/icons';
import { FindInMaps } from '../ui/MapsLink';

interface ApproxStopProps {
  stop: Stop;
  onClose: () => void;
}

export function ApproxStop({ stop, onClose }: ApproxStopProps) {
  const [here, setHere] = useState(false);
  const net = useNetwork();
  const online = useOnline();
  const name = stopName(stop, getLang());

  return (
    <section class="card map-float approx-stop" aria-labelledby="approx-stop-name">
      <div class="approx-stop-head">
        <h3 class="card-title" id="approx-stop-name">
          {name}
        </h3>
        <button class="icon-btn" type="button" aria-label={t('action.close')} onClick={onClose}>
          <Close />
        </button>
      </div>
      <p class="card-meta">{t('route.approx')}</p>
      <div class="approx-stop-actions">
        <FindInMaps stop={stop} name={name} />
        <button
          class="btn-text"
          type="button"
          aria-expanded={here}
          onClick={() => {
            if (!here) askOnNextScreen();
            setHere(!here);
          }}
        >
          {t('here.button')}
        </button>
      </div>
      {here && net.status === 'ready' && <HereReport stop={stop.name.en} version={net.data.network.version} online={online} />}
    </section>
  );
}
