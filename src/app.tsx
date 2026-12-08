import { useEffect, useState } from 'preact/hooks';
import { useNetwork } from './data';
import { getLang, setLang, t, type Lang } from './i18n/t';
import { back, useRoute, type AppRoute } from './router';
import { Nearby } from './screens/Nearby';
import { Plan } from './screens/Plan';
import { Routes } from './screens/Routes';
import { Settings } from './screens/Settings';
import { BRAND, BrandMark } from './ui/BrandMark';
import { ArrowBack, DirectionsBus, NearMe, Route, Settings as SettingsIcon } from './ui/icons';
import { Loading } from './ui/Loading';
import { RoutePlate } from './ui/RoutePlate';
import { TopArea, type TopBar } from './ui/TopArea';

const TABS = [
  { name: 'nearby', label: 'nav.nearby', Icon: NearMe },
  { name: 'plan', label: 'nav.plan', Icon: Route },
  { name: 'routes', label: 'nav.routes', Icon: DirectionsBus },
] as const;

// Which tab a screen belongs to, and where its back button goes on a cold deep link.
const PARENT: Partial<Record<AppRoute['name'], AppRoute>> = {
  route: { name: 'routes', params: {} },
  trip: { name: 'plan', params: {} },
  settings: { name: 'nearby', params: {} },
};

export function App() {
  const route = useRoute();
  const net = useNetwork();
  const [lang, setLangState] = useState(getLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => scrollTo(0, 0), [route]);

  const changeLang = (l: Lang) => {
    setLang(l);
    setLangState(l);
  };

  const parent = PARENT[route.name];
  const tab = parent && route.name !== 'settings' ? parent.name : route.name;
  const routeNumber =
    route.name === 'route'
      ? (net.status === 'ready' && net.data.routeById.get(route.params.id)?.number) || route.params.id
      : '';
  const heading = route.name === 'settings' ? t('nav.settings') : route.name === 'trip' ? t('nav.trip') : routeNumber;

  useEffect(() => {
    document.title = heading ? `${heading} · ${BRAND}` : BRAND;
  }, [heading]);

  const top: TopBar = {
    start: parent && (
      <button class="icon-btn" type="button" aria-label={t('action.back')} onClick={() => back(parent)}>
        <ArrowBack />
      </button>
    ),
    title: routeNumber ? <RoutePlate number={routeNumber} size="large" /> : heading || <BrandMark />,
    end: route.name !== 'settings' && (
      <a class="icon-btn" href="#/settings" aria-label={t('nav.settings')}>
        <SettingsIcon />
      </a>
    ),
  };

  // Route detail and trip get their screens in later issues; until then only their app bar shows.
  const Screen = route.name === 'plan' ? Plan : route.name === 'routes' ? Routes : null;
  const body =
    route.name === 'settings' ? (
      <Settings lang={lang} onLang={changeLang} net={net} />
    ) : net.status === 'error' ? (
      <div class="page">
        <div class="card empty">
          <p>{t('state.offlineFirst')}</p>
          <button class="btn" type="button" onClick={net.retry}>
            {t('action.retry')}
          </button>
        </div>
      </div>
    ) : net.status === 'ready' && Screen ? (
      <Screen />
    ) : Screen || route.name === 'nearby' ? (
      <Loading />
    ) : null;

  return (
    <>
      {route.name === 'nearby' && net.status === 'ready' ? (
        <Nearby top={top} />
      ) : (
        <>
          <TopArea {...top} />
          <main class="shell-main" aria-busy={net.status === 'loading' && route.name !== 'settings'}>
            {body}
          </main>
        </>
      )}
      <nav class="nav-bar">
        {TABS.map(({ name, label, Icon }) => (
          <a class="nav-item" key={name} href={`#/${name}`} aria-current={tab === name ? 'page' : undefined}>
            <span class="nav-indicator">
              <Icon />
            </span>
            {t(label)}
          </a>
        ))}
      </nav>
    </>
  );
}
