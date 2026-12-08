/**
 * MapLibre 6 calls Object.hasOwn, Array#at and String#replaceAll without fallbacks and draws only
 * with WebGL2 (owner decision on #27). Phones without them keep the lists and never load the map chunk.
 */
let supported: boolean | undefined;

export const mapSupported = (): boolean =>
  (supported ??=
    'hasOwn' in Object &&
    'at' in Array.prototype &&
    'replaceAll' in String.prototype &&
    !!document.createElement('canvas').getContext('webgl2'));
