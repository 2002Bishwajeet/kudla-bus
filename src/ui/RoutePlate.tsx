import { t } from '../i18n/t';

export function RoutePlate({ number, size }: { number: string; size?: 'large' | 'small' }) {
  return (
    <span class={size ? `plate plate-${size}` : 'plate'} role="img" aria-label={t('route.plate', { number })}>
      {number}
    </span>
  );
}
