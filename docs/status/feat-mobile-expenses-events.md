# Status: feat/mobile-expenses-events (CU-129, CU-130)

Expenses and events in the [phone app](../../apps/mobile/README.md), built on laptop 2 from `release/v1.0.0` at 19343d1. Status values: OPEN, DONE, BLOCKED.

**NOT RUN on a phone.** Laptop 2 has no phone and no running services. Types, lint, unit tests and the JavaScript bundle passed. No screen has been
seen yet, so both tasks stay OPEN until they were tried on the phone.

| Task | Status | What | Evidence (in `apps/mobile/tests`) |
| --- | --- | --- | --- |
| CU-129 | OPEN: NOT RUN on a phone | M13, M14 and M15, the latter as a component | `expenses-draft`, `expenses-debts`, `expenses-load` |
| CU-130 | OPEN: NOT RUN on a phone | M16 and M17 | `events-draft`, `events-load` |

The repository defines no acceptance criteria for these tasks. Those of the web app were used: [expenses](feat-web-expenses.md#acceptance-criteria),
[events](feat-web-events.md#acceptance-criteria).

## For laptop 1

These files belong to laptop 1. Without the first two changes the new pages cannot be reached.

1. **`src/app/_layout.tsx`**, inside `<Stack.Protected guard={isIn}>`. A page that is not named there is not protected and stays open after signing out.

   ```tsx
   <Stack.Screen name="groups/[groupId]/expenses/index" options={{ title: "Expenses" }} />
   <Stack.Screen name="groups/[groupId]/expenses/new" options={{ title: "Add an expense" }} />
   <Stack.Screen name="groups/[groupId]/expenses/payments" options={{ title: "Payments" }} />
   <Stack.Screen name="groups/[groupId]/expenses/[expenseId]/index" options={{ title: "Expense" }} />
   <Stack.Screen name="groups/[groupId]/expenses/[expenseId]/edit" options={{ title: "Change an expense" }} />
   <Stack.Screen name="groups/[groupId]/events/index" options={{ title: "Events" }} />
   <Stack.Screen name="groups/[groupId]/events/new" options={{ title: "Plan an event" }} />
   <Stack.Screen name="groups/[groupId]/events/[eventId]/index" options={{ title: "Event" }} />
   <Stack.Screen name="groups/[groupId]/events/[eventId]/edit" options={{ title: "Change an event" }} />
   ```

2. **`src/app/groups/[groupId]/index.tsx`**, beside the row for calls:

   ```tsx
   {data && <Row title="Expenses" extra="Who paid, and who owes whom" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses", params: { groupId } })} />}
   {data && <Row title="Events" extra="What is planned, and who is coming" onPress={() => router.push({ pathname: "/groups/[groupId]/events", params: { groupId } })} />}
   ```

3. **The tab "Debts"**: a new file `src/app/(tabs)/debts.tsx`

   ```tsx
   export { AllDebts as default } from "@/expenses/all-debts";
   ```

   and in `src/app/(tabs)/_layout.tsx`, before `profile`. Its comment then speaks of Notifications only.

   ```tsx
   <Tabs.Screen name="debts" options={{ title: "Debts" }} />
   ```

4. **Not needed now:** `src/expenses/parts.tsx` has a text field, a choice, a list to choose from, a date and time field, a badge and a question before an action.
   Other pages can import them, or they can move to `src/ui` later. The events pages use them too.
5. **Not needed now:** do not use `formatEventTime` with an end, or `timeZones()`, from `src/lib/event-time.ts` on the phone before trying them. They need
   `Intl.DateTimeFormat.formatRange` and `Intl.supportedValuesOf`. The first is reported missing in the phone's engine; for the second we found nothing.
   Events use `src/events/time.ts` and `src/events/zones.ts` instead, which need neither.

## How it works

- **Behaviour is that of the web app.** Only direct debts are settled, and the simplified list is a suggestion without a button.
- **Money** is `bigint` or a string, never a number. The server divides; the form checks only that the shares add up.
- **A form keeps what it was opened with.** `useData` reads again whenever the app comes back to the front. A form that followed it would save old entries
  with the new version, over somebody else's change. If the server says that something changed, the entries stay and a button opens the current version.
- **After saving, the button stays busy** until the next page is open, so a second press adds nothing.
- **When the API refuses an action,** the reason is shown first, and the page is read again when the question is closed.
- **Lists grow with "Show more"** instead of pages.
- **Names of currencies** are a list in the app, because the phone's engine has no `Intl.DisplayNames`.

### Events

- **"Coming up" begins 24 hours ago.** Older events are shown by month, because the API lists the earliest first.
- **Times** are entered and shown in the event's zone, and also in the phone's if that differs. A time that the clocks skip is refused.
- **A change sends only what is different.** Times that were not touched keep their exact moment.
- **After the start** only the end, the time zone, the place, the title and the description can change. A set end can be changed, not removed.
- **Reminders** are chosen when an event is planned or changed. They arrive as push messages, which are not part of this branch.
- **Calls** are offered only if `livekitOrigin` is set. "Start a call now" leads to the page for calls.
- **After "Notify everybody"** on an event that had started already, the button works again when the page is opened again.

## To try on the phone

- Each split with three people; an amount in KWD (3 decimals) in a new group. **Does the number keyboard offer a point?** Commas are refused.
- Does the keyboard cover a field, above all the last share and the search in the list of currencies?
- Record, confirm, reject and withdraw a payment between the phone and the web, and the tab "Debts" after leaving a group.
- Change the same expense on the web while the form is open on the phone. Nothing may be overwritten.
- Switch the network off while saving, then save again: only one expense.
- **An event with an end, one at midnight, and one in another time zone.** `toWallTime` uses `formatToParts`, which was only tried in Node.
- The date and time pickers must show and return exactly what was chosen, with the phone in a zone other than UTC.
- Answer, change, cancel, "Notify everybody now" and "Start a call now" between the phone and the web.
- Large text (200%), dark colours, TalkBack.

## Known limits

- As on the web: a former member may miss a payment that waits for an answer if its debt has disappeared, and days are shown in UTC.
- Leaving a form loses what was typed, without a question.
- The date picker has a branch for iOS, which was not tried.
