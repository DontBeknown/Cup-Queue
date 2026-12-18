import styles from "./motion.module.css";

export function BusyLabel({
  busy,
  pending,
  children,
}: {
  busy: boolean;
  pending: string;
  children: string;
}) {
  return (
    <span className={styles.label}>
      <span aria-hidden={busy}>{children}</span>
      <span aria-hidden={!busy}>
        {busy && <span className={styles.spinner} />}
        {pending}
      </span>
    </span>
  );
}
