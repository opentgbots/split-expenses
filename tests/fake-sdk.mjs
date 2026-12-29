/**
 * A stand-in for `sdk`, so that the bot can be tested on your computer without Telegram.
 *
 * `api` plays a group chat: it keeps the messages that everybody sees and the ones that only one person sees, and refuses what the real
 * Telegram would refuse. `kv` keeps its values in memory. Every answer comes after a short wait of random length. So when several people
 * press at the same time, they get in each other's way as they would in reality.
 */

/** Every call to Telegram, for example { method: 'sendMessage', parameters: { chat_id: 1, text: 'hi' } }. */
export const calls = [];
/** What everybody sees: number of the message -> its parameters. */
export const chat = new Map();
/** What only one person sees: number of the message -> its parameters, with `person`, and `place`, the number of the chat that Telegram gives it. */
export const unseen = new Map();
/** What the bot remembers: name -> { text, ttl }. The value is kept as JSON text, as in the real storage. */
export const stored = new Map();
/** Methods that shall fail: name -> error. */
export const failing = new Map();
/** The presses and commands that may be answered unseen: a press by its id, a command by its number -> who did it. The tests fill it. */
export const allowed = new Map();
/** Telegram's number for the chat of an unseen answer that named no chat. It belongs to no real group. */
export const NOWHERE = -777;

export const BOT = { id: 999, is_bot: true, first_name: 'Split Expenses', username: 'invented_bot' };

/** Set this to play a group that has become a supergroup: Telegram then refuses its old number `chat`, and names the new one, `to`. */
export const movedFrom = {};
/** Telegram's number for a line that was posted from behind the bot's name. */
export const inlineNumber = (number) => `inline${number}`;

/** Forget everything. Call this before each test. */
export function reset() {
  delete movedFrom.chat;
  calls.length = 0;
  for (const memory of [chat, unseen, stored, failing, allowed]) memory.clear();
}

export class BotApiError extends Error {
  constructor(description, parameters = {}) {
    super(description);
    this.description = description;
    this.parameters = parameters;
  }
}
export class KvError extends Error {}

let numbers = 5000;
const moment = () => new Promise((done) => { setTimeout(done, Math.random() * 2); });
const same = (a, b) => JSON.stringify([a.text, a.reply_markup]) === JSON.stringify([b.text, b.reply_markup]);

/** Check what the real Telegram checks: the length of texts, and the data and number of buttons. */
function checkContent({ text, reply_markup: markup }) {
  if (!text || text.length > 4096) throw new BotApiError('Bad Request: message is empty or too long');
  const buttons = (markup?.inline_keyboard ?? []).flat();
  if (buttons.length > 100) throw new BotApiError('Bad Request: too many buttons');
  for (const one of buttons) {
    if (!one.text) throw new BotApiError('Bad Request: button without a text');
    if (one.callback_data !== undefined && !(Buffer.byteLength(one.callback_data) >= 1 && Buffer.byteLength(one.callback_data) <= 64)) throw new BotApiError('Bad Request: BUTTON_DATA_INVALID');
  }
}

const methods = {
  getMe: () => BOT,
  sendMessage(parameters) {
    checkContent(parameters);
    numbers += 1;
    const only = parameters.ephemeral_message_parameters;
    if (movedFrom.chat && parameters.chat_id === movedFrom.chat) throw new BotApiError('Bad Request: group chat was upgraded', { migrate_to_chat_id: movedFrom.to });
    if (!only) {
      chat.set(numbers, parameters);
      return { message_id: numbers };
    }
    // An unseen message is allowed only as an answer to a press or to an unseen command.
    const asked = only.callback_query_id ?? parameters.reply_parameters?.ephemeral_message_id;
    if (!allowed.has(asked)) throw new BotApiError('Bad Request: BOT_NOT_ADMIN');
    // Without a receiver, Telegram ignores the chat, and finds the person by the button.
    const isReply = only.receiver_user_id === undefined;
    unseen.set(numbers, { ...parameters, person: isReply ? allowed.get(asked) : only.receiver_user_id, place: isReply ? NOWHERE : parameters.chat_id });
    return { ephemeral_message_id: numbers };
  },
  editMessageText(parameters) {
    checkContent(parameters);
    // A line from behind the bot's name has a number of another kind, see `inlineNumber`.
    const number = parameters.message_id ?? [...chat.keys()].find((one) => inlineNumber(one) === parameters.inline_message_id);
    const before = chat.get(number);
    if (!before) throw new BotApiError('Bad Request: message to edit not found');
    if (same(before, parameters)) throw new BotApiError('Bad Request: message is not modified');
    chat.set(number, { ...parameters, isInline: before.isInline });
    return {};
  },
  editEphemeralMessageText(parameters) {
    checkContent(parameters);
    const before = unseen.get(parameters.ephemeral_message_id);
    if (before?.person !== parameters.receiver_user_id || before.place !== parameters.chat_id) throw new BotApiError('Bad Request: message to edit not found');
    if (same(before, parameters)) throw new BotApiError('Bad Request: message is not modified');
    unseen.set(parameters.ephemeral_message_id, { ...parameters, person: before.person, place: before.place });
    return true;
  },
  deleteEphemeralMessage({ ephemeral_message_id: number, receiver_user_id: person, chat_id: place }) {
    if (unseen.get(number)?.person !== person || unseen.get(number).place !== place) throw new BotApiError('Bad Request: message to delete not found');
    return unseen.delete(number);
  },
  answerCallbackQuery({ text = '' }) {
    if (text.length > 200) throw new BotApiError('Bad Request: MESSAGE_TOO_LONG');
    return true;
  },
};

// A Proxy makes up its properties on request, so api.anything(…) works and is written down.
export const api = new Proxy({}, {
  get: (_, method) => async (parameters = {}) => {
    calls.push({ method, parameters });
    await moment();
    if (failing.has(method)) throw failing.get(method);
    const result = methods[method]?.(parameters) ?? true;
    await moment();
    return result;
  },
});

/** Each change of the real storage is one step that nothing can interrupt. Here the same is true, because the wait comes before it. */
const step = async (key, work) => {
  if (!/^[A-Za-z0-9_.:/-]{0,128}$/.test(key)) throw new KvError(`not a possible name: ${key}`);
  await moment();
  return work();
};
const read = (key) => (stored.has(key) ? JSON.parse(stored.get(key).text) : null);
const write = (key, value, { ttl } = {}) => { stored.set(key, { text: JSON.stringify(value), ttl }); return true; };

export const kv = {
  get: (key) => step(key, () => read(key)),
  set: (key, value, options) => step(key, () => { write(key, value, options); }),
  add: (key, value, options) => step(key, () => !stored.has(key) && write(key, value, options)),
  delete: (key) => step(key, () => stored.delete(key)),
  compareAndSwap: (key, expected, value, options) => step(key, () => {
    const ok = expected === null ? !stored.has(key) : stored.get(key)?.text === JSON.stringify(expected);
    if (ok) write(key, value, options);
    return { ok, value: read(key) };
  }),
  entries: ({ prefix = '', limit = 100, cursor = null } = {}) => step(prefix, () => {
    const names = [...stored.keys()].filter((name) => name.startsWith(prefix) && name > (cursor ?? '')).sort();
    const some = names.slice(0, Math.min(limit, 100));
    return { entries: some.map((name) => [name, read(name)]), cursor: names.length > some.length ? some.at(-1) : null };
  }),
};
