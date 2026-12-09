import { useEffect, useState } from 'preact/hooks';
import { t, type Lang } from '../i18n/t';
import { EmptyState } from '../ui/EmptyState';
import { Loading } from '../ui/Loading';

type Screen = typeof import('./Privacy');

export function LazyPrivacy(props: { wide: boolean; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let live = true;
    import('./Privacy').then(
      (m) => live && setScreen(m),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [failed]);
  if (screen) return <screen.Privacy {...props} />;
  if (!failed) return <Loading />;
  return (
    <div class="page">
      <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={() => setFailed(false)} />
    </div>
  );
}
