/** Tests for the bot in a played group. Run them with: npm test */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  ANN, BEN, CARLA, DAN, GROUP, addBot, command, expense, menuOf, newest, post, pressData, ready, startMessage, tap, type, words, write,
} from './group.mjs';
import { BotApiError, calls, chat, failing, movedFrom, reset, stored, unseen } from './fake-sdk.mjs';

const EVERYBODY = [ANN, BEN, CARLA, DAN];
/** The other files of the bot import 'sdk', so they can be loaded only now, after group.mjs has set up the stand-in. */
const [{ ANSWERS, NOTES, PROBLEMS }, { balances }, { readEntries, MOST_PEOPLE }] = await Promise.all(
  ['texts', 'debts', 'store'].map((name) => import(`../tgcloud/lib/${name}.js`)));
const entries = () => readEntries(GROUP.id);
const sums = async () => Object.fromEntries([...balances(await entries())].sort(([a], [b]) => a - b));

beforeEach(reset);

// --- The start ---------------------------------------------------------------------------------------------------------------------

test('in a private chat, the owner gets a button that adds the bot to a group', async () => {
  const { default: onMessage } = await import('../tgcloud/handlers/message.js');
  await onMessage({ message_id: 1, from: ANN, chat: { id: 1, type: 'private' }, text: '/start' }, { group: null });
  const { text, reply_markup: markup } = [...chat.values()].at(-1);
  assert.match(text, /^Hello, Ann!/);
  assert.equal(markup.inline_keyboard[0][0].url, 'https://t.me/invented_bot?startgroup');
});

