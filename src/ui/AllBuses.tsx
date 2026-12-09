import { number } from '../format';
import { getLang, t } from '../i18n/t';

/** How many buses a stop shows before "All N buses". */
export const BUS_FOLD = 8;

export const allBusesLabel = (count: number): string => t('nearby.allRoutes', { n: number(count, getLang()) });

interface AllBusesToggleProps {
  open: boolean;
  count: number;
  onToggle: (open: boolean) => void;
}

export const AllBusesToggle = ({ open, count, onToggle }: AllBusesToggleProps) => (
  <button class="btn-text all-routes" type="button" aria-expanded={open} onClick={() => onToggle(!open)}>
    {open ? t('nearby.fewerRoutes') : allBusesLabel(count)}
  </button>
);
