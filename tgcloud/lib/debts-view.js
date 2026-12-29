/** "Who owes whom", recording a payment, and leaving the list. Only the person who pressed sees the list of debts. */

import { api } from 'sdk';
import { balances, payments } from './debts.js';
import { isCurrent, namesOf } from './menu.js';
import { money } from './money.js';
import { button, readyGroup, updateStart } from './start.js';
import { leave, onePaymentAtATime, present, readDraft, readEntries, readPeople, savePayment } from './store.js';
import { BUTTONS, NOTES, debts, notEven, payment } from './texts.js';
import { show } from './unseen.js';

/** Everything that the functions below need to know about the group. */
async function readState(group) {
  const [people, entries] = await Promise.all([readPeople(group.id), readEntries(group.id)]);
  const list = payments(balances(entries));
  const isPresent = (id) => present(people).some((one) => one.id === id);
  return { people, entries, list, isPresent, nameOf: namesOf(people) };
}

/**
 * May this person record this payment? Those who paid or got the money may. If one of the two is no longer on the list, everybody else may
 * as well, because that person perhaps can't.
 */
const mayRecord = ({ from, to }, person, isPresent) => [from, to].includes(person) || ![from, to].every(isPresent);

/** The buttons for the payments that this person may record. The amount goes along, so that an old button can't record a new amount. */
function paymentButtons({ list, isPresent, nameOf }, person, currency) {
  const label = ({ from, to, amount }) => {
    const text = money(amount, currency);
    if (from === person) return BUTTONS.iPaid(nameOf(to), text);
    return to === person ? BUTTONS.paidMe(nameOf(from), text) : BUTTONS.paid(nameOf(from), nameOf(to), text);
  };
  return list.filter((one) => mayRecord(one, person, isPresent))
    .slice(0, 90) // Telegram allows about 100 buttons
    .map((one) => [button(label(one), `pay:${one.from}:${one.to}:${one.amount}`)]);
}

/** Show the list of debts to the person who pressed. `state` saves reading everything twice. */
export async function showDebts({ press, group, note }, state = undefined) {
  const { info, problem } = await readyGroup(group);
  if (problem) return note(problem, true);
  const { people, list, isPresent, nameOf, ...rest } = state ?? await readState(group);
  if (!isPresent(press.from.id)) return note(NOTES.joinFirst, true);
  // If this stands in the place of the menu for a new expense, there is a way back to it.
  const canGoBack = isCurrent(await readDraft(press.from.id), group, press);
  await show(press, group, {
    text: debts(list, info.currency, nameOf),
    reply_markup: { inline_keyboard: [
      ...paymentButtons({ people, list, isPresent, nameOf, ...rest }, press.from.id, info.currency),
      [...(canGoBack ? [button(BUTTONS.back, 'menu')] : []), button(BUTTONS.close, 'close')],
    ] },
  });
  return undefined;
}

/** Somebody presses "I paid Ann 12.50". */
export async function recordPayment(tools, from, to, amount) {
  const { press, group, note } = tools;
  const { info, problem } = await readyGroup(group);
  if (problem) return note(problem, true);
  const by = press.from.id;
  let answer = NOTES.changed;
  const wasFree = await onePaymentAtATime(group.id, async () => {
    const { list, isPresent, nameOf } = await readState(group);
    // Only what is still open can be paid. So pressing twice, or pressing an old button, records nothing.
    const open = list.find((one) => one.from === from && one.to === to && one.amount === amount);
    if (!open || !mayRecord(open, by, isPresent) || !(isPresent(by) || [from, to].includes(by))) return;
    const mark = await savePayment(group.id, { ...open, by });
    answer = NOTES.recorded;
    await api.sendMessage({
      chat_id: group.chat_id, text: payment({ ...open, by }, info.currency, nameOf),
      reply_markup: { inline_keyboard: [[button(BUTTONS.change, `change:${mark}`)]] },
    });
  });
  if (!wasFree) return note(NOTES.busy);
  await note(answer);
  return showDebts(tools);
}

/** "Leave the list" works only for people who are even. The others see alone what is still open. */
export async function leaveList({ press, group, note }) {
  const { info, problem } = await readyGroup(group);
  if (problem) return note(problem, true);
  const state = await readState(group);
  const person = press.from.id;
  if (!state.isPresent(person)) return note(NOTES.notOnList);
  const open = state.list.filter(({ from, to }) => [from, to].includes(person));
  if (open.length) {
    await show(press, group, {
      text: notEven(open, info.currency, state.nameOf),
      reply_markup: { inline_keyboard: [...paymentButtons({ ...state, list: open }, person, info.currency), [button(BUTTONS.close, 'close')]] },
    });
    return undefined;
  }
  const isNeeded = state.entries.some(({ payer, by, shares }) => payer === person || by === person || shares.some(([id]) => id === person));
  await leave(group.id, person, isNeeded);
  await note(NOTES.left);
  return updateStart(group);
}
