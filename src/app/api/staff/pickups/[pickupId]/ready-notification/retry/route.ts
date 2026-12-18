import type { NextRequest } from "next/server";
import { isPickupId } from "../../../../../../../domain/pickup/customer-ticket";
import { pickupQueue } from "../../../../../../../server/queue/pickup-queue";
import { staffError, staffJson, withStaff } from "../../../staff-request";

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ pickupId: string }> },
) {
  return withStaff(request, async (staff) => {
    const { pickupId } = await params;
    if (!isPickupId(pickupId) || request.nextUrl.search)
      return staffError(400, "invalid_request");
    const reader = request.body?.getReader();
    if (reader && !(await reader.read()).done) {
      await reader.cancel();
      return staffError(400, "invalid_request");
    }

    const result = await pickupQueue.retryReadyNotification(staff, pickupId);
    if (!result) return staffError(404, "pickup_not_found");
    const { pickup, conflict } = result;
    return conflict
      ? staffJson({ error: { code: conflict }, pickup }, 409)
      : staffJson({ pickup });
  });
}
