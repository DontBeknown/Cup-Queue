# CupQueue setup and café demo

## Try the flow locally

1. Install Node.js 24 and start Docker Desktop. In the repository, run `npm ci` and `npm run dev:local`.
2. Open `http://localhost:3000/customer` in one tab and `http://localhost:3000/staff` in another. Sign in as `cafe` with `cq02-local-test`.
3. Search for the displayed ticket number. Confirm payment with **ยืนยันคิว**, then choose **เริ่มเตรียม**, **พร้อมรับและแจ้ง LINE**, and **รับแล้ว**. Refresh the customer ticket between steps. The local customer is a test identity and the customer ticket reaches **พร้อมรับแล้ว** without a LINE message.
4. To exercise notification outcomes, apply migrations to a fresh, isolated PostgreSQL database, set `CQ_QUEUE_TEST_DATABASE_URL` to its connection string, and run `npm run test:queue`. The test uses a controlled clock and a LINE adapter.

## Deploy to the café's Vercel project

1. Link this checkout to the café's Vercel project using `npx.cmd vercel@latest link`. Confirm its stable Production HTTPS domain. Use that same origin for staff and LIFF.
2. In Neon, select the dedicated demo database and copy its pooled and direct connections. Set these variables in Vercel under **Settings → Environment Variables → Production**. Use the current values if the project already has the database and channels connected.

   | Variable | What to enter |
   | --- | --- |
   | `DATABASE_URL` | Pooled demo Neon connection string |
   | `APP_ORIGIN` | Stable HTTPS origin, for example `https://cup-queue.vercel.app`, with no trailing slash |
   | `STAFF_USERNAME` | Shared café username |
   | `STAFF_PASSWORD` | Unique shared café password |
   | `LINE_LOGIN_CHANNEL_ID` | LINE Login channel ID from **Basic settings** |
   | `LINE_CUSTOMER_LIFF_ID` | LIFF ID for the customer ticket, created below |
   | `LINE_CHANNEL_ACCESS_TOKEN` | Channel access token for the café Official Account's Messaging API channel |

3. Set `DATABASE_URL` in a private terminal session to the **direct** connection for that same Neon database. From the repository, run `npm run db:migrate` and confirm that all pending migrations, including `1765843200002_ready-notifications.sql`, finish successfully. Clear the terminal session's variable afterward. In PowerShell, run `Remove-Item Env:DATABASE_URL` when finished.
4. Once the environment variables are set, run `npx.cmd vercel@latest deploy --prod`. Check that `/api/health` returns HTTP 200 and `{"status":"ok"}`. Open `/staff` on the café device and sign in with the configured credentials.

See the [developer guide's Vercel and Neon walkthrough](DEVELOPER_GUIDE.md#deploy-the-café-demo).

## Connect the Official Account

1. In the LINE Developers Console, select the café's LINE Login channel. Confirm that the Messaging API channel for the Official Account is under the same provider. If the LINE Login channel is in development, grant both test accounts access to the channel.
2. In the LINE Login channel's **LIFF** tab, add a customer ticket app. Set **Endpoint URL** to the stable HTTPS origin followed by `/customer`, choose `openid`, and copy its LIFF ID into `LINE_CUSTOMER_LIFF_ID` in Vercel. Redeploy after adding or changing it. The existing `LINE_LIFF_ID` setting is for the optional `/line-smoke` check. [LINE LIFF setup](https://developers.line.biz/en/docs/liff/registering-liff-apps/)
3. In LINE Official Account Manager, set the **รับคิว** rich-menu action to open `https://liff.line.me/<LINE_CUSTOMER_LIFF_ID>`. Make the menu visible to the test phones. Use the Official Account's add-friend QR for the café sign. On the test phones, scan the QR, add the account and open the rich menu in the LINE chat.

## Run the live acceptance checks

- On two LINE accounts, tap **รับคิว** and verify that each gets its own dated number. Reopen before and after activation and verify that each account keeps its own ticket. Use the [HTTP contract](ARCHITECHTURE.md#http-routes) to verify that a valid credential from either account gets HTTP 404 for the other account's pickup UUID.
- On the staff device, select the dated ticket in **รอยืนยันวันนี้**. Activate after simulated payment, start preparing, then mark it Ready. Before handover, repeat the authenticated `PATCH /api/staff/pickups/{pickupId}` with `{"action":"mark_ready"}` and expect `already_applied`. Verify that the ordering account gets one Thai notice with the matching number and the second account's chat receives no notice for that order. [HTTP checks](TEST.md#http-contract-checklist)
- Verify that the customer's ticket can display **พร้อมรับแล้ว** before a chat notice arrives. Confirm handover and check that the row leaves the active queue and the same ticket shows **รับสินค้าเรียบร้อยแล้ว**. The customer can then tap **รับคิวใหม่**.
- Check the staff flow by touch and keyboard at 375 px portrait, phone landscape, portrait tablet, and desktop at 200% zoom. Verify visible focus, Thai wrapping, activation from the waiting list, session expiry recovery, and focus after handover.
- Record the deployment, migration version, device or browser, and outcomes in the [test handoff](TEST.md). Keep credentials, LINE user IDs and retry keys out of shared evidence. Use the [demo acceptance criteria](REQUIREMENT.md#how-to-tell-the-demo-works) to sign off CQ-07.
