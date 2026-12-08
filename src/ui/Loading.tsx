import { t } from '../i18n/t';

// The one loading state for screens waiting on network.json. The bar's pulse stops under reduced motion (components.css).
export function Loading() {
  return (
    <div class="loading" role="status">
      <span class="loading-bar" aria-hidden="true" />
      <p>{t('state.loading')}</p>
    </div>
  );
}
