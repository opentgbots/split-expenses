/**
 * Everything the bot remembers. No other file touches the storage.
 *
 * `kv` keeps values under names. Telegram may deliver several messages at the same moment, so nothing here first reads a value and then
 * writes it back unprotected: two people pressing at once would undo each other's work. So every person and every expense has an entry of
 * its own, and where one value has to change, `change` below makes sure that nobody came in between.
 *
 * The names, where G is the shared code's number for the group, which never changes:
 *
 *   g/G/info         { currency, owner: { id, name }, start, chat_id }   `start` is the number of the message with the buttons
 *   g/G/people/ID    { name, since, left }                               somebody who pressed "I'm in"
 *   g/G/entries/KEY  { amount, reason, payer, shares, by, at }           an expense. A recorded payment also has `paid: true`
 *   g/G/tally        who has carried how many extra cents, see shares.js
 *   g/G/paying       exists while somebody's payment is being recorded
 *   draft/ID         the menu that this person has open, see menu.js
 *   line/MARK        what belongs to the button below a line in the chat, see `readLine`
 */

// `sdk` is provided by the place where the bot runs. `kv` is its storage.
import { kv } from 'sdk';

const MINUTE = 60; // in seconds
const DAY = 24 * 60 * MINUTE;

/** Telegram allows about 100 buttons below a message, and names must fit into it together with other things. */
export const MOST_PEOPLE = 50;

/** The time in seconds, as Telegram counts it. */
const now = () => Math.floor(Date.now() / 1000);

/**
 * A random text that no other line has. It doesn't have to be secret: whoever presses a button must be on the group's list anyway.
 * toString(36) writes a number with digits and letters, and `slice` cuts off the "0." in front.
 */
const newMark = () => Array.from({ length: 2 }, () => Math.random().toString(36).slice(2, 10)).join('');

/** Read all entries whose names begin with `prefix`, in alphabetical order. The storage gives at most 100 at a time. */
async function readAll(prefix) {
  const all = [];
  let cursor = null;
  do {
    const page = await kv.entries({ prefix, limit: 100, cursor });
    all.push(...page.entries);
    cursor = page.cursor; // null after the last page
  } while (cursor !== null);
  return all;
}

/**
 * Change one value safely. "Compare and swap" writes only if the value is still the one that we have read. If somebody was faster, we
 * begin again with their value.
 *
 * @param {string} key
 * @param {(value: any) => any} work gets the present value, or null, and returns the new one, or null to leave everything as it is
 * @param {object} [options] for `kv`, for example a lifetime
 * @returns {Promise<any>} the new value, or null if nothing was changed
 */
async function change(key, work, options) {
  let value = await kv.get(key);
  for (let i = 0; i < 20; i += 1) {
    const next = work(value);
    if (next === null) return null;
    const result = await kv.compareAndSwap(key, value, next, options);
    if (result.ok) return next;
    value = result.value;
  }
  throw new Error('This value is being changed all the time');
}

// --- The group ------------------------------------------------------------------------------------------------------------------

/** What we know about the group, or null if the bot has never said hello there. */
export const readInfo = (group) => kv.get(`g/${group}/info`);

/** Change something about the group. `facts` replaces only the fields that it names. */
export const saveInfo = (group, facts) => change(`g/${group}/info`, (info) => ({ ...info, ...facts }));

// --- The list of people -----------------------------------------------------------------------------------------------------------

/**
 * Everybody who has ever pressed "I'm in", in that order. Those who have left the list have `left: true`. They stay here, because older
 * expenses still need their names.
 */
export async function readPeople(group) {
  const prefix = `g/${group}/people/`;
  return (await readAll(prefix))
    .map(([key, person]) => ({ id: Number(key.slice(prefix.length)), ...person }))
    .sort((a, b) => a.since - b.since || a.id - b.id);
}

/** Only those who are on the list now. */
export const present = (people) => people.filter(({ left }) => !left);

/**
 * The name under which a person appears. Two people called Ann become "Ann" and "Ann B.", or "Ann 2" if that doesn't help.
 */
function nameFor({ first_name: first, last_name: last }, taken) {
  const short = [...first].slice(0, 25).join(''); // [...text] takes whole signs apart, so no emoji is cut in half
  const choices = [short, ...(last ? [`${short} ${[...last][0]}.`] : []), ...Array.from({ length: MOST_PEOPLE + 1 }, (_, i) => `${short} ${i + 2}`)];
  return choices.find((name) => !taken.includes(name)) ?? short;
}

/**
 * Put somebody on the list.
 * @param {number} group
 * @param {object} user as Telegram describes them: https://core.telegram.org/bots/api#user
 * @returns {Promise<'joined' | 'already' | 'full'>}
 */
export async function join(group, user) {
  const people = await readPeople(group);
  const known = people.find(({ id }) => id === user.id);
  if (known && !known.left) return 'already';
  if (present(people).length >= MOST_PEOPLE) return 'full';
  // Somebody who comes back keeps their name, because it stands in older lines.
  const name = known?.name ?? nameFor(user, people.map((person) => person.name));
  await kv.set(`g/${group}/people/${user.id}`, { name, since: now(), left: false });
  return 'joined';
}

/** Take somebody off the list. If no expense ever needed their name, nothing of them stays. */
export async function leave(group, id, isNeeded) {
  const key = `g/${group}/people/${id}`;
  if (isNeeded) await change(key, (person) => person && { ...person, left: true });
  else await kv.delete(key);
}

// --- Expenses and payments ---------------------------------------------------------------------------------------------------------