test('says whose account holds the data, and only the owner chooses the currency, once', async () => {
  await addBot();
  assert.match(newest(), /stored in Ann's own account at Cloudflare.*Ann could read it/);
  const { parameters } = calls.find(({ method }) => method === 'setMyCommands');
  assert.deepEqual(parameters.commands.map(({ command: name, is_ephemeral: only }) => [name, only]), [['split', true]]);
  const [number] = chat.keys();
  assert.equal(await tap(BEN, 'EUR'), NOTES.onlyOwner('Ann'));
  await command(BEN);
  assert.equal(menuOf(BEN).text, ANSWERS.chooseCurrency('Ann'));
  await tap(ANN, 'EUR');
  assert.match(newest(), /in EUR[^]*On the list: nobody yet[^]*Ann could read it/);
  await pressData(ANN, number, false, 'currency:USD'); // an old picture of the message on another device
  assert.match(newest(), /in EUR/);
  assert.equal(chat.size, 1);
});

test('works without the two comforts, and stays silent when somebody else is added', async () => {
  failing.set('setMyCommands', new BotApiError('no'));
  failing.set('setMySettings', new BotApiError('no'));
  await addBot();
  assert.equal(chat.size, 1);
  await write(ANN, { new_chat_members: [BEN] });
  await write(ANN, { new_chat_members: [{ id: 5, is_bot: true, first_name: 'Other bot' }] });
  await write(ANN, { left_chat_member: BEN });
  await write(ANN, { text: '/start@invented_bot' });
  assert.equal(chat.size, 1);
});

test('people join, and a second press says so', async () => {
  await ready([]);
  assert.equal(await tap(BEN, 'I\'m in'), NOTES.joined);
  assert.equal(await tap(BEN, 'I\'m in'), NOTES.already);
  assert.match(newest(), /On the list: Ben/);
});

test('if many join at the same moment, the list shows all of them', async () => {
  for (let round = 0; round < 15; round += 1) {
    reset();
    await ready([]);
    await Promise.all(EVERYBODY.map((person) => tap(person, 'I\'m in')));
    for (const { first_name: name } of EVERYBODY) assert.ok(newest().includes(name), newest());
  }
});

test('people with the same name can be told apart', async () => {
  const people = [{ last_name: undefined }, { last_name: 'Berg' }, { last_name: 'Bach' }, {}].map((more, i) => ({ id: 10 + i, first_name: 'Ann', ...more }));
  await ready(people);
  assert.match(newest(), /On the list: Ann, Ann B\., Ann 2, Ann 3\n/);
});

test('the list has an end, and a full list still fits into every message', async () => {
  const people = Array.from({ length: MOST_PEOPLE + 1 }, (_, i) => ({ id: 1e15 + i, first_name: `${'👩‍👩‍👧'.repeat(12)}${i}` }));
  await ready(people.slice(0, MOST_PEOPLE));
  assert.equal(await tap(people.at(-1), 'I\'m in'), NOTES.full);
  await expense(people[0], '99999999.99 x');
  assert.match(newest(), /^🧾 99999999.99 EUR · x/);
  await tap(people[1], 'Who owes whom');
  await tap(people[1], /^I paid/);
  assert.match(newest(), /^💸/);
});

// --- An expense --------------------------------------------------------------------------------------------------------------------

test('the whole way: names, amount, the line in the group, and the menu goes away', async () => {
  await ready([ANN, BEN, CARLA]);
  await command(BEN);
  assert.deepEqual(words(menuOf(BEN)), ['✓ Ann', '✓ Ben', '✓ Carla', 'Paid by: Ben', '✍️ Write the amount', 'Who owes whom', 'Close']);
  assert.equal(menuOf(ANN), undefined, 'nobody else sees the menu');
  await tap(BEN, '✓ Ann'); // double
  await tap(BEN, '✓ Carla');
  await tap(BEN, '✓✓ Carla'); // left out
  await tap(BEN, 'Paid by: Ben');
  await tap(BEN, 'Ann');
  assert.deepEqual(words(menuOf(BEN)).slice(0, 4), ['✓✓ Ann', '✓ Ben', '✕ Carla', 'Paid by: Ann']);
  assert.deepEqual([await type(BEN, ''), await type(BEN, 'Piz')], [[], []]);
  const before = (await entries()).length;
  const [suggestion] = await type(BEN, '33.50 Pizza at La bella Italia');
  assert.equal(suggestion.title, 'Add 33.50 EUR · Pizza at La bella Italia');
  assert.equal((await entries()).length, before, 'typing counts nothing');
  await post(BEN, suggestion);
  assert.equal(newest(), '🧾 33.50 EUR · Pizza at La bella Italia\nPaid by Ann\nSplit between Ann (double), Ben');
  assert.equal(unseen.size, 0);
  assert.deepEqual(await sums(), { 1: 1117, 2: -1117 });
  // The next line needs a new menu. Without one, the bot shows the way.
  const [help] = await type(BEN, '12 Cinema');
  await post(BEN, help);
  assert.equal(newest(), ANSWERS.visible);
  await tap(BEN, 'Add an expense');
  assert.equal(words(menuOf(BEN))[0], '✓ Ann');
});

test('an amount without a reason, and the button in the message for everybody', async () => {
  await ready([ANN, BEN]);
  await tap(ANN, 'Add an expense');
  const [suggestion] = await type(ANN, '24');
  await post(ANN, suggestion);
  assert.equal(newest(), '🧾 24.00 EUR\nPaid by Ann\nSplit between Ann, Ben');
});

test('a command that everybody saw gets an answer with buttons', async () => {
  await ready([ANN, BEN]);
  await write(BEN, { text: '/split@invented_bot' });
  assert.equal(newest(), ANSWERS.visible);
  await tap(BEN, 'Add an expense');
  assert.ok(words(menuOf(BEN)).includes('Close'));
  await tap(BEN, 'Close');
  assert.equal(menuOf(BEN), undefined);
  assert.equal((await type(BEN, '5 x'))[0].id, 'menu', 'the closed menu is forgotten');
});

test('somebody who is not on the list can join from there, and gets the menu at once', async () => {
  await ready([ANN]);
  await command(ANN);
  assert.equal(menuOf(ANN).text, ANSWERS.alone);
  await command(BEN);
  assert.equal(menuOf(BEN).text, ANSWERS.joinFirst);
  await tap(BEN, 'Who owes whom').then((note) => assert.equal(note, NOTES.joinFirst));
  await pressData(BEN, [...unseen.keys()].at(-1), true, 'in:menu');
  assert.match(startMessage().text, /On the list: Ann, Ben/);
  assert.ok(words(menuOf(BEN)).includes('Paid by: Ben'));
});

test('somebody must stay in, and quick taps are all counted and shown', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  const menu = [...unseen.keys()].at(-1);
  for (let i = 0; i < 2; i += 1) await pressData(ANN, menu, true, 'who:1');
  await pressData(ANN, menu, true, 'who:2');
  assert.equal(await pressData(ANN, menu, true, 'who:2'), NOTES.oneMustStay);
  for (let round = 0; round < 20; round += 1) {
    await command(ANN);
    const number = [...unseen.keys()].at(-1);
    await Promise.all([1, 1, 2].map((id) => pressData(ANN, number, true, `who:${id}`)));
    assert.deepEqual(words(menuOf(ANN)).slice(0, 2), ['✕ Ann', '✓✓ Ben']);
  }
});

