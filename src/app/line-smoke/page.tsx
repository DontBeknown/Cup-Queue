import { notFound } from "next/navigation";
import { LineSmokeForm } from "./line-smoke-form";

export const dynamic = "force-dynamic";

export default function LineSmokePage() {
  const liffId = process.env.LINE_LIFF_ID;
  if (!liffId || !process.env.LINE_SMOKE_CODE) {
    notFound();
  }

  return (
    <main>
      <h1>ทดสอบการแจ้งเตือน LINE</h1>
      <LineSmokeForm liffId={liffId} />
    </main>
  );
}
