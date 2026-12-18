import { connection } from "next/server";
import { getLocalCustomerToken } from "../../server/auth/customer-principal";
import { PickupTicket } from "./pickup-ticket";
import { LiffTicket } from "./liff-ticket";

export const metadata = { title: "หมายเลขคิวของคุณ | CupQueue" };

export default async function CustomerPage() {
  await connection();
  const localToken = getLocalCustomerToken();
  return localToken ? (
    <PickupTicket token={localToken} />
  ) : (
    <LiffTicket liffId={process.env.LINE_CUSTOMER_LIFF_ID ?? null} />
  );
}
