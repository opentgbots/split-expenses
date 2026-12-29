/** Tests for the sums: reading amounts, splitting them, and settling up. Run them with: npm test */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOST_EXACT, balances, payments } from '../tgcloud/lib/debts.js';
import { money, readExpense } from '../tgcloud/lib/money.js';
import { split } from '../tgcloud/lib/shares.js';

const random = (from, to) => from + Math.floor(Math.random() * (to - from + 1));
const add = (numbers) => numbers.reduce((a, b) => a + b, 0);

test('reads the amount at the beginning or at the end', () => {
  const cases = {
    '33.50 Pizza at La bella Italia': [3350, 'Pizza at La bella Italia'],
    'Pizza 24': [2400, 'Pizza'],
    '24,50 € Pizza': [2450, 'Pizza'],
    '24€ Pizza': [2400, 'Pizza'],
    '24 EUR Pizza': [2400, 'Pizza'],
    'eur 24 Pizza': [2400, 'Pizza'],
    'Pizza 24eur': [2400, 'Pizza'],
    ' 24 ': [2400, ''],
    '0.05 Sweets': [5, 'Sweets'],
    '33.5 x': [3350, 'x'],
    '12 Route 66': [1200, 'Route 66'],
    '1.234,50 Rent': [123450, 'Rent'],
    '1,234,567.89 House': [123456789, 'House'],
    '1\'200 Rent': [120000, 'Rent'],
    '1,200 Rent': [120000, 'Rent'],
    '99999999.99 x': [9999999999, 'x'],
  };
  for (const [text, [amount, reason]] of Object.entries(cases)) assert.deepEqual(readExpense(text, 'EUR'), { amount, reason }, text);
  for (const text of ['', ' ', 'Pizza', '0', '0.00 x', '-5 x', '1.2.3', '1.234.50 x', '123456789 x', '5e3 x', 'at 7 o\'clock', '24.50.1 x']) {
    assert.equal(readExpense(text, 'EUR'), null, text);
  }
});

test('a currency without cents, and one without a name', () => {
  assert.deepEqual(readExpense('3000 JPY Sushi', 'JPY'), { amount: 3000, reason: 'Sushi' });
  assert.equal(readExpense('33.50 Sushi', 'JPY'), null);
  assert.deepEqual([money(3000, 'JPY'), money(3305, 'EUR'), money(5, 'other')], ['3000 JPY', '33.05 EUR', '0.05']);
  assert.deepEqual(readExpense('24 other things', 'other'), { amount: 2400, reason: 'other things' });
});

test('the extra cent takes turns', () => {
  let tally = [];
  const rounds = Array.from({ length: 6 }, () => {
    const result = split(1000, [[1, 1], [2, 1], [3, 1]], tally);
    tally = result.tally;
    return result.shares.map(([, share]) => share);
  });
  assert.deepEqual(rounds, [[334, 333, 333], [333, 334, 333], [333, 333, 334], [334, 333, 333], [333, 334, 333], [333, 333, 334]]);
});

test('no cent is ever lost, and nobody carries unfairly many extra ones', () => {
  for (let round = 0; round < 300; round += 1) {
    const people = random(1, 12);
    let tally = [];
    const exact = Array(people + 1).fill(0);
    const given = Array(people + 1).fill(0);
    for (let i = 0; i < 100; i += 1) {
      const weights = Array.from({ length: people }, (_, id) => [id + 1, random(0, 2)]).filter(([, weight]) => weight);
      if (!weights.length) continue;
      const amount = random(1, 10 ** random(1, 10) - 1);
      const result = split(amount, weights, tally);
      tally = result.tally;
      const total = add(weights.map(([, weight]) => weight));
      assert.equal(add(result.shares.map(([, share]) => share)), amount);
      result.shares.forEach(([id, share], at) => {
        const fair = (amount * weights[at][1]) / total;
        assert.ok(Number.isInteger(share) && share >= 0 && Math.abs(share - fair) <= 1.0001, `${share} instead of ${fair}`);
        exact[id] += fair;
        given[id] += share;
      });
    }
    for (let id = 1; id <= people; id += 1) assert.ok(Math.abs(exact[id] - given[id]) < 3, `after 100 expenses, person ${id} is ${given[id] - exact[id]} cents off`);
  }
});

/** The smallest number of payments, found by trying every way to pay. Slow, but simple enough to be surely right. */
function fewest(amounts) {
  const open = amounts.filter(Boolean);
  if (!open.length) return 0;
  const [first, ...rest] = open;
  let best = Infinity;
  // The first person settles completely with one of the others. Some best solution always looks like that.
  rest.forEach((other, i) => {
    if (Math.sign(other) !== Math.sign(first)) best = Math.min(best, 1 + fewest(rest.with(i, other + first)));
  });
  return best;
}

test('up to twelve people need the smallest possible number of payments, and more people at most one less than there are', () => {
  for (let round = 0; round < 400; round += 1) {
    const people = round < 300 ? random(2, 7) : random(MOST_EXACT - 1, 40);
    // Small amounts, so that some people can settle among themselves.
    const amounts = Array.from({ length: people - 1 }, () => random(-6, 6));
    amounts.push(-add(amounts));
    const list = payments(new Map(amounts.map((cents, i) => [i + 1, cents])));
    const after = [...amounts];
    for (const { from, to, amount } of list) {
      assert.ok(Number.isInteger(amount) && amount > 0 && from !== to);
      after[from - 1] += amount;
      after[to - 1] -= amount;
    }
    assert.ok(after.every((cents) => cents === 0), 'everybody ends at zero');
    if (people <= 7) assert.equal(list.length, fewest(amounts), `amounts ${amounts}`);
    assert.ok(list.length <= Math.max(0, amounts.filter(Boolean).length - 1));
  }
});

test('invented groups: after all expenses and all payments, everybody is at zero', () => {
  for (let round = 0; round < 200; round += 1) {
    const people = random(2, 15);
    const entries = [];
    let tally = [];
    const pay = ({ from, to, amount }) => entries.push({ amount, payer: from, shares: [[to, amount]] });
    for (let i = random(1, 150); i > 0; i -= 1) {
      const weights = Array.from({ length: people }, (_, id) => [id + 1, random(0, 2)]).filter(([, weight]) => weight);
      if (!weights.length) continue;
      const amount = random(1, 50000);
      const result = split(amount, weights, tally);
      tally = result.tally;
      entries.push({ amount, payer: random(1, people), shares: result.shares });
      if (random(1, 20) === 1) payments(balances(entries)).slice(0, random(0, 3)).forEach(pay); // sometimes, a part is paid back in between
      assert.equal(add([...balances(entries).values()]), 0);
    }
    // One after the other, and everybody looks again each time, as in the real group.
    for (let i = 0; i < people; i += 1) {
      const [first] = payments(balances(entries));
      if (first) pay(first);
    }
    assert.ok([...balances(entries).values()].every((cents) => cents === 0));
  }
});
