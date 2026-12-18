import { isPickupId } from "../../../../../domain/pickup/customer-ticket";
import { pickupQueue } from "../../../../../server/queue/pickup-queue";
import {
  readCustomerPrincipal,
  respondWithCustomerAuthError,
  respondWithCustomerError,
  respondWithCustomerFailure,
  respondWithCustomerJson,
} from "../../customer-request";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ pickupId: string }> },
) {
  try {
    const auth = await readCustomerPrincipal(request);
    if (auth.status !== "verified")
      return respondWithCustomerAuthError(auth.status);
    const { pickupId } = await params;
    if (!isPickupId(pickupId) || new URL(request.url).search) {
      return respondWithCustomerError(400, "invalid_request");
    }

    const ticket = await pickupQueue.getOwnedTicket(auth.customer, pickupId);
    return ticket
      ? respondWithCustomerJson({ ticket }, 200)
      : respondWithCustomerError(404, "pickup_not_found");
  } catch (error) {
    return respondWithCustomerFailure(error);
  }
}
