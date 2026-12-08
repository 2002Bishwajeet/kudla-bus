import { useEffect, useRef, useState } from 'preact/hooks';
import { useNetwork } from '../data';
import { getLang, t } from '../i18n/t';
import { stopName } from '../names';
import { HereButton, HereReport } from '../screens/HereReport';
import type { Stop } from '../types';
import { Close } from '../ui/icons';
import { MapsLink } from '../ui/MapsLink';
import { useOnline } from '../ui/Report';

interface ApproxStopProps {
  stop: Stop;
  onClose: () => void;
}

export function ApproxStop({ stop, onClose }: ApproxStopProps) {
  const [here, setHere] = useState(false);
  const net = useNetwork();
  const online = useOnline();
  const name = stopName(stop, getLang());
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    panel.current!.focus();
  }, []);
  const close = () => {
    opener.current?.focus();
    onClose();
  };

  return (
    <section class="card map-float approx-stop" ref={panel} tabIndex={-1} aria-labelledby="approx-stop-name">
      <div class="approx-stop-head">
        <h3 class="card-title" id="approx-stop-name">
          {name}
        </h3>
        <button class="icon-btn" type="button" aria-label={t('action.close')} onClick={close}>
          <Close />
        </button>
      </div>
      <p class="card-meta">{t('route.approx')}</p>
      <p class="card-meta" id="approx-stop-privacy">
        {t('here.privacy')}
      </p>
      <div class="approx-stop-actions">
        <MapsLink mode="place" stop={stop} name={name} />
        <HereButton open={here} onToggle={setHere} aria-describedby="approx-stop-privacy" />
      </div>
      {here && net.status === 'ready' && <HereReport stop={stop.name.en} version={net.data.network.version} online={online} />}
    </section>
  );
}
