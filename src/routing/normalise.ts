// Name normalisation shared by live search and the data build (docs/SPEC.md → Data pipeline → Stop matching).
// Combining marks (\p{M}) are kept: Kannada and Devanagari need them.

const PUNCT = /[\p{P}\p{S}]+/gu;
const FILLER = /(^| )(bus stop|stand|circle|junction)(?= |$)/g;

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

export function normalise(name: string): string {
  const plain = squash(name.normalize('NFKC').toLowerCase().replace(PUNCT, ' '));
  // A name that is only a filler word ("Circle") keeps it rather than vanishing.
  return squash(plain.replace(FILLER, ' ')) || plain;
}
