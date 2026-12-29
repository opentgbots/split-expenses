/**
 * What opens when somebody presses "Change" below a line: one expense or payment with all its details, and the button that deletes it. Only
 * the person who pressed sees it. Everybody on the list may delete, and the whole group reads who did it.
 *
 * To correct something, people delete it and enter it again.
 *
 * Most lines were posted from behind the bot's name. Such a line belongs to the person who posted it, and Telegram doesn't always say in
 * which group it is. So nothing here relies on `group`: we wrote down the group of each line when it arrived.
 */

import { api, BotApiError } from 'sdk';
import { namesOf } from './menu.js';
import { button } from './start.js';
import { deleteEntry, keepPlace, present, readEntry, readInfo, readLine, readPeople } from './store.js';
import { BUTTONS, NOTES, deletedLine, deletion, details } from './texts.js';
import { reply, takeAway } from './unseen.js';

/**
 * Find what belongs to a mark, and check that this person may see and delete it.
 * @returns {Promise<{ problem?: string, line?: object, entry?: object, info?: object, nameOf?: Function }>} either `problem`, or all others
 */
async function find({ press, group }, mark) {
  const line = await readLine(mark);
  // A line that was copied into another group tells nothing there, not even that it was deleted.
  if (!line || (group && group.id !== line.group)) return { problem: NOTES.notCounted };
  const people = await readPeople(line.group);
  if (!present(people).some(({ id }) => id === press.from.id)) return { problem: NOTES.joinFirst };
  if (line.deleted) return { problem: NOTES.alreadyDeleted };
  const entry = line.entry ? await readEntry(line.group, line.entry) : null; // without `entry`, it is only a suggestion so far
  if (!entry) return { problem: NOTES.notCounted };
  return { line, entry, info: await readInfo(line.group), nameOf: namesOf(people) };
}

/** Somebody has pressed "Change" below a line. */
export async function showEntry(tools, mark) {
  const { press, note } = tools;
  const { problem, entry, info, nameOf } = await find(tools, mark);
  if (problem) return note(problem, true);
  // Telegram tells us only now how the line can be changed later. A line from behind the bot's name has an `inline_message_id`, and a message
  // of the bot itself has a number in its chat.
  const { inline_message_id: inline, message } = press;
  await keepPlace(mark, inline ? { inline_message_id: inline } : { chat_id: message.chat.id, message_id: message.message_id });
  await reply(press, {
    text: details(entry, info.currency, nameOf),
    reply_markup: { inline_keyboard: [
      [button(entry.paid ? BUTTONS.deletePayment : BUTTONS.deleteExpense, `delete:${mark}`)],
      [button(BUTTONS.close, 'away')],
    ] },
  });
  return undefined;
}

/**
 * Write something that everybody in the group sees. If the group has become a supergroup and nobody has used the bot since, we only know its old
 * number. Telegram then refuses, but says the new one: https://core.telegram.org/bots/api#responseparameters
 */
async function tellGroup(chat, text) {
  try {
    await api.sendMessage({ chat_id: chat, text });
  } catch (error) {
    const moved = error instanceof BotApiError && error.parameters?.migrate_to_chat_id;
    if (!moved) throw error;
    await api.sendMessage({ chat_id: moved, text });
  }
}

/** Somebody has pressed "Delete this expense" or "Delete this payment". */
export async function pressDelete(tools, mark) {
  const { press, group, note } = tools;
  const { problem, line, entry, info, nameOf } = await find(tools, mark);
  // If two people press at the same moment, only one of them deletes it, and the group reads only one line about it.
  const isMine = !problem && await deleteEntry(line.group, line.entry, mark);
  await note(isMine ? NOTES.deleted : problem ?? NOTES.alreadyDeleted, !isMine);
  await takeAway(press);
  if (!isMine) return;
  const by = nameOf(press.from.id);
  await Promise.all([
    tellGroup(group?.chat_id ?? info.chat_id, deletion(entry, by, info.currency, nameOf)),
    // The old line should no longer look as if it counted. That can fail, for example if somebody has deleted it in the chat, or if the group
    // has become a supergroup since. The new line above says everything, so then we go on.
    line.place && api.editMessageText({
      ...line.place, text: deletedLine(entry, by, info.currency, nameOf), reply_markup: { inline_keyboard: [] },
    }).catch(() => {}),
  ]);
}