test('only the newest menu works, and older ones go away', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  const old = [...unseen.keys()].at(-1);
  await command(ANN);
  assert.equal(unseen.size, 1);
  unseen.set(old, { person: 1, place: GROUP.chat_id, text: 'still there on another device' });
  assert.equal(await pressData(ANN, old, true, 'who:1'), NOTES.oldMenu);
  assert.equal(unseen.size, 1);
  assert.equal(words(menuOf(ANN))[0], '✓ Ann');
});

test('a line counts only once, only from its writer, and only in its own group', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  const [suggestion] = await type(ANN, '10 x');
  await post(BEN, suggestion);
  assert.equal(newest(), PROBLEMS.unknown);
  await post(ANN, suggestion, { id: -200, chat_id: -200 });
  assert.equal(newest(), PROBLEMS.otherGroup);
  assert.equal((await entries()).length, 0);
  await Promise.all([post(ANN, suggestion), post(ANN, suggestion), post(ANN, suggestion)]);
  assert.equal((await entries()).length, 1);
  await post(ANN, { ...suggestion, reply_markup: { inline_keyboard: [[{ text: 'Change', callback_data: 'change:unknown' }]] } });
  assert.equal(newest(), PROBLEMS.unknown);
  assert.equal(await tap(BEN, 'Change'), NOTES.notCounted);
});

test('if a line can\'t be saved, the group hears it, because everybody has seen the line', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  const [suggestion] = await type(ANN, '10 x');
  const { kv } = await import('./fake-sdk.mjs');
  const { compareAndSwap } = kv;
  kv.compareAndSwap = async () => { throw new Error('broken'); };
  await assert.rejects(post(ANN, suggestion), /broken/);
  kv.compareAndSwap = compareAndSwap;
  assert.equal(newest(), PROBLEMS.unknown);
});

test('nothing is suggested in a private chat, and somebody who has left is no longer in the line', async () => {
  await ready([ANN, BEN, CARLA]);
  await command(ANN);
  assert.deepEqual([await type(ANN, '10 x', 'private'), await type(ANN, '10 x', 'channel')], [[], []]);
  await tap(ANN, 'Paid by: Ann');
  await tap(ANN, 'Carla');
  await tap(CARLA, 'Leave the list');
  const [{ input_message_content: { message_text: text } }] = await type(ANN, '10 x');
  assert.match(text, /Paid by Ann\nSplit between Ann, Ben$/);
});

test('expenses of several people at the same moment are all counted, to the cent', async () => {
  await ready(EVERYBODY);
  await Promise.all(EVERYBODY.map((person) => expense(person, '10.01 x')));
  const all = await entries();
  assert.equal(all.length, 4);
  for (const { shares } of all) assert.equal(shares.reduce((sum, [, share]) => sum + share, 0), 1001);
  assert.deepEqual(await sums(), { 1: 0, 2: 0, 3: 0, 4: 0 }, 'everybody had the extra cent once');
});

// --- Deleting ------------------------------------------------------------------------------------------------------------------------

