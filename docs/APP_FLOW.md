# CupQueue app flow

See the [product requirements](REQUIREMENT.md) for acceptance criteria, the [design brief](UI_DESIGN.md) for Thai interface copy, and the [demo setup guide](SETUP.md) for LINE configuration.

| Route | Who uses it | What it shows |
| --- | --- | --- |
| `/` | Anyone opening the main app URL | The CupQueue name and a short description |
| `/customer` | A customer who taps **รับคิว** in the café's LINE chat | Their dated pickup ticket, status, and an option to get a new number after the ticket closes |
| `/staff` | Café staff | The sign-in form or, once signed in, today's waiting tickets and all active pickups |
| `/line-smoke` | Testers using the optional LIFF smoke page | A test code form and a message delivery result |

## Customer journey

1. Scan the café QR code, add the LINE Official Account, and tap **รับคิว**. CupQueue issues a dated ticket or reopens the customer's existing open ticket.
2. Show the ticket number at the counter and pay. Staff activate the waiting ticket. The same ticket shows when the order is received, preparing, and ready.
3. Check the ticket or LINE chat for the Ready message. Show the number at the counter, collect the order, and wait for staff to confirm pickup. The closed ticket offers **รับคิวใหม่** to get a new number.
4. If a waiting ticket expires at Bangkok midnight, open a new ticket before ordering. A ticket activated before midnight keeps its original date and number until pickup.

## Staff journey

1. Open `/staff` and sign in with the café account.
2. Select the dated ticket from today's waiting list or filter the open queue by number. Confirm it after payment to move it into the active queue.
3. Start preparation, then mark the order Ready. Check the LINE delivery state and retry when the dashboard offers the action.
4. Confirm handover once the customer receives the order. The row leaves the active queue. Sign out when finished.

## Errors and recovery

| What happens | How to recover |
| --- | --- |
| LINE identity cannot be verified | Open the café chat in LINE and tap **รับคิว** again. |
| A ticket or queue refresh fails | Retry the refresh. The screen keeps the last confirmed ticket or queue. |
| Staff credentials are rejected | Correct the form and submit again. Wait for the configured limit to reset if sign-in is throttled. |
| Search returns no rows or dates differ | Check the number and issue date. Clear the filter to see all open tickets. |
| The outcome of a staff write is uncertain | Read the saved row before trying another action. |
| LINE delivery fails | Retry when offered. The customer can still show the Ready ticket at the counter. |
| A staff session expires | The dashboard hides the queue and returns to sign-in. |
| The optional smoke test fails | Open the link inside LINE and verify the test code. Check actual receipt in the chat even if LINE accepts the request. |

**Ask the owner** how staff should handle pickup for customers who cannot use LINE.
