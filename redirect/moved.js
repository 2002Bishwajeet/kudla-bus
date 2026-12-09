/** The same page, query and hash under /mangalore-bus/. Loaded by the pages and by sw.js (importScripts), so it is a classic script. */
function moved(href) {
  const url = new URL(href);
  url.pathname = url.pathname.replace(/^\/kudla-bus(?=\/|$)/, '/mangalore-bus');
  return url.href;
}