test('"Change" shows the shares to one person, and deleting tells everybody', async () => {
  await ready([ANN, BEN, CARLA]);
  await expense(ANN, '10 Pizza');
  await tap(BEN, 'Change');
  assert.match(menuOf(BEN).text, /^🧾 10\.00 EUR · Pizza\nPaid by Ann\n\nShares: Ann 3\.34 EUR, Ben 3\.33 EUR, Carla 3\.33 EUR\n\nEntered by Ann\n/);
  assert.deepEqual(words(menuOf(BEN)), ['Delete this expense', 'Close']);
  assert.equal(menuOf(ANN), undefined, 'nobody else sees it');
  await tap(BEN, 'Close');
  assert.equal(unseen.size, 0);
  assert.equal((await entries()).length, 1, 'looking changes nothing');
  await tap(BEN, 'Change');
  assert.equal(await tap(BEN, 'Delete this expense'), NOTES.deleted);
  assert.equal(newest(), '🗑 Ben deleted this expense:\n10.00 EUR · Pizza\nPaid by Ann');
  const old = [...chat.values()].at(-2);
  assert.equal(old.text, '🗑 Deleted by Ben\n10.00 EUR · Pizza\nPaid by Ann');
  assert.deepEqual(words(old), [], 'nothing can be pressed there any more');
  assert.equal(unseen.size, 0);
  assert.deepEqual(await sums(), {});
  assert.ok(![...stored.values()].some(({ text }) => text.includes('Pizza')), 'nothing of it is left in the storage');
});

test('deleting works when Telegram doesn\'t name the group, but only for people on its list', async () => {
  await ready([ANN, BEN]);
  await expense(ANN, '10 Pizza');
  assert.equal(await tap(DAN, 'Change', null), NOTES.joinFirst);
  assert.equal(await tap(BEN, 'Change', { id: -200, chat_id: -200 }), NOTES.notCounted);
  assert.equal(await tap(BEN, 'Who owes whom', null), NOTES.noGroup);
  await tap(BEN, 'Change', null);
  const [number] = [...unseen.keys()];
  const { callback_data: data } = menuOf(BEN).reply_markup.inline_keyboard[0][0];
  assert.equal(await pressData(DAN, number, true, data, null), NOTES.joinFirst);
  assert.equal((await entries()).length, 1);
  assert.equal(await pressData(BEN, number, true, data, null), NOTES.deleted);
  assert.equal([...chat.values()].at(-1).chat_id, GROUP.chat_id);
  assert.equal(unseen.size, 0);
});

test('a payment can be deleted, and then the debt is there again', async () => {
  await ready([ANN, BEN]);
  await expense(ANN, '20 x');
  await tap(BEN, 'Who owes whom');
  await tap(BEN, 'I paid Ann 10.00 EUR');
  await tap(ANN, 'Change');
  assert.match(menuOf(ANN).text, /^💸 Ben paid Ann 10\.00 EUR\n\nEntered by Ben\n/);
  await tap(ANN, 'Delete this payment');
  assert.equal(newest(), '🗑 Ann deleted this payment:\nBen paid Ann 10.00 EUR');
  assert.equal([...chat.values()].at(-2).text, '🗑 Deleted by Ann\nBen paid Ann 10.00 EUR');
  assert.deepEqual(await sums(), { 1: 1000, 2: -1000 });
});

test('if several people delete at the same moment, the group reads it once', async () => {
  for (let round = 0; round < 25; round += 1) {
    reset();
    await ready([ANN, BEN, CARLA]);
    await expense(ANN, '10 x');
    await Promise.all([ANN, BEN, CARLA].map((person) => tap(person, 'Change')));
    const notes = await Promise.all([ANN, BEN, CARLA].map((person) => tap(person, 'Delete this expense')));
    assert.deepEqual(notes.sort(), [NOTES.deleted, NOTES.alreadyDeleted, NOTES.alreadyDeleted].sort());
    assert.equal([...chat.values()].filter(({ text }) => /deleted this/.test(text)).length, 1);
    assert.equal(unseen.size, 0);
  }
});

test('a deleted line never counts again, and an old button says so', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  const [suggestion] = await type(ANN, '10 x');
  await post(ANN, suggestion);
  const [number, content] = [...chat].at(-1);
  await tap(BEN, 'Change');
  await tap(BEN, 'Delete this expense');
  await post(ANN, suggestion); // Telegram delivers it a second time
  assert.equal((await entries()).length, 0);
  assert.equal(await pressData(BEN, number, false, content.reply_markup.inline_keyboard[0][0].callback_data), NOTES.alreadyDeleted);
});

