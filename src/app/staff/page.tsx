import { cookies } from "next/headers";
import {
  STAFF_SESSION_COOKIE,
  verifyStaff,
} from "../../server/auth/staff-session";
import {
  pickupQueue,
  StaffAuthorizationError,
} from "../../server/queue/pickup-queue";
import { StaffDashboard } from "./staff-dashboard";
import { StaffSignInForm, StaffSignOutButton } from "./staff-session-controls";
import styles from "./staff.module.css";

export const metadata = { title: "พนักงาน | CupQueue" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string }>;
}) {
  const token = (await cookies()).get(STAFF_SESSION_COOKIE)?.value;
  const staff = await verifyStaff(token).catch(() => {
    console.error("The staff session could not be verified.");
    return null;
  });

  const initialPickups = staff
    ? await pickupQueue.listOpenPickups(staff).catch((error: unknown) => {
        if (error instanceof StaffAuthorizationError) return null;
        console.error("The staff queue could not be loaded.");
        return undefined;
      })
    : null;

  if (initialPickups === null) {
    const { expired } = await searchParams;
    return (
      <main className={styles.signIn}>
        <section className={styles.card} aria-labelledby="staff-sign-in">
          <h1 id="staff-sign-in">เข้าสู่ระบบพนักงาน</h1>
          {(expired === "1" || staff) && <p>กรุณาเข้าสู่ระบบอีกครั้ง</p>}
          <StaffSignInForm />
        </section>
      </main>
    );
  }

  return (
    <main className={styles.staffArea}>
      <header className={styles.header}>
        <h1>จัดการคิว</h1>
        <StaffSignOutButton />
      </header>
      <StaffDashboard initialPickups={initialPickups} />
    </main>
  );
}
