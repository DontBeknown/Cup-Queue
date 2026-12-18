import type { CustomerTicket } from "./customer-ticket.ts";

export function shouldExpirePickup(
  pickup: Pick<CustomerTicket, "issueDate" | "status">,
  cafeDate: string,
): boolean {
  return (
    pickup.status === "waiting_for_activation" && pickup.issueDate < cafeDate
  );
}
