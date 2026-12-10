import { t } from '../i18n/t';

interface RoutePlateProps {
  number: string;
  size?: 'large' | 'small';
  /** The outline plate of a route only old lists give (issue 305). */
  unconfirmed?: boolean;
}

export function RoutePlate({ number, size, unconfirmed }: RoutePlateProps) {
  const cls = ['plate', size && `plate-${size}`, unconfirmed && 'plate-unconfirmed'].filter(Boolean).join(' ');
  return (
    <span class={cls} role="img" aria-label={t(unconfirmed ? 'route.plateUnconfirmed' : 'route.plate', { number })}>
      {number}
    </span>
  );
}
