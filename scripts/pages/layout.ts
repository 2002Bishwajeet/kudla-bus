import en from '../../src/i18n/en.json';

export const BRAND = 'Mangalore Bus';

const strings: Record<string, string> = en;

export const fill = (key: string, vars: Record<string, string | number> = {}): string =>
  strings[key].replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Crumb {
  name: string;
  path: string;
}

export interface Page {
  path: string;
  title: string;
  description: string;
  crumbs: Crumb[];
  body: string;
}

const CSS = `:root{color-scheme:light dark;--bg:#fff8f1;--fg:#201b11;--muted:#4e4633;--card:#f7eddc;--line:#d2c5ac;--link:#765a00;--edge:transparent;--fill:#141414;--on-fill:#ffc928;font:16px/24px system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans','Noto Sans Kannada',sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#171309;--fg:#ebe1d1;--muted:#d2c5ac;--card:#241f15;--line:#4e4633;--link:#f4bf1b;--edge:#4e4633;--fill:#ffc928;--on-fill:#141414}}
body{margin:0;background:var(--bg);color:var(--fg)}
a{color:var(--link)}
a:focus-visible{outline:2px solid var(--link);outline-offset:2px}
header{position:relative;background:#ffc928;color:#141414;padding:12px max(16px,calc(50% - 344px))}
header::after{content:'';position:absolute;top:100%;left:0;right:0;height:8px;background:#ffc928;-webkit-mask:radial-gradient(circle at 50% 0,#000 7.5px,transparent 8px) 0 0/16px 8px repeat-x;mask:radial-gradient(circle at 50% 0,#000 7.5px,transparent 8px) 0 0/16px 8px repeat-x}
header ol{display:flex;flex-wrap:wrap;gap:4px 8px;margin:0;padding:0;list-style:none;font-weight:500}
header li+li::before{content:'›';margin-right:8px}
header a{color:inherit}
header a:focus-visible{outline-color:#141414}
header li:first-child a{font-weight:700;text-decoration:none}
main,footer{max-width:688px;margin:0 auto;padding:24px 16px}
h1{margin:8px 0 12px;font-size:28px;line-height:36px;font-weight:500}
h2{margin:32px 0 8px;font-size:22px;line-height:28px;font-weight:500}
.plate,.lines a,.plates a{display:inline-block;min-width:32px;padding:3px 6px;border:1px solid var(--edge);border-radius:4px;background:#141414;color:#ffc928;font-weight:700;line-height:18px;text-align:center;text-decoration:none;font-variant-numeric:tabular-nums;white-space:nowrap}
h1 .plate{padding:6px 10px;font-size:24px;line-height:24px;vertical-align:2px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.meta,.note,footer{color:var(--muted)}
.note{padding:8px 12px;border-radius:12px;background:var(--card)}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}
.btn{display:inline-block;padding:10px 24px;border-radius:20px;background:var(--fill);color:var(--on-fill);font-weight:500;text-decoration:none}
.btn+.btn{background:var(--card);color:var(--fg)}
ol,ul{padding-left:24px}
li{margin:6px 0}
.lines{padding:0;list-style:none}
.lines li{display:flex;gap:12px;align-items:baseline}
.gap{color:var(--muted);font-style:italic}
.plates{display:flex;flex-wrap:wrap;gap:8px}
footer{border-top:1px solid var(--line);font-size:14px;line-height:20px}`;

const link = (path: string, depth: number) => '../'.repeat(depth) + path;

function breadcrumbs(crumbs: Crumb[], site: string): string {
  const itemListElement = crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: site + c.path }));
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement }).replace(/</g, '\\u003c');
}

/** A page's whole document; `path` is its directory under the site ("route/45c/"), and every link in `body` is relative to it. */
export function layout({ path, title, description, crumbs, body }: Page, site: string): string {
  const depth = path.split('/').length - 1;
  const url = site + path;
  const meta = (attr: string, name: string, content: string) => `<meta ${attr}="${name}" content="${esc(content)}">`;
  const nav = crumbs
    .map((c) => (c.path === path ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${link(c.path, depth)}">${esc(c.name)}</a></li>`))
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${meta('name', 'description', description)}
<link rel="canonical" href="${url}">
<link rel="icon" href="${link('favicon.svg', depth)}" type="image/svg+xml">
<meta name="theme-color" content="#ffc928">
${meta('property', 'og:type', 'website')}
${meta('property', 'og:site_name', BRAND)}
${meta('property', 'og:title', title)}
${meta('property', 'og:description', description)}
${meta('property', 'og:url', url)}
${meta('property', 'og:image', `${site}og.png`)}
${meta('name', 'twitter:card', 'summary_large_image')}
<script type="application/ld+json">${breadcrumbs(crumbs, site)}</script>
<style>${CSS}</style>
</head>
<body>
<header><nav aria-label="Breadcrumb"><ol>${nav}</ol></nav></header>
<main>
${body}
</main>
<footer>
<p>Data may be wrong: check the board on the bus.</p>
<p>${esc(fill('attr.routes'))}. ${esc(fill('attr.ksrtcTimings'))}. ${esc(fill('attr.osm'))}.</p>
<p><a href="${link('', depth)}">${BRAND}</a> · <a href="${link('#/privacy', depth)}">Privacy</a> · <a href="${link('#/privacy', depth)}">Terms</a></p>
</footer>
</body>
</html>
`;
}
