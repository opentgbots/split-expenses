/**
 * Plays people in a group who use the bot. Each function does what Telegram does when somebody presses or types: it calls the matching
 * handler of the bot with what Telegram would send.
 */

import { registerHooks } from 'node:module';
import { BOT, allowed, calls, chat, inlineNumber, unseen } from './fake-sdk.mjs';

// The bot imports 'sdk', which doesn't exist on this computer. This tells Node to use our stand-in instead.
registerHooks({
  resolve: (name, context, next) => next(name === 'sdk' ? new URL('./fake-sdk.mjs', import.meta.url).href : name, context),
});
// These have to be loaded after that, so they can't be normal import lines at the top.
const [message, press, typing] = (await Promise.all(['message', 'callback_query', 'inline_query']
  .map((name) => import(`../tgcloud/handlers/${name}.js`)))).map((module) => module.default);

export const GROUP = { id: -100, chat_id: -100 };
export const [ANN, BEN, CARLA, DAN] = ['Ann', 'Ben', 'Carla', 'Dan'].map((name, i) => ({ id: i + 1, is_bot: false, first_name: name }));

let numbers = 100; // of messages and presses
const next = () => { numbers += 1; return numbers; };
const base = (from, group) => ({ message_id: next(), date: Math.floor(Date.now() / 1000), from, chat: { id: group.chat_id, type: 'supergroup' } });

/** Deliver any message. */
export const write = (from, content, group = GROUP) => message({ ...base(from, group), ...content }, { group });
/** The owner adds the bot. */
export const addBot = (from = ANN, group = GROUP) => write(from, { new_chat_members: [BOT] }, group);

/** All messages that this person sees at the moment, the newest last: [number, content, isUnseen]. */
const screen = (person) => [
  ...[...chat].map(([number, content]) => [number, content, false]),
  ...[...unseen].filter(([, one]) => one.person === person.id).map(([number, content]) => [number, content, true]),
].sort(([a], [b]) => a - b);
const buttonsOf = (content) => (content.reply_markup?.inline_keyboard ?? []).flat();

/** The newest message that only this person sees, or undefined. */
export const menuOf = (person) => screen(person).filter(([, , isUnseen]) => isUnseen).at(-1)?.[1];
/** The words on the buttons of a message. */
export const words = (content) => buttonsOf(content).map(({ text }) => text);
/** The newest text that everybody sees. */
export const newest = () => [...chat.values()].at(-1).text;
/** The message with the list. */
export const startMessage = () => [...chat.values()].filter((content) => words(content).includes('I\'m in')).at(-1);

/** Press a button by its number and data. Returns the note that appears for the person. */
export async function pressData(person, number, isUnseen, data, group = GROUP) {
  const id = `press${next()}`;
  allowed.set(id, person.id);
  const from = calls.length;
  const content = isUnseen ? unseen.get(number) : chat.get(number);
  // Below a line from behind the bot's name, Telegram sends no message, but a number with which the line can be changed.
  const which = content?.isInline ? { inline_message_id: inlineNumber(number) } : { message: {
    ...(isUnseen ? { ephemeral_message_id: number } : { message_id: number }), chat: { id: content?.place ?? GROUP.chat_id, type: 'supergroup' },
  } };
  await press({ id, from: person, data, chat_instance: 'x', ...which }, { group });
  const notes = calls.slice(from).filter(({ method, parameters }) => method === 'answerCallbackQuery' && parameters.callback_query_id === id);
  if (notes.length !== 1) throw new Error(`the press was answered ${notes.length} times`);
  return notes[0].parameters.text;
}

/** Press the newest button with this text that the person sees. A RegExp works too. */
export function tap(person, text, group = GROUP) {
  const fits = (one) => (text instanceof RegExp ? text.test(one.text) : one.text === text);
  const [number, content, isUnseen] = screen(person).filter(([, one]) => buttonsOf(one).some(fits)).at(-1) ?? [];
  if (!content) throw new Error(`${person.first_name} sees no button "${text}", only: ${screen(person).flatMap(([, one]) => words(one)).join(', ')}`);
  return pressData(person, number, isUnseen, buttonsOf(content).find(fits).callback_data, group);
}

/** Choose "split" from the list of commands. */
export function command(person, group = GROUP) {
  const number = next();
  allowed.set(number, person.id);
  return write(person, { message_id: undefined, ephemeral_message_id: number, text: '/split' }, group);
}

/** Type behind the bot's name. Returns the suggestions. */
export async function type(person, query, place = 'supergroup') {
  const id = `typing${next()}`;
  await typing({ id, from: person, query, offset: '', chat_type: place }, { group: null });
  return calls.findLast(({ method, parameters }) => method === 'answerInlineQuery' && parameters.inline_query_id === id).parameters.results;
}

/** Tap a suggestion: its line appears in the group, and the bot hears of it. */
export async function post(person, suggestion, group = GROUP) {
  const { input_message_content: { message_text: text }, reply_markup } = suggestion;
  const number = next();
  chat.set(number, { text, reply_markup, isInline: true });
  await write(person, { message_id: number, via_bot: BOT, text, reply_markup }, group);
}

/** The whole way for an expense that everybody shares equally. */
export async function expense(person, text) {
  await command(person);
  const [suggestion] = await type(person, text);
  await post(person, suggestion);
}

/** The bot is in the group, the currency is chosen, and these people are on the list. */
export async function ready(people, currency = 'EUR') {
  await addBot();
  await tap(ANN, currency);
  for (const person of people) await tap(person, 'I\'m in');
}
