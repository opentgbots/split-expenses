/**
 * Splits an amount among people, to the cent.
 *
 * 10.00 for three people can't be split evenly: somebody has to take 3.34. So that it isn't always the same person, the bot keeps a small
 * tally for each group. It says how much more or less than their exact share everybody has carried so far, in thousandths of a cent. The
 * extra cents go to those who have carried the least.
 */

/**
 * @param {number} amount in cents
 * @param {[number, number][]} weights who shares it: pairs of a person's number and 1 for a normal or 2 for a double share
 * @param {[number, number][]} tally the tally so far: pairs of a person's number and thousandths of a cent
 * @returns {{ shares: [number, number][], tally: [number, number][] }} who carries how many cents, always exactly the amount together,
 *   and the new tally
 */
export function split(amount, weights, tally) {
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  const carried = new Map(tally);
  const parts = weights.map(([id, weight]) => {
    const share = Math.floor((amount * weight) / total); // everybody first gets their share without the fraction of a cent
    const exact = Math.round((amount * weight * 1000) / total);
    return { id, share, over: (carried.get(id) ?? 0) + share * 1000 - exact };
  });
  // Because of the fractions, some cents are left, always fewer than there are people.
  const left = amount - parts.reduce((sum, { share }) => sum + share, 0);
  // `sort` keeps the order of those who are equal, so the first on the list begins.
  for (const part of [...parts].sort((a, b) => a.over - b.over).slice(0, left)) {
    part.share += 1;
    part.over += 1000;
  }
  for (const { id, over } of parts) carried.set(id, over);
  return { shares: parts.map(({ id, share }) => [id, share]), tally: [...carried] };
}