/** All expenses and recorded payments of the group, the oldest first. */
export const readEntries = async (group) => (await readAll(`g/${group}/entries/`)).map(([, entry]) => entry);

/** One expense or payment, or null. */
export const readEntry = (group, key) => kv.get(`g/${group}/entries/${key}`);

/** The name of an entry begins with its time, so that the alphabetical order is also the order in time. */
const entryKey = (at, mark) => `${String(at).padStart(10, '0')}-${mark}`;

/**
 * Save an expense or a payment, once and for all. `kv.add` refuses if there is one with this mark already, so nothing can be counted twice.
 * @returns {Promise<boolean>} true if it is new
 */
async function saveEntry(group, mark, entry) {
  const key = entryKey(entry.at, mark);
  if (!(await kv.add(`g/${group}/entries/${key}`, entry))) return false;
  // From now on, the button below the line leads to the entry. This has no lifetime, because the line stays in the chat.
  await kv.set(`line/${mark}`, { group, entry: key });
  return true;
}

/** Record that somebody has paid somebody. Returns the mark for the button below the line. */
export async function savePayment(group, { from, to, amount, by }) {
  const mark = newMark();
  await saveEntry(group, mark, { paid: true, amount, reason: '', payer: from, shares: [[to, amount]], by, at: now() });
  return mark;
}

/**
 * Remember an expense that the bot has only suggested. It counts nothing yet: that happens when the line arrives in the group. Suggestions
 * that nobody taps disappear after two days.
 *
 * @param {{ group: number, menu: number, amount: number, reason: string, payer: number, weights: [number, number][], by: number,
 *   names: [number, string][] }} line `names` holds the names of everybody in it
 * @returns {Promise<string>} its mark, which goes into the button below the line
 */
export async function saveLine(line) {
  const mark = newMark();
  await kv.set(`line/${mark}`, { ...line, at: now() }, { ttl: 2 * DAY });
  return mark;
}

/**
 * What belongs to a mark:
 *   a suggestion as above           nobody has posted it yet
 *   { group, entry, place }         it counts. `entry` leads to the expense or payment, and `place` to the line in the chat, see `keepPlace`
 *   { group, deleted: true }        it was deleted. Nothing of its content is left
 *   null                            we don't know it
 */
export const readLine = (mark) => kv.get(`line/${mark}`);

/**
 * Remember where in the chat a line is, so that it can be changed when its expense is deleted.
 * @param {string} mark
 * @param {{ inline_message_id: string } | { chat_id: number, message_id: number }} place as Telegram's editMessageText wants it
 */
export const keepPlace = (mark, place) => change(`line/${mark}`, (line) => (
  // Somebody else may have deleted the expense in the meantime. That must stay so.
  !line?.entry || JSON.stringify(line.place) === JSON.stringify(place) ? null : { ...line, place }));

/**
 * Delete an expense or a payment for good. What everybody owes is always added up from the entries that are there, so nothing else has to
 * change. Only the turns for the extra cents stay as they are, which harms nobody.
 * @returns {Promise<boolean>} false if somebody else was faster
 */
export async function deleteEntry(group, key, mark) {
  if (!(await kv.delete(`g/${group}/entries/${key}`))) return false;
  // The mark stays, without any content. Otherwise the line would count again if Telegram ever delivered it a second time.
  await kv.set(`line/${mark}`, { group, deleted: true });
  return true;
}

/**
 * Count a suggested expense.
 * @param {string} mark
 * @param {object} line from `readLine`
 * @param {typeof import('./shares.js').split} split
 * @returns {Promise<boolean>} true if it is new
 */
export async function countLine(mark, { group, amount, reason, payer, weights, by, at, names }, split) {
  // Somebody without any expense may have left the list while the line was being written, and then `leave` has deleted their name. The line
  // needs it again. For everybody else, `add` changes nothing.
  await Promise.all(names.map(([id, name]) => kv.add(`g/${group}/people/${id}`, { name, since: at, left: true })));
  let shares;
  // The tally changes first. If the bot were stopped right after it, somebody would miss a turn with an extra cent, which harms nobody.
  await change(`g/${group}/tally`, (tally) => {
    const result = split(amount, weights, tally ?? []);
    shares = result.shares;
    return result.tally;
  });
  return saveEntry(group, mark, { amount, reason, payer, shares, by, at });
}

/**
 * Let only one payment at a time be recorded in a group. Otherwise, if Ben presses "I paid Ann" and Ann "Ben paid me" at the same
 * moment, it would count twice.
 *
 * `add` succeeds only for the first. If the bot were stopped halfway, the mark would disappear by itself after a minute.
 * @returns {Promise<boolean>} false if somebody else is just doing that
 */
export async function onePaymentAtATime(group, work) {
  const key = `g/${group}/paying`;
  if (!(await kv.add(key, 1, { ttl: MINUTE }))) return false;
  try {
    await work();
  } finally {
    await kv.delete(key);
  }
  return true;
}

// --- The open menu of a person ------------------------------------------------------------------------------------------------------

/**
 * The menu that a person has open: { group, chat_id, menu, currency, payer, weights }. `menu` is Telegram's number for the unseen
 * message. Everybody has at most one, because what somebody types behind the bot's name comes without the group.
 */
export const readDraft = (person) => kv.get(`draft/${person}`);
export const saveDraft = (person, draft) => kv.set(`draft/${person}`, draft, { ttl: DAY });
export const changeDraft = (person, work) => change(`draft/${person}`, work, { ttl: DAY });
export const forgetDraft = (person) => kv.delete(`draft/${person}`);
