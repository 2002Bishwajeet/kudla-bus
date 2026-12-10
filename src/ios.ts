/** iPhone, iPod or iPad; iPadOS reports a Mac, so a Mac with a touch screen counts too. */
export const isIos = (ua: string, touchPoints: number): boolean =>
  /iP(hone|od|ad)/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
