/**
 * Amounts of money: how they are read from what a person writes, and how they are shown.
 *
 * The bot counts in cents, always in whole numbers. Computers can't hold most decimal fractions exactly: for them, 0.1 + 0.2 is not quite
 * 0.3. With whole cents, nothing can get lost.
 */

/**
 * The currencies to choose from, and how many digits each has after the point. Japan has no smaller coin than one yen, so there a "cent"
 * in this code is a whole yen. "other" is for every other currency: its amounts are shown without a name.
 */
export const CURRENCIES = {
  EUR: 2, USD: 2, GBP: 2, CHF: 2, SEK: 2, NOK: 2, DKK: 2, PLN: 2, CZK: 2, CAD: 2, AUD: 2, INR: 2, BRL: 2, TRY: 2, JPY: 0, other: 2,
};

/** Write an amount for people, without the currency: 3350 becomes "33.50". */
export function plain(cents, currency) {
  if (CURRENCIES[currency] === 0) return String(cents);
  // padStart fills up with zeros, so that 5 cents become "05".
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Write an amount with its currency, for example "33.50 EUR". */
export const money = (cents, currency) => plain(cents, currency) + (currency === 'other' ? '' : ` ${currency}`);

/**
 * Turn one word into cents: "33.50", "33,5", "24", "1.234,50" or "1,200". Returns null if it is no amount.
 *
 * The pattern has two parts. The first is the whole amount: either groups of three digits with the same sign between them, or up to eight
 * digits. The second is one or two digits after a point or a comma. So three digits after a sign always mean thousands.
 */
function toCents(word, currency) {
  const [, whole, separator, , point, digits = ''] = word.match(/^(\d{1,3}(?:([.,'’])\d{3})(\2\d{3})*|\d{1,8})(?:([.,])(\d{1,2}))?$/) ?? [];
  if (!whole || (separator && separator === point)) return null; // "1.234.50" makes no sense
  const decimals = CURRENCIES[currency];
  if (digits.length > decimals) return null; // half a yen doesn't exist
  const cents = Number(whole.replace(/\D/g, '') + digits.padEnd(decimals, '0'));
  return cents > 0 && cents < 1e10 ? cents : null;
}

/**
 * Read what a person wrote: "33.50 Pizza at La bella Italia", "Pizza 24", "24,50 € Pizza" or only "24".
 *
 * The amount is the word at the beginning, or else the one at the end. So other numbers may stand in the reason: "12 Route 66".
 *
 * @param {string} text
 * @param {string} currency the currency of the group. Its name may stand beside the amount
 * @returns {{ amount: number, reason: string } | null} the amount in cents, or null if there is none
 */
export function readExpense(text, currency) {
  let clean = text.replace(/[€$£¥₹]/g, ' ');
  if (currency !== 'other') {
    // "EUR 24" and "24 EUR" lose the name of the currency. "i" means that capital letters don't matter.
    clean = clean.replace(new RegExp(`(^|\\s)${currency}\\s*(?=\\d)`, 'i'), '$1').replace(new RegExp(`(\\d)\\s*${currency}(?=\\s|$)`, 'i'), '$1');
  }
  const words = clean.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const first = toCents(words[0], currency);
  if (first !== null) return { amount: first, reason: words.slice(1).join(' ') };
  const last = toCents(words.at(-1), currency);
  return last === null ? null : { amount: last, reason: words.slice(0, -1).join(' ') };
}
