/** Runs when somebody presses one of the bot's buttons in a group. */

import { api } from 'sdk';
import { leaveList, recordPayment, showDebts } from '../lib/debts-view.js';
import { pressDelete, showEntry } from '../lib/entry-view.js';
import { closeMenu, openMenu, pressMenu } from '../lib/menu.js';
import { CURRENCIES } from '../lib/money.js';
import { readyGroup, showPrivacy, updateStart } from '../lib/start.js';
import { join, readInfo, saveInfo } from '../lib/store.js';
import { NOTES } from '../lib/texts.js';
import { show, takeAway } from '../lib/unseen.js';

/** The owner chooses the currency. It stays for good, because amounts that were already entered can't change it. */
async function chooseCurrency({ press, group, note }, code) {
  const info = await readInfo(group.id);
  if (press.from.id !== info?.owner.id) return note(NOTES.onlyOwner(info?.owner.name ?? '?'), true);
  if (!info.currency && Object.hasOwn(CURRENCIES, code)) await saveInfo(group.id, { currency: code });
  await note();
  return updateStart(group);
}

/** "I'm in". If it was pressed in the place where the menu should be, the menu opens right away. */
async function joinList({ press, group, note }, then) {
  const { problem } = await readyGroup(group);
  if (problem) return note(problem, true);
  const result = await join(group.id, press.from);
  await note(NOTES[result], result === 'full');
  if (result === 'joined') await updateStart(group);
  if (then === 'menu' && result !== 'full') await openMenu(group, press.from, (content) => show(press, group, content));
  return undefined;
}

/** What each button does. The word before the first ":" in its data names the function, and the other words follow as texts. */
const ACTIONS = {
  currency: chooseCurrency,
  in: joinList,
  out: leaveList,
  add: ({ press, group }) => openMenu(group, press.from, (content) => show(press, group, content)),
  owes: (tools) => showDebts(tools),
  menu: (tools) => pressMenu(tools, 'menu'),
  who: (tools, id) => pressMenu(tools, 'who', Number(id)),
  payer: (tools, id) => pressMenu(tools, 'payer', id && Number(id)),
  pay: (tools, from, to, amount) => recordPayment(tools, Number(from), Number(to), Number(amount)),
  close: ({ press, group }) => closeMenu(group, press.from.id, press.message?.ephemeral_message_id),
  privacy: showPrivacy,
  change: showEntry,
  delete: pressDelete,
  away: ({ press }) => takeAway(press), // closes what "Change" has opened
};

/** These can do without the group. Below a line that somebody posted from behind the bot's name, Telegram doesn't always tell us which it is. */
const WITHOUT_GROUP = ['change', 'delete', 'away'];

/**
 * @param {object} press what Telegram sent: https://core.telegram.org/bots/api#callbackquery
 * @param {{ group: { id: number, chat_id: number } | null }} ctx
 */
export default async function (press, { group }) {
  let isAnswered = false;
  /**
   * Answer the press itself. Until then, the button shows that it is waiting. A text appears for a moment, or in a window with "OK" if
   * `window` is true. Telegram refuses an answer that comes too late, which is no reason to give up the real work.
   */
  const note = async (text, window = false) => {
    if (isAnswered) return;
    isAnswered = true;
    await api.answerCallbackQuery({ callback_query_id: press.id, ...(text && { text, show_alert: window }) }).catch(() => {});
  };

  const [name, ...words] = (press.data ?? '').split(':');
  // Object.hasOwn, because a plain look-up would also find words such as "toString".
  if (!group && !WITHOUT_GROUP.includes(name)) await note(NOTES.noGroup, true);
  else if (Object.hasOwn(ACTIONS, name)) await ACTIONS[name]({ press, group, note }, ...words);
  await note();
}
