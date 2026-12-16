import { cookies } from "next/headers";
import {
  STAFF_SESSION_COOKIE,
  verifyStaff,
} from "../../server/auth/staff-session";
import { StaffSignInForm, StaffSignOutButton } from "./staff-session-controls";
import styles from "./staff.module.css";

export const metadata = { title: "พนักงาน | CupQueue" };

export default async function StaffPage() {
  const token = (await cookies()).get(STAFF_SESSION_COOKIE)?.value;
  const staff = await verifyStaff(token).catch(() => {
    console.error("The staff session could not be verified.");
    return null;
  });

  if (!staff) {
    return (
      <main className={styles.signIn}>
        <section className={styles.card} aria-labelledby="staff-sign-in">
          <h1 id="staff-sign-in">เข้าสู่ระบบพนักงาน</h1>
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
    </main>
  );
}
