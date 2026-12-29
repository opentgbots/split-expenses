/**
 * The menu for a new expense. Only the person who opened it sees it.
 *
 * It comes before the amount: first the names and who paid, then the button "Write the amount". That button puts the bot's name into the text
 * field, and the person writes the amount behind it, see handlers/inline_query.js. So the line that everybody sees is right from the start,
 * also if not everybody shares the expense.
 */

import { button, readyGroup, rows } from './start.js';
import { changeDraft, forgetDraft, present, readDraft, readPeople, saveDraft } from './store.js';
import { ANSWERS, BUTTONS, NOTES, TICKS, menu, whoPaid } from './texts.js';
import { change, remove } from './unseen.js';

/** Find names by number. Somebody whom we don't know can't appear, but if a name were ever missing, the rest must still work. */
export const namesOf = (people) => {
  const names = new Map(people.map(({ id, name, left }) => [id, left ? `${name} (has left)` : name]));
  return (id) => names.get(id) ?? '?';
};

/** What the menu looks like. */
function content(draft, people) {
  const nameOf = namesOf(people);
  if (draft.choosingPayer) {
    return {
      text: whoPaid,
      reply_markup: { inline_keyboard: [...rows(draft.weights.map(([id]) => button(nameOf(id), `payer:${id}`)), 2), [button(BUTTONS.back, 'menu')]] },
    };
  }
  return {
    text: menu,
    reply_markup: { inline_keyboard: [
      ...rows(draft.weights.map(([id, weight]) => button(`${TICKS[weight]} ${nameOf(id)}`, `who:${id}`)), 2),
      [button(BUTTONS.payer(nameOf(draft.payer)), 'payer')],
      // This button doesn't tell the bot anything. Telegram's app itself writes the bot's name into the text field of this chat.
      [{ text: BUTTONS.write, switch_inline_query_current_chat: '' }],
      [button(BUTTONS.owes, 'owes'), button(BUTTONS.close, 'close')],
    ] },
  };
}

/**
 * Open the menu for somebody.
 *
 * @param {{ id: number, chat_id: number }} group
 * @param {object} user
 * @param {(content: object) => Promise<number>} send shows it to this person and returns Telegram's number for the unseen message
 */
export async function openMenu(group, user, send) {
  const [{ info, problem }, people, before] = await Promise.all([readyGroup(group), readPeople(group.id), readDraft(user.id)]);
  const closing = [button(BUTTONS.close, 'close')];
  if (problem) return send({ text: problem, reply_markup: { inline_keyboard: [closing] } });
  const list = present(people);
  if (!list.some(({ id }) => id === user.id)) return send({ text: ANSWERS.joinFirst, reply_markup: { inline_keyboard: [[button(BUTTONS.join, 'in:menu')], closing] } });
  if (list.length === 1) return send({ text: ANSWERS.alone, reply_markup: { inline_keyboard: [closing] } });

  const draft = {
    group: group.id, chat_id: group.chat_id, currency: info.currency, payer: user.id, choosingPayer: false,
    weights: list.map(({ id }) => [id, 1]), // everybody has a normal share at first
  };
  const unseen = await send(content(draft, people));
  await saveDraft(user.id, { ...draft, menu: unseen });
  // An older menu of this person would no longer work, so it goes away.
  if (before && !(before.menu === unseen && before.group === group.id)) await remove({ chat_id: before.chat_id, person: user.id, unseen: before.menu });
  return unseen;
}

/** Is this the menu that the person has opened last? */
export const isCurrent = (draft, group, press) => draft?.group === group.id && draft.menu === press.message?.ephemeral_message_id;

/** What a tap changes. Each function gets the draft and the number of the person on the button, and returns the new draft. */
const STEPS = {
  /** Show the menu again, after "Who owes whom" or after choosing who paid. */
  menu: (draft) => ({ ...draft, choosingPayer: false }),
  /** One tap on a name: double share. Two taps: left out. Three taps: normal again. */
  who: (draft, id) => ({ ...draft, weights: draft.weights.map(([one, weight]) => [one, one === id ? { 1: 2, 2: 0, 0: 1 }[weight] : weight]) }),
  /** Without a person, the names appear to choose from. */
  payer: (draft, id) => (id === undefined ? { ...draft, choosingPayer: true }
    : { ...draft, choosingPayer: false, payer: draft.weights.some(([one]) => one === id) ? id : draft.payer }),
};

/**
 * A button of the menu was pressed.
 * @param {{ press: object, group: object, note: Function }} tools see handlers/callback_query.js
 * @param {'menu' | 'who' | 'payer'} step
 * @param {number} [id] the person on the button
 */
export async function pressMenu({ press, group, note }, step, id) {
  const person = press.from.id;
  let problem = null;
  let draft = await changeDraft(person, (now) => {
    problem = null; // this may run more than once, see `change` in store.js
    if (!isCurrent(now, group, press)) { problem = NOTES.oldMenu; return null; }
    const next = STEPS[step](now, id);
    if (next.weights.every(([, weight]) => weight === 0)) { problem = NOTES.oneMustStay; return null; }
    return next;
  });
  if (problem === NOTES.oldMenu) await remove({ chat_id: group.chat_id, person, unseen: press.message?.ephemeral_message_id });
  if (problem) return note(problem);

  // Two quick taps can overtake each other on the way. So we look again after showing the menu, until it shows what is stored.
  const people = await readPeople(group.id);
  for (let i = 0; i < 5; i += 1) {
    await change({ chat_id: group.chat_id, person, unseen: draft.menu }, content(draft, people));
    const latest = await readDraft(person);
    if (!isCurrent(latest, group, press) || JSON.stringify(latest) === JSON.stringify(draft)) break;
    draft = latest;
  }
  return undefined;
}

/** Take the menu away and forget it, after "Close" or when the line has arrived. */
export async function closeMenu(group, person, unseen) {
  const draft = await readDraft(person);
  if (draft?.group === group.id && draft.menu === unseen) await forgetDraft(person);
  await remove({ chat_id: group.chat_id, person, unseen });
}
