/** Everything the bot says, in one place. The people who read it never code, so the texts are short and plain. */

import { MOST_PEOPLE } from './store.js';
import { money } from './money.js';

export const BUTTONS = {
  addToGroup: 'Add me to a group',
  otherCurrency: 'Another one',
  join: 'I\'m in',
  leave: 'Leave the list',
  add: 'Add an expense',
  owes: 'Who owes whom',
  write: '✍️ Write the amount',
  close: 'Close',
  back: 'Back',
  change: 'Change',
  payer: (name) => `Paid by: ${name}`,
  iPaid: (name, amount) => `I paid ${name} ${amount}`,
  paidMe: (name, amount) => `${name} paid me ${amount}`,
  paid: (from, to, amount) => `${from} paid ${to} ${amount}`,
};

/** How a share looks on a button: left out, normal, double. */
export const TICKS = ['✕', '✓', '✓✓'];

/** The entry in the list that opens when somebody taps "/". */
export const COMMAND = 'Add an expense, or see who owes whom';
/** Stands in the text field behind the bot's name until somebody types. */
export const PLACEHOLDER = '33.50 Pizza at La bella Italia';

export const greeting = (name) => `Hello, ${name}! I split shared expenses in a group chat, for example for flatmates or on a trip.\n\n`
  + 'Add me to your group. Everything else happens there. Only you can add me.';

/** The first message in a group. It is a rule of the project to say who could read the data. */
export const askCurrency = (owner) => `Hello! I split shared expenses in this group.\n\n${whoseData(owner)}\n\n${owner}, which currency do you use?`;
const whoseData = (owner) => `Everything you enter is stored in ${owner}'s own account at Cloudflare, an internet company. ${owner} could read it.`;

export const start = (owner, currency, names) => [
  `I split shared expenses in this group${currency === 'other' ? '' : `, in ${currency}`}.`,
  `If you want to take part, press "${BUTTONS.join}".`,
  `On the list: ${names.join(', ') || 'nobody yet'}`,
  whoseData(owner),
  'Tip: pin this message, so that everybody finds it. You can also tap / and then "split".',
].join('\n\n');

export const menu = 'New expense\n\nWho shares it? Tap a name for a double share, and once more to leave somebody out. Then write the amount.';
export const whoPaid = 'Who paid?';

/** Who shares an expense, for example "Ann, Ben (double)". */
export const sharers = (weights, nameOf) => weights.map(([id, weight]) => (weight === 2 ? `${nameOf(id)} (double)` : nameOf(id))).join(', ');

/** The line that everybody in the group sees. */
export const line = ({ amount, reason, payer, weights }, currency, nameOf) => (
  `🧾 ${money(amount, currency)}${reason && ` · ${reason}`}\nPaid by ${nameOf(payer)}\nSplit between ${sharers(weights, nameOf)}`);

/** What stands above the text field while somebody types the amount. */
export const suggestion = ({ amount, reason, payer, weights }, currency, nameOf) => ({
  title: `Add ${money(amount, currency)}${reason && ` · ${reason}`}`,
  description: `Tap here. Paid by ${nameOf(payer)}, split between ${sharers(weights, nameOf)}`,
});
export const openMenuFirst = { title: 'First choose who shares it', description: 'Tap here, and then the button in my answer' };

/** One payment in the list. The arrow points to whoever gets the money. */
const arrow = ({ from, to, amount }, currency, nameOf) => `${nameOf(from)} → ${nameOf(to)}: ${money(amount, currency)}`;
/** The payments, one in each line, the largest first. A message can have 4096 letters, so a very long list ends early. */
function arrows(list, currency, nameOf) {
  let text = '';
  for (const [i, one] of list.entries()) {
    const next = arrow(one, currency, nameOf);
    if (text.length + next.length > 3500) return `${text}… and ${list.length - i} more`;
    text += `${next}\n`;
  }
  return text.trimEnd();
}
export const debts = (list, currency, nameOf) => (list.length === 0 ? 'Nobody owes anybody anything.'
  : `Who owes whom:\n\n${arrows(list, currency, nameOf)}\n\n`
    + 'Pay each other as you like. I never move money. When you have paid, or got your money, tell me here.');
export const notEven = (list, currency, nameOf) => 'You can leave the list when nobody owes you anything and you owe nobody. Still open:\n\n'
  + arrows(list, currency, nameOf);

/** The line for everybody after a payment. */
export const payment = ({ from, to, amount, by }, currency, nameOf) => (
  `💸 ${nameOf(from)} paid ${nameOf(to)} ${money(amount, currency)}${by === from ? '' : `\nRecorded by ${nameOf(by)}`}`);

/** How the cents were divided. Telegram allows 200 letters in this kind of window. */
export function shares({ paid, shares: list }, currency, nameOf) {
  const later = 'Changing and deleting will come with the next version.';
  if (paid) return later;
  const parts = list.map(([id, share]) => `${nameOf(id)} ${money(share, currency)}`).join(', ');
  const room = 200 - later.length - 2; // 2 for the empty line between them
  return `${parts.length <= room ? parts : `${[...parts].slice(0, room - 2).join('')}…`}\n\n${later}`;
}

/** Short texts that appear for a moment, or in a small window. At most 200 letters. */
export const NOTES = {
  onlyOwner: (owner) => `Only ${owner} can choose the currency.`,
  joined: 'You are on the list.',
  already: 'You are already in.',
  full: `The list is full. I can split between ${MOST_PEOPLE} people at most.`,
  joinFirst: `First press "${BUTTONS.join}".`,
  left: 'You are no longer on the list.',
  notOnList: 'You are not on the list.',
  oneMustStay: 'Somebody has to share it.',
  oldMenu: 'This menu is old. Please open a new one.',
  recorded: 'Recorded.',
  changed: 'This has changed in the meantime. Please look again.',
  busy: 'Somebody else is recording a payment right now. Please try again.',
  notCounted: 'I don\'t know this line, so it isn\'t counted.',
  noGroup: 'I don\'t know which group this belongs to. Please tap / and then "split".',
};

/** Longer answers. */
export const ANSWERS = {
  chooseCurrency: (owner) => `First, ${owner} has to choose the currency, in my message above.`,
  addAgain: 'Something is missing here. Please ask the person who added me to remove me from this group and add me again.',
  joinFirst: `You are not on the list yet. Press "${BUTTONS.join}" if you want to share expenses here.`,
  alone: 'You are the only one on the list so far. As soon as somebody else has pressed "I\'m in", you can add expenses.',
  /** The command was typed by hand, so everybody sees it, and Telegram doesn't let the bot answer one person only. */
  visible: 'What would you like to do? Only you will see what opens.',
};
/** Problems with a line that is already in the chat. Everybody sees these, because everybody has seen the line. */
export const PROBLEMS = {
  unknown: 'I could not count this expense. Please add it again: tap / and then "split".',
  otherGroup: 'This expense was meant for another group, so I have not counted it. To add it here, tap / and then "split".',
};
