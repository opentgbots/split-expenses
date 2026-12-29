/**
 * Messages in a group that only one person sees. Telegram calls them "ephemeral".
 * https://core.telegram.org/bots/api#ephemeral-messages-and-commands
 *
 * A bot may send one only as an answer: to a button that this person has pressed, or to a command that only the bot has seen, and only within
 * 15 seconds. Changing and deleting it later is always possible. Telegram doesn't promise that such a message arrives.
 */

import { api, BotApiError } from 'sdk';

/** Telegram refuses to "change" a message into what it already is. That happens when somebody taps twice, and is no problem. */
export const unlessSame = (error) => {
  if (!(error instanceof BotApiError && /not modified/i.test(error.description))) throw error;
};

/**
 * Show something to the person who pressed a button. If the button was in a message that only they see, that message changes. Otherwise,
 * they get a new one.
 *
 * @param {object} press what Telegram sent: https://core.telegram.org/bots/api#callbackquery
 * @param {{ chat_id: number }} group
 * @param {{ text: string, reply_markup?: object }} content
 * @returns {Promise<number>} Telegram's number for the unseen message
 */
export async function show(press, { chat_id }, content) {
  const unseen = press.message?.ephemeral_message_id;
  if (unseen !== undefined) {
    await change({ chat_id, person: press.from.id, unseen }, content);
    return unseen;
  }
  const sent = await api.sendMessage({
    chat_id, ...content, ephemeral_message_parameters: { receiver_user_id: press.from.id, callback_query_id: press.id },
  });
  return sent.ephemeral_message_id;
}

/**
 * Show something new to the person who pressed a button, also if Telegram doesn't say in which group the button is. That is so below lines that
 * were posted from behind the bot's name. Without a chat and a person, Telegram finds both by itself.
 *
 * Telegram gives such a message a chat number that belongs to no real group. To change it or take it away, one needs exactly that number. It
 * comes back when somebody presses a button in it, see `takeAway`.
 */
export const reply = (press, content) => api.sendMessage({ ...content, ephemeral_message_parameters: { callback_query_id: press.id } });

/** Take away the unseen message in which somebody has just pressed a button. */
export const takeAway = ({ from, message }) => remove({ chat_id: message?.chat.id, person: from.id, unseen: message?.ephemeral_message_id });

/** Answer a command that only the bot has seen. Returns Telegram's number for the new unseen message. */
export async function answer(message, { chat_id }, content) {
  const sent = await api.sendMessage({
    chat_id, ...content, ephemeral_message_parameters: { receiver_user_id: message.from.id },
    reply_parameters: { ephemeral_message_id: message.ephemeral_message_id },
  });
  return sent.ephemeral_message_id;
}

/** Change an unseen message. Buttons that aren't named disappear. */
export const change = ({ chat_id, person, unseen }, { text, reply_markup = { inline_keyboard: [] } }) => api.editEphemeralMessageText({
  chat_id, receiver_user_id: person, ephemeral_message_id: unseen, text, reply_markup,
}).catch(unlessSame);

/** Take an unseen message away. If it is gone already, for example because the app was closed, that is just as good. */
export const remove = ({ chat_id, person, unseen }) => api.deleteEphemeralMessage({
  chat_id, receiver_user_id: person, ephemeral_message_id: unseen,
}).catch(() => {});
