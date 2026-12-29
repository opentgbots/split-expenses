# Split Expenses

[![Tests](https://github.com/opentgbots/split-expenses/actions/workflows/tests.yml/badge.svg)](https://github.com/opentgbots/split-expenses/actions/workflows/tests.yml)

A Telegram bot that splits shared expenses in the group chat that you already have, for example with flatmates or on a trip. You say what
something cost and who shares it. The bot says who owes whom, with as few payments as possible.

**This is a beta version.** We are still testing it, so it may make mistakes. Expenses can be added, settled and deleted. To correct one, delete it and enter it again.

It belongs to [OpenTgBots](https://github.com/opentgbots/app), and there you find how to install it.

- **One line for each expense.** Menus are seen only by the person who opened them. The group sees the finished line and nothing else.
- **Nobody needs an account.** Whoever wants to take part presses "I'm in".
- **Your own copy.** The bot runs in the free Cloudflare account of the person who installed it, and works only in groups to which this
  person adds it. **This person could read the expenses**, and the bot says so in the group. "What I store" tells everybody the details.
- **It doesn't read your conversation.** It gets commands, button presses and what somebody writes behind its name.
- **It never moves money.** You pay each other as you like, and tell the bot.

## How to use it

1. Add the bot to your group, and choose the currency. Everybody who takes part presses "I'm in". Pin the message, so that everybody finds
   its buttons.
2. Tap `/` and then "split", or press "Add an expense". Tap a name for a double share, and once more to leave somebody out.
3. Press "Write the amount". The bot's name appears in your text field. Write behind it, for example `33.50 Pizza`, and tap the suggestion.
4. "Who owes whom" shows the payments that settle everything. When you have paid, press the button there.

5. Something is wrong? Press "Change" below the line, and then "Delete this expense". Everybody on the list can do that, and the group reads
   who did it. A payment can be deleted in the same way.

"Leave the list" works when you owe nobody and nobody owes you.

## What is in here

| File | What it does |
| --- | --- |
| `bot.json` | Describes the bot: what it stores, which websites it contacts, who can use it |
| `tgcloud/handlers/message.js` | Runs for every message: the start in a group, the command, and the finished lines |
| `tgcloud/handlers/callback_query.js` | Runs when somebody presses a button |
| `tgcloud/handlers/inline_query.js` | Runs while somebody types behind the bot's name, and suggests the line |
| `tgcloud/lib/start.js` | The message with the list and the buttons |
| `tgcloud/lib/menu.js` | The menu for a new expense |
| `tgcloud/lib/debts-view.js` | "Who owes whom", recording a payment, and leaving the list |
| `tgcloud/lib/entry-view.js` | What "Change" opens, and deleting |
| `tgcloud/lib/debts.js` | Adds everything up, and finds the payments |
| `tgcloud/lib/shares.js` | Splits an amount to the cent |
| `tgcloud/lib/money.js` | Reads and writes amounts |
| `tgcloud/lib/unseen.js` | Messages that only one person sees |
| `tgcloud/lib/store.js` | Everything the bot remembers |
| `tgcloud/lib/texts.js` | Everything the bot says |
| `tests/` | Tests that run without Telegram. `group.mjs` plays the people in a group |

## Good to know

- **One currency for each group.** If you paid in another one, enter the converted amount.
- **Odd cents take turns.** 10.00 for three people is 3.34, 3.33 and 3.33, and next time somebody else gets the extra cent.
- **Up to 50 people** can be on the list. For up to twelve people with open amounts, the number of payments is the smallest possible.
- **The wrong currency?** It can't be changed yet.
- **Deleting a line in the chat doesn't delete the expense**, because Telegram doesn't tell bots about it. Use "Change" below it.
- **Taking the bot out of the group deletes nothing.** If its owner adds it again, everything is still there. Everything is gone once the owner
  removes the bot from their Cloudflare account.
- **An update keeps the expenses.** A test on the real Cloudflare compares them before and after.
- When Telegram turns the group into a "supergroup", the buttons of older messages stop working. Tap `/` and then "split", and the bot sends
  its message again.

## Change it

You need [Node.js](https://nodejs.org) 22.15 or newer, and nothing else.

    npm test
    node ../app/shared/contract/check.mjs .      # with the app repo next to this one

The rules for bots are in [the bot contract](https://github.com/opentgbots/app/blob/main/shared/contract/CONTRACT.md).

## Licence

AGPL-3.0-or-later. If you change the bot and let other people use it, you must offer them your changed code.
