// Fakes copy the start and end of a real address, the parts wallets show.
// Strong: same first 4 and last 4 hex characters (chance by luck about 1 in 4 billion).
// Likely: at least 3 at each end (about 1 in 16.7 million). Our own count found
// about 4 in 10 near-fakes in real BNB histories matched only 3 at one end.
export function sharedEnds(a, b) {
  let p = 0, q = 0;
  while (p < 40 && a[2 + p] === b[2 + p]) p++;
  while (q < 40 && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  return [p, q];
}
export const lookalike = (a, b) => a !== b && a.slice(2, 6) === b.slice(2, 6) && a.slice(-4) === b.slice(-4);
export function nearFake(a, b) {
  if (a === b) return null;
  const [p, q] = sharedEnds(a, b);
  if (p >= 4 && q >= 4) return 'strong';
  if (p >= 3 && q >= 3) return 'likely';
  return null;
}
