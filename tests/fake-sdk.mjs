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
/** What only one person sees: number of the message -> its parameters, with `person`. */
export const unseen = new Map();
/** What the bot remembers: name -> { text, ttl }. The value is kept as JSON text, as in the real storage. */
export const stored = new Map();
/** Methods that shall fail: name -> error. */
export const failing = new Map();
/** The presses and commands that may be answered unseen: a press by its id, a command by its number. The tests fill it. */
export const allowed = new Set();

export const BOT = { id: 999, is_bot: true, first_name: 'Split Expenses', username: 'invented_bot' };

/** Forget everything. Call this before each test. */
export function reset() {
  calls.length = 0;
  for (const memory of [chat, unseen, stored, failing, allowed]) memory.clear();
}

export class BotApiError extends Error {
  constructor(description) {
    super(description);
    this.description = description;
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
    if (!only) {
      chat.set(numbers, parameters);
      return { message_id: numbers };
    }
    // An unseen message is allowed only as an answer to a press or to an unseen command.
    if (!allowed.has(only.callback_query_id ?? parameters.reply_parameters?.ephemeral_message_id)) throw new BotApiError('Bad Request: BOT_NOT_ADMIN');
    unseen.set(numbers, { ...parameters, person: only.receiver_user_id });
    return { ephemeral_message_id: numbers };
  },
  editMessageText(parameters) {
    checkContent(parameters);
    const before = chat.get(parameters.message_id);
    if (!before) throw new BotApiError('Bad Request: message to edit not found');
    if (same(before, parameters)) throw new BotApiError('Bad Request: message is not modified');
    chat.set(parameters.message_id, parameters);
    return {};
  },
  editEphemeralMessageText(parameters) {
    checkContent(parameters);
    const before = unseen.get(parameters.ephemeral_message_id);
    if (before?.person !== parameters.receiver_user_id) throw new BotApiError('Bad Request: message to edit not found');
    if (same(before, parameters)) throw new BotApiError('Bad Request: message is not modified');
    unseen.set(parameters.ephemeral_message_id, { ...parameters, person: before.person });
    return true;
  },
  deleteEphemeralMessage({ ephemeral_message_id: number, receiver_user_id: person }) {
    if (unseen.get(number)?.person !== person) throw new BotApiError('Bad Request: message to delete not found');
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
