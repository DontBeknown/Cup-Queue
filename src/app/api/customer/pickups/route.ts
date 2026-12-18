import { pickupQueue } from "../../../../server/queue/pickup-queue";
import {
  readCustomerPrincipal,
  respondWithCustomerAuthError,
  respondWithCustomerError,
  respondWithCustomerFailure,
  respondWithCustomerJson,
} from "../customer-request";

export async function POST(request: Request) {
  try {
    const auth = await readCustomerPrincipal(request);
    if (auth.status !== "verified")
      return respondWithCustomerAuthError(auth.status);
    if (new URL(request.url).search)
      return respondWithCustomerError(400, "invalid_request");

    const reader = request.body?.getReader();
    if (reader && !(await reader.read()).done) {
      await reader.cancel();
      return respondWithCustomerError(400, "invalid_request");
    }

    const { ticket, isCreated } = await pickupQueue.claimOrReopen(
      auth.customer,
    );
    if (isCreated) {
      return respondWithCustomerJson(
        { ticket },
        201,
        `/api/customer/pickups/${ticket.pickupId}`,
      );
    }
    return respondWithCustomerJson({ ticket }, 200);
  } catch (error) {
    return respondWithCustomerFailure(error);
  }
}
