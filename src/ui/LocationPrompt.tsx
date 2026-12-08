import { t } from '../i18n/t';
import { MyLocation } from './icons';

interface LocationPromptProps {
  title: string;
  why: string;
  onUse: () => void;
}

/** Says why before the browser asks: the only way into a location prompt (#72). */
export function LocationPrompt({ title, why, onUse }: LocationPromptProps) {
  return (
    <section class="card location-prompt" aria-labelledby="location-prompt">
      <h2 id="location-prompt" class="card-title">
        {title}
      </h2>
      <p>{why}</p>
      <button class="btn" type="button" onClick={onUse}>
        <MyLocation />
        {t('location.use')}
      </button>
    </section>
  );
}
