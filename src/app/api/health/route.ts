import { getDatabasePool } from "../../../server/db/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

export async function GET(): Promise<Response> {
  try {
    await getDatabasePool().query("SELECT 1");
    return Response.json({ status: "ok" }, { headers: HEADERS });
  } catch {
    return Response.json(
      { status: "unavailable" },
      { status: 503, headers: HEADERS },
    );
  }
}