test('the group hears of it also if the old line can\'t be changed, or the group has a new number', async () => {
  await ready([ANN, BEN]);
  await expense(ANN, '10 x');
  await tap(BEN, 'Change', null);
  failing.set('editMessageText', new BotApiError('Bad Request: MESSAGE_ID_INVALID'));
  Object.assign(movedFrom, { chat: GROUP.chat_id, to: -1001 });
  assert.equal(await tap(BEN, 'Delete this expense', null), NOTES.deleted);
  assert.match(newest(), /^🗑 Ben deleted/);
  assert.equal([...chat.values()].at(-1).chat_id, -1001);
});

test('expenses that were stored by version 0.1.0 can be deleted', async () => {
  await ready([ANN, BEN]);
  // Exactly what the first version wrote.
  const at = 1798560000;
  stored.set(`g/${GROUP.id}/entries/${at}-oldmark`, { text: JSON.stringify({ amount: 1000, reason: 'Pizza', payer: 1, shares: [[1, 500], [2, 500]], by: 1, at }) });
  stored.set('line/oldmark', { text: JSON.stringify({ group: GROUP.id, entry: `${at}-oldmark` }) });
  chat.set(7, { text: 'old line', isInline: true, reply_markup: { inline_keyboard: [[{ text: 'Change', callback_data: 'change:oldmark' }]] } });
  assert.deepEqual(await sums(), { 1: 500, 2: -500 });
  await tap(BEN, 'Change');
  await tap(BEN, 'Delete this expense');
  assert.match(chat.get(7).text, /^🗑 Deleted by Ben/);
  assert.deepEqual(await sums(), {});
});

// --- The privacy text ---------------------------------------------------------------------------------------------------------------

