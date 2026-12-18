import type { NextRequest } from "next/server";
import { parsePickupNumber } from "../../../../domain/pickup/staff-pickup";
import { pickupQueue } from "../../../../server/queue/pickup-queue";
import { staffError, staffJson, withStaff } from "./staff-request";

export function GET(request: NextRequest) {
  return withStaff(request, async (staff) => {
    const params = [...request.nextUrl.searchParams];
    if (!params.length)
      return staffJson({ pickups: await pickupQueue.listActivePickups(staff) });
    const [[key, value]] = params;
    const number = parsePickupNumber(value);
    if (params.length !== 1 || key !== "number" || number === null) {
      return staffError(400, "invalid_request");
    }
    return staffJson({ pickups: await pickupQueue.findPickups(staff, number) });
  });
}
