import type { NextRequest } from "next/server";
import { isPickupId } from "../../../../../domain/pickup/customer-ticket";
import { isPickupAction } from "../../../../../domain/pickup/staff-pickup";
import { pickupQueue } from "../../../../../server/queue/pickup-queue";
import { staffError, staffJson, withStaff } from "../staff-request";

type Context = { params: Promise<{ pickupId: string }> };

export function GET(request: NextRequest, { params }: Context) {
  return withStaff(request, async (staff) => {
    const { pickupId } = await params;
    if (!isPickupId(pickupId) || request.nextUrl.search)
      return staffError(400, "invalid_request");
    const pickup = await pickupQueue.getPickup(staff, pickupId);
    return pickup ? staffJson({ pickup }) : staffError(404, "pickup_not_found");
  });
}

export function PATCH(request: NextRequest, { params }: Context) {
  return withStaff(request, async (staff) => {
    const { pickupId } = await params;
    if (!isPickupId(pickupId) || request.nextUrl.search)
      return staffError(400, "invalid_request");
    const mediaType = request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (mediaType !== "application/json")
      return staffError(415, "unsupported_media_type");

    const body: unknown = await request.json().catch(() => null);
    if (
      typeof body !== "object" ||
      body === null ||
      !("action" in body) ||
      !isPickupAction(body.action) ||
      Object.keys(body).length !== 1
    ) {
      return staffError(400, "invalid_request");
    }

    const result = await pickupQueue.applyPickupAction(
      staff,
      pickupId,
      body.action,
    );
    if (!result) return staffError(404, "pickup_not_found");
    return result.outcome === "transition_conflict"
      ? staffJson(
          { error: { code: result.outcome }, pickup: result.pickup },
          409,
        )
      : staffJson(result);
  });
}
