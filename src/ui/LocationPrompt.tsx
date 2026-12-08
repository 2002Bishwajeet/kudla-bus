import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { t } from '../i18n/t';
import { locationHelp } from '../location';
import { ChevronRight, MyLocation } from './icons';

interface LocationPromptProps {
  title: string;
  why: string;
  off: boolean;
  onUse: () => void;
  children?: ComponentChildren;
}

const help = () => locationHelp(navigator.userAgent, navigator.maxTouchPoints, matchMedia('(display-mode: standalone)').matches);

export function LocationHelp() {
  return (
    <details class="location-help">
      <summary>
        <ChevronRight />
        {t('location.howOn')}
      </summary>
      <p>{t(`location.help.${help()}`)}</p>
    </details>
  );
}

export function LocationPrompt({ title, why, off, onUse, children }: LocationPromptProps) {
  const id = useId();
  return (
    <section class="card empty location-prompt" aria-labelledby={id}>
      <h2 id={id} class="card-title">
        {off ? t('location.offTitle') : title}
      </h2>
      {off ? <LocationHelp /> : <p>{why}</p>}
      <button class="btn" type="button" onClick={onUse}>
        <MyLocation />
        {t(off ? 'action.retry' : 'location.use')}
      </button>
      {children}
    </section>
  );
}
