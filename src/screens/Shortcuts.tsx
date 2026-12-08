import { withCurrentIds, type NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { labelOf, targetOf } from '../names';
import { recents, type Pinned } from '../storage';
import { History, PushPin } from '../ui/icons';
import { RoutePlate } from '../ui/RoutePlate';

export function Shortcuts({ data, pins }: { data: NetworkData; pins: Pinned[] }) {
  const lang = getLang();
  const shortcuts = [
    ...pins.map((p) => ({ ...p, label: labelOf(data, p.kind, p.id, lang) || p.name, pin: true })),
    ...withCurrentIds(data, recents.get())
      .filter((r) => !pins.some((p) => p.kind === r.kind && p.id === r.id))
      .map((r) => ({ ...r, label: labelOf(data, r.kind, r.id, lang) || r.label, pin: false })),
  ];
  if (!shortcuts.length) return null;

  return (
    <ul class="chip-row" aria-label={t('nearby.shortcuts')}>
      {shortcuts.map((s) => (
        <li key={s.kind + s.id}>
          {s.kind === 'route' ? (
            <a class="plate-link" href={targetOf(s.kind, s.id)}>
              <RoutePlate number={s.label} />
            </a>
          ) : (
            <a class="chip" href={targetOf(s.kind, s.id)}>
              {s.pin ? <PushPin /> : <History />}
              <span>{s.label}</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
