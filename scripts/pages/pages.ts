import { pointText } from '../../src/geocode';
import { mapsLink } from '../../src/maps-link';
import { href } from '../../src/router';
import type { Departures, Network, Route, Stop } from '../../src/types';
import { BRAND, esc, fill, layout, type Crumb, type Page } from './layout';

/** Directories the pages are written to: the service worker neither precaches nor falls back to the app under them. */
export const PAGE_DIRS = ['route', 'stop', 'routes'] as const;

const BUSY_ROUTES = 5;
const RELATED_STOPS = 3;
const HOME: Crumb = { name: BRAND, path: '' };
const ROUTES: Crumb = { name: fill('route.all'), path: 'routes/' };
const DAYS: Record<Departures['days'], string> = { daily: 'daily', weekdays: 'Monday to Saturday', sundays: 'Sundays' };

export const busyStops = (net: Network): Stop[] =>
  net.stops.filter((s) => net.routes.filter((r) => r.stopIds.includes(s.id)).length >= BUSY_ROUTES);

function site(net: Network) {
  const stops = new Map(net.stops.map((s) => [s.id, s]));
  const busy = new Set(busyStops(net).map((s) => s.id));
  const en = (id: string) => stops.get(id)?.name.en ?? id;
  const named = (id: string) => {
    const kn = stops.get(id)?.name.kn;
    return esc(en(id)) + (kn ? ` <span lang="kn">${esc(kn)}</span>` : '');
  };
  const stopLink = (id: string) => (busy.has(id) ? `<a href="../../stop/${id}/">${named(id)}</a>` : named(id));
  const plate = (r: Route, to: string) => `<a href="${to}">${esc(r.number)}</a>`;
  const app = (route: Parameters<typeof href>[0]) => `../../${href(route)}`;
  const operator = (r: Route) => `${fill(`operator.${r.operator}`)} bus`;
  const often = (r: Route) => (r.headwayMin ? fill('everyMin', { min: r.headwayMin }) : r.headwayText === 'Unknown' ? '' : r.headwayText);
  const line = (...parts: string[]) => parts.filter(Boolean).join(' · ');

  function fare(r: Route): string {
    const f = net.fares.find((x) => x.operator === r.operator);
    if (!f) return '';
    const from = `Fare ${fill('fareFrom', { inr: f.minimumInr })}`;
    return f.studentDiscountPct ? `${from} (${fill(f.studentNote || 'studentOff',{ pct: f.studentDiscountPct })})` : from;
  }

  function stopItems(r: Route): string {
    const gaps = (after: number) =>
      (r.missing ?? []).filter((m) => m.after === after).flatMap((m) => m.names.map((n) => `<li class="gap">${esc(n)}: ${fill('route.unlocated').toLowerCase()}</li>`));
    return [...gaps(-1), ...r.stopIds.flatMap((id, i) => [`<li>${stopLink(id)}</li>`, ...gaps(i)])].join('\n');
  }

  function departures(r: Route): string {
    if (!r.departures?.length) return '';
    const items = r.departures.map((d) => `<li>From ${esc(en(d.fromStopId))} (${DAYS[d.days]}): ${d.times.join(', ')}. Checked ${d.checked}.</li>`);
    return `<h2>Departure times</h2>\n<ul>\n${items.join('\n')}\n</ul>`;
  }

  function related(r: Route): string {
    const own = new Set(r.stopIds);
    const shared = net.routes
      .map((o) => ({ o, n: new Set(o.stopIds.filter((id) => own.has(id))).size }))
      .filter(({ o, n }) => o !== r && n >= RELATED_STOPS)
      .sort((a, b) => b.n - a.n);
    if (!shared.length) return '';
    return `<section class="related" aria-labelledby="related">\n<h2 id="related">Routes sharing ${RELATED_STOPS} or more stops</h2>\n<p class="plates">${shared.map(({ o }) => plate(o, `../${o.id}/`)).join(' ')}</p>\n</section>`;
  }

  function routePage(r: Route): Page {
    const [from, to] = [en(r.from), en(r.to)];
    const freq = often(r);
    const incomplete = r.numberConfidence !== 'current' || !!r.missing?.length;
    return {
      path: `route/${r.id}/`,
      title: `${r.number} bus route in Mangalore: ${from} to ${to} | ${BRAND}`,
      description: `${operator(r)} ${r.number} runs from ${from} to ${to}: ${r.stopIds.length} stops${freq && `, ${freq}`}.`,
      crumbs: [HOME, ROUTES, { name: r.number, path: `route/${r.id}/` }],
      body: [
        `<h1><span class="plate">${esc(r.number)}</span><span class="vh">:</span> ${esc(from)} → ${esc(to)}</h1>`,
        `<p class="meta">${line(operator(r), freq, fare(r))}</p>`,
        incomplete ? '<p class="note">Stops may be incomplete.</p>' : '',
        `<p class="actions"><a class="btn" href="${app({ name: 'route', params: { id: r.id } })}">Open in app</a><a class="btn" href="${app({ name: 'plan', params: {} })}">Plan a trip</a></p>`,
        departures(r),
        `<h2>${fill('route.stops')}</h2>\n<ol class="stops">\n${stopItems(r)}\n</ol>`,
        related(r),
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  function stopPage(s: Stop): Page {
    const through = net.routes.filter((r) => r.stopIds.includes(s.id));
    const walk = mapsLink(s, 'directions')!;
    const routeItems = through.map((r) => {
      const toward = r.to === s.id && !r.oneWay ? r.from : r.to;
      return `<li>${plate(r, `../../route/${r.id}/`)} ${line(`to ${esc(en(toward))}`, often(r))}</li>`;
    });
    const points = (s.points ?? []).map((p) => {
      const at = line(p.toward ? `toward ${esc(en(p.toward))}` : '', p.routes ? `for ${esc(p.routes.join(', '))}` : '', pointText(p));
      return `<li>${at} · <a href="${esc(mapsLink(p, 'directions')!)}">${fill('maps.walk')}</a></li>`;
    });
    return {
      path: `stop/${s.id}/`,
      title: `Buses from ${s.name.en}, Mangalore: routes and stops | ${BRAND}`,
      description: `${through.length} bus routes stop at ${s.name.en}, Mangalore: ${through.map((r) => r.number).join(', ')}.`,
      crumbs: [HOME, { name: s.name.en, path: `stop/${s.id}/` }],
      body: [
        `<h1>${named(s.id)}</h1>`,
        `<p class="meta">${pointText(s)} · <a href="${esc(walk)}">${fill('maps.walk')}</a> (Google Maps)</p>`,
        s.approx ? `<p class="note">${fill('approx.note')}.</p>` : '',
        `<p class="actions"><a class="btn" href="${app({ name: 'nearby', params: { stop: s.id } })}">Open in app</a></p>`,
        points.length ? `<h2>Boarding points</h2>\n<ul>\n${points.join('\n')}\n</ul>` : '',
        `<h2>${through.length} bus routes</h2>\n<ul class="lines">\n${routeItems.join('\n')}\n</ul>`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  const index: Page = {
    path: ROUTES.path,
    title: `All bus routes in Mangalore | ${BRAND}`,
    description: `Every city bus route in Mangalore, private and KSRTC: ${net.routes.length} routes with their stops, how often they run and fares.`,
    crumbs: [HOME, ROUTES],
    body: `<h1>Bus routes in Mangalore</h1>\n<ul class="lines">\n${net.routes
      .map((r) => `<li>${plate(r, `../route/${r.id}/`)} ${esc(en(r.from))} → ${esc(en(r.to))}`)
      .join('\n')}\n</ul>`,
  };

  return [...net.routes.map(routePage), ...[...busy].map((id) => stopPage(stops.get(id)!)), index];
}

const sitemap = (urls: string[], lastmod: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${u}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;

/** Static search pages for `net`, keyed by their file path under dist/; `siteUrl` is the absolute app URL with a trailing slash. */
export function buildPages(net: Network, siteUrl: string): Map<string, string> {
  const pages = site(net);
  const files = new Map(pages.map((p) => [`${p.path}index.html`, layout(p, siteUrl)]));
  files.set('sitemap.xml', sitemap([siteUrl, ...pages.map((p) => siteUrl + p.path)], net.version));
  return files;
}
