# CupQueue UI design

Customers should be able to hold up their phone and show a barista their number in one glance. Baristas should be able to find that same number and see the next action, even during a rush.

This proposal follows the [pickup requirements](REQUIREMENT.md) and [implementation tickets](IMPLEMENTATION.md). The sketches use **#024** for one visit. Brackets indicate a button. All customer and staff copy is in Thai.

## Customer ticket inside LINE

The customer scans the café QR code, adds the Official Account and taps **รับคิว**. Open directly to their ticket. Retrieve their existing open number first. On a new visit, issue one number even if they tap twice.

| Before ordering | When ready |
| :---: | :---: |
| CupQueue | CupQueue |
| หมายเลขคิวของคุณ | หมายเลขคิวของคุณ |
| **#024** | **#024** |
| 15 ธ.ค. 2569 | 15 ธ.ค. 2569 |
| **รอพนักงานยืนยัน** | **พร้อมรับแล้ว** |
| แสดงหมายเลขนี้เมื่อสั่งที่เคาน์เตอร์ | แสดงหมายเลขนี้เพื่อรับออเดอร์ที่เคาน์เตอร์ |

Use a single white ticket on warm cream. Center the number in the upper half with its issue date directly below. A dashed line separates it from a full-width status band. Keep the number still when the status changes. At Ready, turn the band green and pair a checkmark with the pickup instruction.

The customer can leave LINE and reopen the same ticket. They can show either the ticket or this message at pickup.

> ออเดอร์ #024 พร้อมรับที่เคาน์เตอร์แล้ว

### What changes on the ticket

| Stage | Status heading | Next step shown to the customer |
| --- | --- | --- |
| Waiting for activation | รอพนักงานยืนยัน | แสดงหมายเลขนี้เมื่อสั่งที่เคาน์เตอร์ |
| New | รับออเดอร์แล้ว | รอข้อความทาง LINE เมื่อออเดอร์พร้อมรับ |
| Preparing | กำลังเตรียมออเดอร์ | กลับมาดูสถานะที่หน้านี้ได้ |
| Ready | พร้อมรับแล้ว | แสดงหมายเลขนี้เพื่อรับออเดอร์ที่เคาน์เตอร์ |
| Picked up | รับสินค้าเรียบร้อยแล้ว | ขอบคุณที่ใช้บริการ · [รับคิวใหม่] |
| Expired | คิวหมดอายุแล้ว | กรุณารับคิวใหม่ก่อนสั่งที่เคาน์เตอร์ · [รับคิวใหม่] |

For the two closed states, reduce the previous number to a small dated reference and make the outcome the heading. A customer still viewing the page can tap **รับคิวใหม่** to start again. Refreshing the status alone never creates another number.

**Midnight in Thailand.** An unconfirmed ticket expires. An activated ticket stays open until handover. Show its original date even when the counter has restarted at **#001**. Each LINE account can have one open number.

## Staff sign-in

Center a form up to 400 px wide. Stack **เข้าสู่ระบบพนักงาน**, the visible labels **ชื่อผู้ใช้** and **รหัสผ่าน**, and a full-width **เข้าสู่ระบบ** button. Support password managers, paste and Enter. Show **ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง** beside the form on failure. Keep the username. Show queue data only after sign-in.

## Staff dashboard

Place **จัดการคิว** at the top left and **ออกจากระบบ** at the top right. On a landscape tablet or desktop, give the left third to finding a ticket and the remaining space to active orders. Keep the two areas visually distinct so an unconfirmed ticket cannot look like work already in progress.

### Left side · ยืนยันคิว

