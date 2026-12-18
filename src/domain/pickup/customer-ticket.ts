const PICKUP_STATUSES = [
  "waiting_for_activation",
  "new",
  "preparing",
  "ready",
  "picked_up",
  "expired",
] as const;

export type PickupStatus = (typeof PICKUP_STATUSES)[number];

export type CustomerTicket = {
  pickupId: string;
  issueDate: string;
  pickupNumber: number;
  status: PickupStatus;
};

export function isPickupId(value: string): boolean {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

export function isCustomerTicket(value: unknown): value is CustomerTicket {
  return (
    typeof value === "object" &&
    value !== null &&
    "pickupId" in value &&
    typeof value.pickupId === "string" &&
    isPickupId(value.pickupId) &&
    "issueDate" in value &&
    typeof value.issueDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.issueDate) &&
    Number.isFinite(Date.parse(value.issueDate)) &&
    "pickupNumber" in value &&
    typeof value.pickupNumber === "number" &&
    Number.isInteger(value.pickupNumber) &&
    value.pickupNumber > 0 &&
    value.pickupNumber <= 2147483647 &&
    "status" in value &&
    PICKUP_STATUSES.some((status) => status === value.status)
  );
}
