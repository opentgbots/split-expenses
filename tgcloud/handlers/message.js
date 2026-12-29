/**
 * Runs for every message that the bot gets.
 *
 * The app has already checked who is writing: in a private chat only the owner, and otherwise only people in groups to which the owner has
 * added the bot. In a group, the bot doesn't get the normal conversation.
 */

import { api } from 'sdk';
import { openMenu, closeMenu } from '../lib/menu.js';
import { split } from '../lib/shares.js';
import { button, enterGroup } from '../lib/start.js';
import { countLine, readLine } from '../lib/store.js';
import { ANSWERS, BUTTONS, PROBLEMS, greeting } from '../lib/texts.js';
import { answer } from '../lib/unseen.js';

/** In a private chat, the owner learns how to begin. */
async function greetOwner(message) {
  const { username } = await api.getMe();
  await api.sendMessage({
    chat_id: message.chat.id, text: greeting(message.from.first_name),
    // This link opens Telegram's own list of groups: https://core.telegram.org/api/links#group-channel-bot-links
    // With a value behind "startgroup", Telegram would also post "/start" in the group in the person's name.
    reply_markup: { inline_keyboard: [[{ text: BUTTONS.addToGroup, url: `https://t.me/${username}?startgroup` }]] },
  });
}

/** Somebody has chosen "split" from the list of commands, or typed it. */
async function onCommand(message, group) {
  if (message.ephemeral_message_id !== undefined) {
    await openMenu(group, message.from, (content) => answer(message, group, content));
    return;
  }
  // Everybody saw the command, for example because Telegram's app doesn't know yet that it is unseen. Then Telegram allows no unseen
  // answer. But it allows one to a button, so the bot offers buttons.
  await api.sendMessage({
    chat_id: group.chat_id, text: ANSWERS.visible, disable_notification: true,
    reply_markup: { inline_keyboard: [[button(BUTTONS.add, 'add')], [button(BUTTONS.owes, 'owes')]] },
  });
}

/**
 * A line that somebody posted from behind the bot's name has arrived. Now the expense counts.
 *
 * Everybody can already read the line. So if something goes wrong, the bot must say so in the group. Otherwise everybody would believe that
 * the expense is counted.
 */
async function onLine(message, group, mark) {
  const complain = (text) => api.sendMessage({
    chat_id: group.chat_id, text, reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
  });
  let line;
  try {
    line = await readLine(mark);
    if (line?.entry || line?.deleted) return; // counted already, and perhaps deleted since
    if (!line || line.by !== message.from.id) {
      // Perhaps the line belongs to another bot. Normally Telegram doesn't show us those.
      if ((await api.getMe()).id === message.via_bot.id) await complain(PROBLEMS.unknown);
      return;
    }
    if (line.group !== group.id) {
      await complain(PROBLEMS.otherGroup);
      return;
    }
    await countLine(mark, line, split);
  } catch (error) {
    await complain(PROBLEMS.unknown);
    throw error; // the shared code writes it down for developers
  }
  await closeMenu(group, message.from.id, line.menu); // the menu has done its duty
}

/**
 * @param {object} message what Telegram sent: https://core.telegram.org/bots/api#message
 * @param {{ group: { id: number, chat_id: number } | null }} ctx `group` is null in a private chat
 */
export default async function (message, { group }) {
  if (!group) {
    await greetOwner(message);
    return;
  }
  // The message "somebody was added" can also be about other people. Only a bot can be us, so only then we ask who we are.
  if (message.group_chat_created || message.new_chat_members?.some(({ is_bot: isBot }) => isBot)) {
    const me = await api.getMe();
    if (message.group_chat_created || message.new_chat_members.some(({ id }) => id === me.id)) await enterGroup(group, message.from);
    return;
  }
  // Below each of our lines is the button "Change", and its data holds the mark of the line.
  const [, mark] = message.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data?.match(/^change:(\w+)$/) ?? [];
  if (message.via_bot && mark) {
    await onLine(message, group, mark);
    return;
  }
  // In a group, the app may write the bot's name behind the command: "/split@some_bot".
  if (/^\/split(@\w+)?$/.test(message.text ?? '')) await onCommand(message, group);
}