| หมายเลขคิว | การดำเนินการ |
| --- | --- |
| 024 | [ค้นหา] |
| **#024** · 15 ธ.ค. 2569 | รอยืนยัน |
| ยืนยันหลังลูกค้าชำระเงินแล้ว | **[ยืนยันคิว #024]** |

Use a numeric keyboard. Accept **24**, **024** or **#024** and display the same match. Enter runs the search. Staff check the date and activate with a separate tap after payment at the counter. On success, clear the field, return focus to it and announce **เพิ่มคิว #024 แล้ว**.

If the number is already active, highlight its row. If the search has no match, show **ไม่พบคิวนี้ กรุณาตรวจสอบหมายเลข**. If two dates match, show both with their dates and statuses. Offer activation only for today's waiting ticket.

### Right side · คิวที่กำลังดำเนินการ

Keep rows in activation order, oldest first. Align numbers at the left and next actions at the right. Each row has one primary action. These examples show three different orders after staff activate #024.

| หมายเลขคิว | สถานะ | การแจ้งเตือน | ขั้นตอนถัดไป |
| --- | --- | --- | --- |
| **#022** · 15 ธ.ค. | พร้อมรับ | ส่งไม่สำเร็จ [ลองส่งอีกครั้ง] | [รับแล้ว] |
| **#023** · 15 ธ.ค. | กำลังเตรียม | — | [พร้อมรับและแจ้ง LINE] |
| **#024** · 15 ธ.ค. | ออเดอร์ใหม่ | — | [เริ่มเตรียม] |

- **Preparing.** Update the row in place. The primary button names the action that will send the message. Keep row positions stable during refresh.
- **Ready.** Show **พร้อมรับ** as soon as the server saves it. Show **กำลังส่ง…** while sending. On acceptance, show **LINE รับคำขอแล้ว**. The customer can collect the order even if the message fails.
- **Retry.** Use an outlined secondary button beside the affected message. After a timeout, show **ยังยืนยันการส่งไม่ได้**. Staff can retry the same message within the agreed 24-hour window. Lock the button during the request. Remove it after acceptance, pickup or expiry of the retry window. For an unresolved send outside that window, show **ส่งซ้ำไม่ได้ กรุณาแจ้งลูกค้าที่เคาน์เตอร์**.
- **Picked up.** After handover, staff tap **รับแล้ว**. Remove the confirmed row, announce **ส่งมอบคิว #022 แล้ว** and place keyboard focus on the next row or the queue heading. An empty queue reads **ยังไม่มีออเดอร์ในคิว**. Keep search available.

## Loading, errors and recovery

| Situation | What appears | Recovery |
| --- | --- | --- |
| Opening a ticket | กำลังตรวจสอบคิว… | Reserve the number area until the server responds. |
| LINE identity unavailable | ยืนยันบัญชี LINE ไม่สำเร็จ | Offer **ลองอีกครั้ง** and explain **เปิดจากปุ่มรับคิวในแชตร้าน**. |
| Status refresh fails | อัปเดตสถานะไม่ได้ · ข้อมูลล่าสุด 14:32 น. | Keep the last confirmed number and status visible. Offer **ลองอีกครั้ง**. |
| Staff action times out | ยังยืนยันสถานะไม่ได้ | Fetch the saved state before enabling another action. Keep the row visible until confirmed. |
| Staff session ends | กรุณาเข้าสู่ระบบอีกครั้ง | Hide queue data, return to sign-in and reload the queue after authentication. |

Refresh visible screens automatically and check again when the user returns. Preserve scroll position and the search field. During a save, disable only the affected action and show **กำลังบันทึก…**. Reserve space for feedback so a second control cannot slide under the user's finger.

## Visual system

Use Noto Sans Thai with a system sans-serif fallback. Use regular body text, medium labels and bold numbers. Keep Thai letter spacing natural and allow enough line height for vowels and tone marks. Use equal-width digits for queue numbers.

| Element | Proposed size and placement |
| --- | --- |
| Customer ticket | Up to 440 px wide, 16 px outer margins on phones, 24 px inner padding, 16 px corners |
| Customer number | 72–104 px bold, scaled to fit the full number in one line |
| Staff number | 28 px bold, issue date directly beneath it on narrow rows |
| Status heading | 24 px bold with 36 px line height |
| Body and inputs | 16 px with 26 px line height. Dates and secondary text use 14 px with 22 px line height. |
| Controls | Minimum 48 × 48 CSS px, 8 px gaps, 10 px corners. Use a solid primary button and outlined secondary actions. |

### Color pairs

| Use | Foreground | Background | Contrast |
| --- | --- | --- | ---: |
| Main text on cream | `#34251D` | `#FFF9F0` | 14.04:1 |
| Date on white | `#665749` | `#FFFFFF` | 6.94:1 |
| Primary action | `#FFFFFF` | `#92400E` | 7.09:1 |
| Waiting | `#78500C` | `#FEF3C7` | 6.39:1 |
| New and preparing | `#34251D` | `#FFF9F0` | 14.04:1 |
| Ready | `#15543A` | `#DDF5E6` | 7.74:1 |
| Error | `#A12222` | `#FFF1EE` | 6.89:1 |

### Responsive behavior and accessibility

- At 1024 px and wider, use two staff columns with a 24 px gutter. Below 1024 px, stack search above the queue. Below 768 px, group each order vertically with its status, notification and full-width primary action. Allow Thai labels to wrap.
- Use a 3 px blue focus ring (`#2158A6`) with a 2 px white gap. Keep keyboard order aligned with reading order. Include the number and issue date in each row action’s accessible name.
- Set the page language to Thai. Use one polite status region for changes such as **คิว #024 พร้อมรับแล้ว**. Announce each change once and keep focus where the user is working. Pair every status color with text.
- Give immediate press feedback. Fade status changes over 150 ms and skip the fade when reduced motion is enabled. Keep the number visible throughout.

## Review checks for implementation

- [ ] **CQ-03 and CQ-05** — On a 375 px phone in LINE, reopen #024 before and after activation. Check that the number stays the same and the Ready screen works without a LINE message.
- [ ] **CQ-02A and CQ-04** — Cross midnight with one waiting and one active ticket. Verify the waiting ticket expires and staff can distinguish two dates with the same number.
- [ ] **CQ-04** — Complete sign-in, lookup, activation and pickup by keyboard and by touch. Try an empty queue, a missing number and repeated activation.
- [ ] **CQ-06 and CQ-06A** — Simulate a timeout, double-tap retry and verify one pickup notice. Check that pickup stays available throughout.
- [ ] **CQ-07** — Check phone landscape, portrait tablet and desktop at 200% zoom. Confirm Thai text wraps without clipping, focus stays visible and status changes are announced once.
