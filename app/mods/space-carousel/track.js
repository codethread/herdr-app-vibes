export const wrap = (i, n) => (i % n + n) % n;

// Direct selections take the shorter route. With two spaces either key
// selects the same neighbour, so keep the direction of the actual command.
export function distance(from, to, count, intent) {
  const forward = wrap(to - from, count);
  if (forward * 2 === count) return (intent || Math.sign(to - from)) * forward;
  return forward * 2 < count ? forward : forward - count;
}

// Keep a card just beyond each edge, ready to enter from either direction.
// With only two spaces, centre the pair instead of repeating the neighbour.
export function track(width, count) {
  const pair = count === 2;
  const gap = Math.min(14, Math.round(width / 32));
  const available = width - (pair ? 3 : 4) * gap;
  const side = Math.round(available * (pair ? 0.40 : 0.30));
  const main = available - side * (pair ? 1 : 2);
  const origin = pair ? gap : side + 2 * gap;
  const cards = [];
  for (let pos = pair ? -1 : -2; pos <= 2; pos++) {
    const left = origin + pos * (side + gap) + (pos > 0 ? main - side : 0);
    cards.push({ pos, left, width: pos === 0 ? main : side });
  }
  return cards;
}
