import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { liveFix, type LocationState } from '../location';
import { MyLocation, NearMe } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { compassHeading } from './compass';
import type { MapView } from './index';
import { approximate } from './style';

interface MapControlsProps {
  view: MapView;
  loc: LocationState & { request: () => void };
  follow: boolean;
}

type MotionPermission = { requestPermission?: () => Promise<PermissionState> };

const hasCompass = typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;

function useCompass(on: boolean): number | undefined {
  const [heading, setHeading] = useState<number>();
  useEffect(() => {
    if (!on) return;
    const event = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    const onTurn = (e: Event) => setHeading(compassHeading(e as DeviceOrientationEvent));
    addEventListener(event, onTurn);
    return () => removeEventListener(event, onTurn);
  }, [on]);
  return on ? heading : undefined;
}

export function MapControls({ view, loc, follow: followFromStart }: MapControlsProps) {
  const me = liveFix(loc);
  const [follow, setFollow] = useState(followFromStart);
  const [asked, setAsked] = useState(false);
  const [beam, setBeam] = useState(false);
  const fresh = loc.status === 'fresh';
  const direction = follow && fresh && !!me && hasCompass;
  const beamOn = beam && fresh;
  const compass = useCompass(beamOn);
  const heading = beamOn ? (compass ?? me?.heading) : undefined;
  const zoomIn = useRef(followFromStart);

  useEffect(() => view.onPan(() => setFollow(false)), []);
  useEffect(() => {
    view.locate(me, heading);
  }, [me, heading]);
  useEffect(() => {
    if (!follow || !me) return;
    view.centre(me, zoomIn.current);
    zoomIn.current = false;
  }, [me]);

  const showDirection = () => {
    const motion = DeviceOrientationEvent as MotionPermission;
    Promise.resolve(motion.requestPermission ? motion.requestPermission() : 'granted').then(
      (r) => setBeam(r === 'granted'),
      () => {},
    );
  };
  const onTap = () => {
    if (direction) return beam ? setBeam(false) : showDirection();
    if (me) view.centre(me, true);
    else zoomIn.current = true;
    if (!me || loc.status === 'unavailable') {
      setAsked(true);
      if (loc.status !== 'locating') loc.request();
    }
    setFollow(true);
  };

  const hint =
    loc.status === 'unavailable' && (asked || me)
      ? t('here.off')
      : approximate(me)
        ? t('map.approximate')
        : asked && !me && loc.status === 'locating'
          ? t('location.mapWhy')
          : '';
  return (
    <>
      {asked && loc.status === 'off' ? (
        <div class="map-float">
          <LocationPrompt title={t('map.centre')} why={t('location.mapWhy')} off onUse={loc.request} />
        </div>
      ) : (
        hint && (
          <p class="card map-float" role="status">
            {hint}
          </p>
        )
      )}
      <button
        class="fab map-locate"
        type="button"
        aria-label={t(direction ? (beam ? 'map.hideDirection' : 'map.showDirection') : 'map.centre')}
        onClick={onTap}
      >
        {direction ? <NearMe /> : <MyLocation />}
      </button>
    </>
  );
}
