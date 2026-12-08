import { t } from '../i18n/t';

export function RoutePlate({ number, size }: { number: string; size?: 'large' }) {
  return (
    <span class={size === 'large' ? 'plate plate-large' : 'plate'} role="img" aria-label={t('route.plate', { number })}>
      {number}
    </span>
  );
}
