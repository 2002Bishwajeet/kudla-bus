import { useLoad } from '../data';
import { t, type Lang } from '../i18n/t';
import { EmptyState } from '../ui/EmptyState';
import { Loading } from '../ui/Loading';

const loadPrivacy = () => import('./Privacy');

export function LazyPrivacy(props: { wide: boolean; lang: Lang }) {
  const chunk = useLoad(loadPrivacy);
  if (chunk.status === 'ready') return <chunk.data.Privacy {...props} />;
  if (chunk.status === 'loading') return <Loading />;
  return (
    <div class="page">
      <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={chunk.retry} />
    </div>
  );
}
