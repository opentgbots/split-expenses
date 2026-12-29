/**
 * Who owes whom: adds up all expenses, and finds few payments that settle everything.
 *
 * A recorded payment has the same form as an expense: if Ben pays Ann 5.00, that is the same as Ben paying 5.00 for something that only Ann
 * got. So everything can be added up in one way.
 */

/**
 * What everybody is owed. Whoever paid more than their share has a positive number, whoever paid less a negative one. All numbers
 * together are always zero.
 *
 * @param {{ amount: number, payer: number, shares: [number, number][] }[]} entries
 * @returns {Map<number, number>} the person's number -> cents
 */
export function balances(entries) {
  const sums = new Map();
  const add = (id, cents) => sums.set(id, (sums.get(id) ?? 0) + cents);
  for (const { amount, payer, shares } of entries) {
    add(payer, amount);
    for (const [id, share] of shares) add(id, -share);
  }
  return sums;
}

/** Up to so many people with open amounts, we try all combinations. The work doubles with every further person. */
export const MOST_EXACT = 12;

/**
 * Settle a set of people whose amounts are zero together: whoever owes the most pays whoever is owed the most, again and again. Every
 * payment makes at least one person even, and the last one makes two. So it needs at most one payment less than there are people.
 */
function settle(people) {
  const open = people.map(([id, cents]) => ({ id, cents }));
  const payments = [];
  for (;;) {
    // If two people are equal, the smaller Telegram number decides. So the same debts always give the same payments.
    open.sort((a, b) => b.cents - a.cents || a.id - b.id);
    const [to, from] = [open[0], open.at(-1)];
    if (!to?.cents) return payments; // everybody is even
    const amount = Math.min(to.cents, -from.cents);
    payments.push({ from: from.id, to: to.id, amount });
    to.cents -= amount;
    from.cents += amount;
  }
}

/**
 * Divide the people into as many sets as possible that can settle among themselves. Every such set saves one payment.
 *
 * A set of people is written as a number whose binary digits say who is in it: with four people, 5 is 0101, the first and the third. For
 * every possible set, in the order of these numbers, we note how many groups that are even among themselves fit into it one after the
 * other. That builds on the smaller sets, which are finished by then.
 */
function evenGroups(people) {
  const all = (1 << people.length) - 1; // the set with everybody. "1 << n" is 2 multiplied n times
  const sums = new Float64Array(all + 1); // what each set is owed together
  const most = new Uint8Array(all + 1); // how many groups fit into it
  for (let set = 1; set <= all; set += 1) {
    const lowest = set & -set; // the first person in the set, as a set of one
    sums[set] = sums[set ^ lowest] + people[31 - Math.clz32(lowest)][1]; // clz32 finds the position of the digit
    let best = 0;
    for (let i = 0; i < people.length; i += 1) if (set & (1 << i)) best = Math.max(best, most[set ^ (1 << i)]);
    most[set] = best + (sums[set] === 0 ? 1 : 0);
  }
  // Now go back from the set with everybody and take one person out at a time, always on a way that loses nothing. Whenever the rest is
  // even among itself, a new group begins.
  const groups = [];
  for (let set = all; set !== 0;) {
    if (sums[set] === 0) groups.push([]);
    const wanted = most[set] - (sums[set] === 0 ? 1 : 0);
    let i = 0;
    while (!(set & (1 << i)) || most[set ^ (1 << i)] !== wanted) i += 1;
    groups.at(-1).push(people[i]);
    set ^= 1 << i;
  }
  return groups;
}

/**
 * Few payments that settle everything. For up to twelve people with open amounts, it is the smallest possible number. For more, it is at
 * most one payment less than there are people.
 *
 * @param {Map<number, number>} sums what `balances` returns
 * @returns {{ from: number, to: number, amount: number }[]} the largest payment first
 */
export function payments(sums) {
  const open = [...sums].filter(([, cents]) => cents !== 0).sort(([a], [b]) => a - b);
  const groups = open.length <= MOST_EXACT ? evenGroups(open) : [open];
  return groups.flatMap(settle).sort((a, b) => b.amount - a.amount || a.from - b.from || a.to - b.to);
}
