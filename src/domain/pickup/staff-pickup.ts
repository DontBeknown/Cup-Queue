import { isCustomerTicket, type CustomerTicket } from "./customer-ticket.ts";

const ACTIONS = {
  activate: { from: "waiting_for_activation", to: "new" },
  start_preparing: { from: "new", to: "preparing" },
  mark_ready: { from: "preparing", to: "ready" },
  confirm_pickup: { from: "ready", to: "picked_up" },
} as const;

export type PickupAction = keyof typeof ACTIONS;
export function isPickupAction(value: unknown): value is PickupAction {
  return typeof value === "string" && Object.hasOwn(ACTIONS, value);
}

type DatedStatus = Pick<CustomerTicket, "status" | "issueDate">;

export function getNextAction(
  row: DatedStatus,
  cafeDate: string,
): PickupAction | null {
  if (row.status === "waiting_for_activation" && row.issueDate !== cafeDate)
    return null;
  return (
    (Object.keys(ACTIONS) as PickupAction[]).find(
      (action) => ACTIONS[action].from === row.status,
    ) ?? null
  );
}

export function evaluateAction(
  row: DatedStatus,
  action: PickupAction,
  cafeDate: string,
) {
  const { to } = ACTIONS[action];
  if (row.status === to) return { outcome: "already_applied" } as const;
  if (getNextAction(row, cafeDate) !== action)
    return { outcome: "transition_conflict" } as const;
  return { outcome: "applied", status: to } as const;
}

const NOTIFICATION_STATES = [
  "pending",
  "sending",
  "retryable",
  "unknown",
  "accepted",
  "failed",
  "retry_window_closed",
] as const;
export type NotificationState = (typeof NOTIFICATION_STATES)[number];
export type StaffPickup = CustomerTicket & {
  activatedAt: string | null;
  nextAction: PickupAction | null;
  notification: { state: NotificationState; canRetry: boolean } | null;
};

export function isStaffPickup(value: unknown): value is StaffPickup {
  if (
    !isCustomerTicket(value) ||
    !("activatedAt" in value) ||
    !(
      value.activatedAt === null ||
      (typeof value.activatedAt === "string" &&
        Number.isFinite(Date.parse(value.activatedAt)))
    ) ||
    !("nextAction" in value) ||
    !(value.nextAction === null || isPickupAction(value.nextAction)) ||
    !("notification" in value)
  )
    return false;

  const notification = value.notification;
  return (
    notification === null ||
    (typeof notification === "object" &&
      notification !== null &&
      "state" in notification &&
      NOTIFICATION_STATES.some((state) => state === notification.state) &&
      "canRetry" in notification &&
      typeof notification.canRetry === "boolean")
  );
}

export function parsePickupNumber(value: string) {
  const match = /^#?([0-9]+)$/.exec(value.trim());
  const number = Number(match?.[1]);
  return Number.isInteger(number) && number > 0 && number <= 2147483647
    ? number
    : null;
}

export function formatPickupNumber(number: number) {
  return `#${String(number).padStart(3, "0")}`;
}
