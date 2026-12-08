// Placeholder until the Nearby issue lands.
import { t } from '../i18n/t';
import { RoofEdge } from '../ui/RoofEdge';

export function Nearby() {
  return (
    <section class="placeholder">
      <RoofEdge class="roof-field" />
      <h2 class="headline-small">{t('nav.nearby')}</h2>
    </section>
  );
}
