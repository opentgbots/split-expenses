/** The first message in a group: whose account holds the data, the currency, and the buttons that everybody can use. */

import { api, BotApiError } from 'sdk';
import { CURRENCIES } from './money.js';
import { present, readInfo, readPeople, saveInfo } from './store.js';
import { ANSWERS, BUTTONS, COMMAND, PLACEHOLDER, askCurrency, privacy, start } from './texts.js';
import { show } from './unseen.js';

/** One button that reports `data` to the bot when it is pressed. */
export const button = (text, data) => ({ text, callback_data: data });

/** Put buttons into rows of `width`. */
export const rows = (buttons, width) => Array.from({ length: Math.ceil(buttons.length / width) }, (_, i) => buttons.slice(i * width, (i + 1) * width));

/** The message while nobody has chosen a currency yet. */
const withCurrencies = ({ owner }) => ({
  text: askCurrency(owner.name),
  reply_markup: { inline_keyboard: [
    ...rows(Object.keys(CURRENCIES).map((code) => button(code === 'other' ? BUTTONS.otherCurrency : code, `currency:${code}`)), 4),
    [button(BUTTONS.privacy, 'privacy')],
  ] },
});

/** The message afterwards, with the list. */
const withList = ({ owner, currency }, names) => ({
  text: start(owner.name, currency, names),
  reply_markup: { inline_keyboard: [
    [button(BUTTONS.join, 'in'), button(BUTTONS.leave, 'out')],
    [button(BUTTONS.add, 'add')],
    [button(BUTTONS.owes, 'owes')],
    [button(BUTTONS.privacy, 'privacy')],
  ] },
});

const contentFor = (info, people) => (info.currency ? withList(info, present(people).map(({ name }) => name)) : withCurrencies(info));

/** Send the message, and remember its number, so that the list in it can be kept up to date. */
async function sendStart(group, info) {
  const sent = await api.sendMessage({ chat_id: group.chat_id, ...contentFor(info, await readPeople(group.id)) });
  await saveInfo(group.id, { start: sent.message_id, chat_id: group.chat_id });
}

/**
 * The owner has added the bot to a group. If it was there before, it still has everything, and only shows its message again.
 * @param {{ id: number, chat_id: number }} group
 * @param {object} owner as Telegram describes them. Our shared code lets only the owner add the bot
 */
export async function enterGroup(group, owner) {
  // The command appears when somebody taps "/". `is_ephemeral` means that nobody else sees it when it is chosen there. Both of these are
  // comforts: if Telegram refuses one, the buttons still work, so the bot goes on.
  await Promise.all([
    api.setMyCommands({ commands: [{ command: 'split', description: COMMAND, is_ephemeral: true }], scope: { type: 'all_group_chats' } }),
    api.setMySettings({ inline_query_placeholder: PLACEHOLDER }),
  ].map((call) => call.catch(() => {})));
  await sendStart(group, await saveInfo(group.id, { owner: { id: owner.id, name: owner.first_name } }));
}

/**
 * Bring the list in the message up to date. If two people join at the same moment, the older list could arrive last. So we look again
 * after every change, until the message shows what is stored.
 */
export async function updateStart(group) {
  const info = await readInfo(group.id);
  let shown;
  for (let i = 0; i < 5; i += 1) {
    const content = contentFor(info, await readPeople(group.id));
    if (content.text === shown) return;
    try {
      await api.editMessageText({ chat_id: group.chat_id, message_id: info.start, ...content });
    } catch (error) {
      if (!(error instanceof BotApiError)) throw error;
      if (!/not modified/i.test(error.description)) return; // somebody has deleted the message. The command still works
    }
    shown = content.text;
  }
}

/**
 * Can people use the bot in this group already? If not, returns the text that says what is missing, and otherwise what we know about the
 * group.
 *
 * When a group becomes a "supergroup", for example because it gets a topic or an administrator, the buttons of older messages no longer
 * work. The group then has a new number at Telegram, so we notice it here and send the message with the buttons again.
 *
 * @returns {Promise<{ info?: object, problem?: string }>}
 */
export async function readyGroup(group) {
  const info = await readInfo(group.id);
  if (!info?.owner) return { problem: ANSWERS.addAgain };
  if (info.chat_id !== group.chat_id) await sendStart(group, info);
  return info.currency ? { info } : { problem: ANSWERS.chooseCurrency(info.owner.name) };
}

/** "What I store". Everybody in the group may read it, also without being on the list. Only the person who pressed sees it. */
export async function showPrivacy({ press, group, note }) {
  const info = await readInfo(group.id);
  if (!info?.owner) return note(ANSWERS.addAgain, true);
  await show(press, group, { text: privacy(info.owner.name), reply_markup: { inline_keyboard: [[button(BUTTONS.close, 'close')]] } });
  return undefined;
}
