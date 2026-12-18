# LINE café pickup queue

Customers order and pay at the café counter as usual. CupQueue gives them a pickup number and sends a LINE message when their order is ready, so they can wait away from the counter.

## First version

- One café, one pickup counter, and one shared staff screen.
- The customer app, staff screen, and LINE pickup message use Thai. The demo sends real LINE messages to test customers.
- The café handles menu choices, prices, and payment at the counter. Staff use their usual order slips for items and customizations. CupQueue handles pickup numbers, queue status, and ready notifications.

## How pickup works

1. **Get a number.** The customer scans the café’s QR code, adds the café’s LINE Official Account, and taps **รับคิว** (Get a queue number). The customer app opens inside LINE and shows a pickup number, such as **#024**. The number is waiting for staff to activate it.
2. **Order at the counter.** The customer shows their number while ordering and pays the café as usual. Staff find that number on the staff screen and activate it. It now appears in the active pickup queue.
3. **Wait for the ready message.** The customer can reopen the app to see the same number and its current status. When staff mark the order ready, CupQueue sends **“ออเดอร์ #024 พร้อมรับที่เคาน์เตอร์แล้ว”** to the LINE customer who requested the number.
4. **Pick up.** The customer shows the number from the app or the LINE message. Staff hand over the order and mark the number picked up. It disappears from the active queue. If the LINE message does not arrive, the app still shows when the order is ready.

## Staff screen

- Sign in with the shared café staff login. Queue details and staff controls require sign-in.
- See today's waiting numbers in issue order and activate a dated ticket once the customer has ordered and paid at the counter. Each number moves into the active queue once.
- See each active pickup number and its status. Move it through **ออเดอร์ใหม่ → กำลังเตรียม → พร้อมรับ → รับแล้ว** (New → Preparing → Ready → Picked up).
- Mark an order ready to send one pickup message. Repeating the action does not send another message.

## How the parts work together

| Part | What it does |
| --- | --- |
| LINE Official Account | Gives customers a way to open CupQueue and sends the pickup message. |
| Customer web app inside LINE | Issues the pickup number and shows its current status. |
| CupQueue backend | Connects each number to the customer who requested it, saves the queue status, and sends the pickup message. |
| Staff dashboard | Shows today's waiting numbers and all active pickups so baristas can activate numbers and update pickup status directly. |

Set up the customer app and the Official Account’s Messaging API under the same LINE provider so CupQueue can match a pickup number to the correct LINE customer.

## How to tell the demo works

| Try this | Expected result |
| --- | --- |
| Scan the café’s QR code, add the LINE account, and tap **รับคิว**. | The customer app opens inside LINE, displays a pickup number, and shows in Thai that it is waiting for staff to activate it. |
| Reopen the app before the number is activated. | The customer sees the same number. It is still outside the active queue. |
| Open the staff screen while signed out, then use the shared staff login. | The signed-out view asks for sign-in. The staff queue and controls open after sign-in. |
| Take an order at the counter and activate its number twice. | The number appears once in the active queue as **New**. |
| Mark the number **Preparing**, then **Ready**, and repeat the Ready action. | The app shows the current status. Only the customer who requested the number receives a single Thai pickup message with the same number. |
| Check the app when the LINE message cannot be received. | The customer can still see that the order is ready and show the number at the counter. |
| Mark the number **Picked up** after handing over the order. | It disappears from the active queue. |
