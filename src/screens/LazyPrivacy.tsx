import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '../i18n/t';
import { Loading } from '../ui/Loading';

type Screen = typeof import('./Privacy');

/** The privacy and terms screen, loaded on first visit so its text stays out of the shell budget. */
export function LazyPrivacy(props: { wide: boolean; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>();
  useEffect(() => {
    let live = true;
    import('./Privacy').then((m) => live && setScreen(m));
    return () => {
      live = false;
    };
  }, []);
  return screen ? <screen.Privacy {...props} /> : <Loading />;
}
