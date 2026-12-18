# CupQueue

CupQueue is a Thai-language pickup queue for cafés that take orders and payments at the counter. Customers use LINE to get a pickup number, check their order status, and receive a message when their order is ready. They can step away while staff prepare it.

## How it works

1. **Get a pickup number.** Scan the café's QR code, add its LINE Official Account, and tap **รับคิว** to open a dated ticket. Reopening the app shows the same ticket while it is still open.
2. **Order and pay at the counter.** Show the number to staff, who confirm the ticket after payment. The café uses its usual menu, payment process, and order slips.
3. **Wait for the ready message.** Staff start preparation and mark the pickup ready from the dashboard. CupQueue sends a Thai LINE message with the number. The ticket also shows when the order is ready.
4. **Collect the order.** Show the ticket or LINE message at the counter. Staff confirm pickup, and the order leaves the active queue.

## Customer view

The LINE chat is the entry point for claiming a number and receiving pickup messages. The web ticket opens inside LINE and shows the number, issue date, and current status.

<table>
  <tr>
    <th>LINE menu and pickup messages</th>
    <th>Customer web ticket</th>
  </tr>
  <tr>
    <td><img src="docs/image/Mobile.jpg" width="270" alt="Cup Queue test LINE chat showing ready-for-pickup messages and the Get a queue number menu"></td>
    <td><img src="docs/image/customer-ticket.png" width="270" alt="CupQueue customer web ticket showing pickup number 001 and waiting for staff confirmation"></td>
  </tr>
</table>

## Staff view

The signed-in dashboard shows today's tickets awaiting confirmation alongside active orders. Staff can search by pickup number, confirm payment, advance an order, and retry a ready notification when the dashboard offers that action.

![CupQueue staff dashboard showing today's waiting tickets and an active order being prepared](docs/image/staff-dashboard.png)

The two web screenshots use synthetic local tickets. The LINE chat image comes from the café's test Official Account.

## Development

CupQueue uses Next.js, TypeScript, PostgreSQL, LINE LIFF, and the LINE Messaging API. See the [developer guide](docs/DEVELOPER_GUIDE.md) for local setup, configuration, testing, and the project documentation. For a deployed walkthrough, use the [setup and café demo guide](docs/SETUP.md).
