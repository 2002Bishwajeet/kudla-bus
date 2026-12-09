function moved(href) {
  const url = new URL(href);
  url.pathname = url.pathname.replace(/^\/kudla-bus(?=\/|$)/, '/mangalore-bus');
  return url.href;
}