test('everybody can read what is stored, also before the start and without being on the list', async () => {
  await addBot();
  await tap(DAN, 'What I store');
  const { text } = menuOf(DAN);
  assert.match(text, /in Ann's own account at Cloudflare/);
  assert.match(text, /Ann could read all of it/);
  assert.match(text, /press "Change" below/);
  assert.match(text, /Then all of this is gone for good\. Only taking me out of the group deletes nothing\./);
  assert.equal(chat.size, 1, 'the group sees nothing of it');
  await tap(DAN, 'Close');
  await tap(ANN, 'EUR');
  await tap(DAN, 'What I store');
  assert.equal(menuOf(DAN).text, text);
});

// --- Settling up --------------------------------------------------------------------------------------------------------------------

test('who owes whom, recording from both sides, and nobody else may record', async () => {
  await ready([ANN, BEN, CARLA]);
  await tap(ANN, 'Who owes whom');
  assert.equal(menuOf(ANN).text, 'Nobody owes anybody anything.');
  await expense(ANN, '30 Pizza');
  await tap(BEN, 'Who owes whom');
  assert.match(menuOf(BEN).text, /Ben → Ann: 10\.00 EUR\nCarla → Ann: 10\.00 EUR/);
  assert.deepEqual(words(menuOf(BEN)), ['I paid Ann 10.00 EUR', 'Close']);
  assert.equal(await tap(BEN, 'I paid Ann 10.00 EUR'), NOTES.recorded);
  assert.equal(newest(), '💸 Ben paid Ann 10.00 EUR');
  assert.deepEqual(words(menuOf(BEN)), ['Close']);
  await tap(ANN, 'Who owes whom');
  await tap(ANN, 'Carla paid me 10.00 EUR');
  assert.equal(newest(), '💸 Carla paid Ann 10.00 EUR\nRecorded by Ann');
  assert.deepEqual(await sums(), { 1: 0, 2: 0, 3: 0 });
  await expense(ANN, '30 Pizza');
  assert.equal(await pressData(BEN, 1, false, 'pay:3:1:1000'), NOTES.changed, 'Ben can\'t record for Carla');
  assert.equal(await pressData(CARLA, 1, false, 'pay:3:1:999'), NOTES.changed, 'an old amount');
});

test('if both press at the same moment, the payment counts once', async () => {
  for (let round = 0; round < 25; round += 1) {
    reset();
    await ready([ANN, BEN]);
    await expense(ANN, '20 x');
    await tap(ANN, 'Who owes whom');
    await tap(BEN, 'Who owes whom');
    await Promise.all([tap(ANN, 'Ben paid me 10.00 EUR'), tap(BEN, 'I paid Ann 10.00 EUR'), tap(BEN, 'I paid Ann 10.00 EUR')]);
    assert.deepEqual(await sums(), { 1: 0, 2: 0 });
    assert.equal(stored.has(`g/${GROUP.id}/paying`), false);
  }
});

test('from the menu to the debts and back', async () => {
  await ready([ANN, BEN]);
  await command(ANN);
  await tap(ANN, '✓ Ben');
  await pressData(ANN, [...unseen.keys()].at(-1), true, 'owes');
  assert.deepEqual(words(menuOf(ANN)), ['Back', 'Close']);
  await tap(ANN, 'Back');
  assert.equal(words(menuOf(ANN))[1], '✓✓ Ben', 'the menu is as it was');
});

test('leaving works only when even, and then coming back keeps the name', async () => {
  await ready([ANN, BEN, CARLA]);
  await expense(ANN, '30 Pizza');
  await tap(BEN, 'Leave the list');
  assert.match(menuOf(BEN).text, /^You can leave[^]*Ben → Ann: 10\.00 EUR$/);
  assert.match(startMessage().text, /Ann, Ben, Carla/);
  await tap(BEN, 'I paid Ann 10.00 EUR');
  assert.equal(await tap(BEN, 'Leave the list'), NOTES.left);
  assert.match(startMessage().text, /On the list: Ann, Carla\n/);
  assert.equal(await tap(BEN, 'Leave the list'), NOTES.notOnList);
  await tap(CARLA, 'Change');
  await tap(BEN, 'I\'m in');
  assert.match(startMessage().text, /Ann, Carla, Ben|Ann, Ben, Carla/);
  // Somebody without any expense leaves nothing behind.
  await tap(DAN, 'I\'m in');
  await tap(DAN, 'Leave the list');
  assert.equal([...stored.keys()].some((key) => key.endsWith('/4')), false);
});

test('if somebody has left with an open amount, everybody may record it', async () => {
  await ready([ANN, BEN, CARLA]);
  await command(ANN);
  const [suggestion] = await type(ANN, '30 x');
  await tap(CARLA, 'Leave the list'); // while Ann is typing
  await post(ANN, suggestion);
  await tap(BEN, 'Who owes whom');
  assert.deepEqual(words(menuOf(BEN)), ['I paid Ann 10.00 EUR', 'Carla (has left) paid Ann 10.00 EUR', 'Close']);
  await tap(BEN, /^Carla/);
  assert.equal(newest(), '💸 Carla (has left) paid Ann 10.00 EUR\nRecorded by Ben');
});

// --- When Telegram changes something --------------------------------------------------------------------------------------------------

test('after the group has a new number, the message with the buttons comes again', async () => {
  await ready([ANN, BEN]);
  await expense(ANN, '20 x');
  const moved = { id: GROUP.id, chat_id: -1001 };
  await command(BEN, moved);
  assert.equal(startMessage().chat_id, -1001);
  assert.match(startMessage().text, /On the list: Ann, Ben/);
  assert.deepEqual(await sums(), { 1: 1000, 2: -1000 });
});

test('if the owner adds the bot again, everything is still there', async () => {
  await ready([ANN, BEN]);
  await addBot();
  assert.match(newest(), /in EUR[^]*On the list: Ann, Ben/);
});

test('a deleted start message, or a group without a start, breaks nothing', async () => {
  await ready([ANN]);
  const [number, content] = [...chat][0];
  chat.delete(number);
  await write(BEN, { text: '/split' });
  await command(BEN);
  await tap(BEN, 'I\'m in');
  assert.ok(content);
  reset();
  await command(ANN);
  assert.equal(menuOf(ANN).text, ANSWERS.addAgain);
});

test('no text for a button press is longer than Telegram allows', () => {
  for (const [name, text] of Object.entries(NOTES)) assert.ok((typeof text === 'function' ? text('x'.repeat(64)) : text).length <= 200, name);
});
