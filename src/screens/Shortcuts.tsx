import { withCurrentIds, type NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { pinName, targetOf } from '../names';
import { recents, type Pinned } from '../storage';
import { History, PushPin } from '../ui/icons';
import { RoutePlate } from '../ui/RoutePlate';

/** `recent` adds the recents after the pins; the wide rail leaves them to the search view. See issue 208. */
export function Shortcuts({ data, pins, recent }: { data: NetworkData; pins: Pinned[]; recent: boolean }) {
  const lang = getLang();
  const shortcuts = [
    ...pins.map((p) => ({ ...p, label: pinName(data, p, lang) || p.name, pin: true })),
    ...withCurrentIds(data, recent ? recents.get() : [])
      .filter((r) => !pins.some((p) => p.kind === r.kind && p.id === r.id))
      .map((r) => ({ ...r, label: pinName(data, r, lang) || r.label, pin: false })),
  ];
  if (!shortcuts.length) return null;

  return (
    <ul class="chip-row" aria-label={t(recent ? 'nearby.shortcuts' : 'settings.pinned')}>
      {shortcuts.map((s) => (
        <li key={s.kind + s.id}>
          <a class="chip" href={targetOf(s.kind, s.id)}>
            {s.pin ? <PushPin /> : <History />}
            {s.kind === 'route' ? <RoutePlate number={s.label} size="small" /> : <span>{s.label}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}
