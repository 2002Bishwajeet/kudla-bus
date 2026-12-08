import { t } from '../i18n/t';
import type { Operator } from '../types';

export const OperatorBadge = ({ operator }: { operator: Operator }) => (
  <span class={`badge badge-${operator}`}>{t(`operator.${operator}`)}</span>
);
