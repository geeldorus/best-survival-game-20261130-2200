// A small seeded random number generator (mulberry32): the same seed gives the same
// world, the same weather and the same spawns, which is what makes screenshot scenes
// repeatable and replays exact.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A second stream, derived from the first, so two systems never share a sequence. */
export function forkRandom(random) {
  return createRandom(Math.floor(random() * 4294967296));
}
