import styles from "./ticket.module.css";

export default function TicketLoading() {
  return (
    <main className={styles.page}>
      <article className={styles.ticket} aria-busy="true">
        <header className={styles.numberArea}>
          <p className={styles.brand}>CupQueue</p>
          <h1>หมายเลขคิวของคุณ</h1>
          <span className={styles.numberPlaceholder} aria-hidden="true" />
          <span className={styles.datePlaceholder} aria-hidden="true" />
        </header>
        <div className={styles.status} role="status">
          <p>กำลังตรวจสอบคิว…</p>
        </div>
        <div className={styles.feedback} aria-hidden="true">
          <span className={styles.buttonPlaceholder} />
        </div>
      </article>
    </main>
  );
}
