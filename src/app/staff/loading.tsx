import styles from "./staff.module.css";
export default function StaffLoading() {
  return (
    <main className={styles.staffArea}>
      <header className={styles.header}>
        <p role="status">กำลังโหลดข้อมูลพนักงาน…</p>
      </header>
      <div className={styles.dashboardFeedback} />
      <div className={styles.dashboard} aria-hidden="true">
        <div className={styles.panel}>
          <span className={styles.headingPlaceholder} />
          <span className={styles.rowPlaceholder} />
        </div>
        <div className={styles.panel}>
          <span className={styles.headingPlaceholder} />
          <span className={styles.rowPlaceholder} />
          <span className={styles.rowPlaceholder} />
        </div>
      </div>
    </main>
  );
}
