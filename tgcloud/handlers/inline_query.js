/**
 * Runs while somebody types behind the bot's name, for example "@the_bot 33.50 Pizza". Telegram calls this "inline mode".
 *
 * The bot suggests the finished line above the text field, and one tap posts it. Nothing is counted here: that happens when the line arrives in
 * the group, see handlers/message.js. Telegram doesn't say in which group somebody types, so the open menu tells us.
 */

import { api } from 'sdk';
import { namesOf } from '../lib/menu.js';
import { readExpense } from '../lib/money.js';
import { button } from '../lib/start.js';
import { present, readDraft, readPeople, saveLine } from '../lib/store.js';
import { BUTTONS, line, openMenuFirst, suggestion } from '../lib/texts.js';

/** A suggestion in the form that Telegram wants: https://core.telegram.org/bots/api#inlinequeryresultarticle */
const article = (id, words, text, more = {}) => ({
  type: 'article', id, ...words, input_message_content: { message_text: text, link_preview_options: { is_disabled: true } }, ...more,
});

/** The finished line, or nothing as long as there is no amount. */
async function suggest(draft, from, text) {
  const expense = readExpense(text, draft.currency);
  if (!expense) return [];
  const people = await readPeople(draft.group);
  // Somebody may have left the list since the menu was opened.
  const isPresent = (id) => present(people).some((one) => one.id === id);
  const weights = draft.weights.filter(([id, weight]) => weight > 0 && isPresent(id));
  if (!weights.length || !isPresent(from.id)) return [];
  const whole = { ...expense, payer: isPresent(draft.payer) ? draft.payer : from.id, weights };
  const names = people.filter(({ id }) => id === whole.payer || weights.some(([one]) => one === id)).map(({ id, name }) => [id, name]);
  const mark = await saveLine({ ...whole, names, group: draft.group, menu: draft.menu, by: from.id });
  const nameOf = namesOf(people);
  return [article('expense', suggestion(whole, draft.currency, nameOf), line(whole, draft.currency, nameOf), {
    reply_markup: { inline_keyboard: [[button(BUTTONS.change, `change:${mark}`)]] },
  })];
}

/**
 * @param {object} typing what Telegram sent: https://core.telegram.org/bots/api#inlinequery
 */
export default async function (typing) {
  const { id, from, query, chat_type: place } = typing;
  // In a private chat or a channel there is nobody to split with. Telegram may leave the place out, and then we go on.
  const isGroup = place === undefined || ['group', 'supergroup'].includes(place);
  const draft = isGroup ? await readDraft(from.id) : null;
  let results = [];
  if (draft) results = await suggest(draft, from, query);
  // Without an open menu, a tap posts the command. The bot answers it with a button that opens the menu.
  else if (isGroup && query.trim()) results = [article('menu', openMenuFirst, '/split')];
  // The answer is only for this person and this moment, so Telegram must not keep it for later.
  await api.answerInlineQuery({ inline_query_id: id, results, is_personal: true, cache_time: 0 });
}
