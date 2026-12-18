"use client";

import { useState, type FormEvent } from "react";
import { BusyLabel } from "../../components/busy-label";
import styles from "./staff.module.css";

export function StaffSignInForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const password = form.elements.namedItem("password");
    setIsSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/staff/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: data.get("username"),
          password: data.get("password"),
        }),
      });
      if (response.status === 204) {
        window.location.replace("/staff");
        return;
      }
      if (response.status === 401) {
        if (password instanceof HTMLInputElement) {
          password.value = "";
          password.focus();
        }
        setError("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง");
      } else if (response.status === 429) {
        setError("ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง");
      } else {
        setError("เข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง");
      }
    } catch {
      setError("เข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง");
    }
    setIsSubmitting(false);
  }

  return (
    <form className={styles.form} method="post" onSubmit={signIn}>
      <label htmlFor="staff-username">ชื่อผู้ใช้</label>
      <input
        id="staff-username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
      />
      <label htmlFor="staff-password">รหัสผ่าน</label>
      <input
        id="staff-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
      <button
        className={styles.primary}
        disabled={isSubmitting}
        aria-busy={isSubmitting}
      >
        <BusyLabel busy={isSubmitting} pending="กำลังเข้าสู่ระบบ…">
          เข้าสู่ระบบ
        </BusyLabel>
      </button>
      <p className={styles.feedback} role="alert">
        {error}
      </p>
    </form>
  );
}

export function StaffSignOutButton() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setIsSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/staff/session", { method: "DELETE" });
      if (response.status === 204) {
        window.location.replace("/staff");
        return;
      }
    } catch {
      // Keep the sign-out control available if the request was interrupted.
    }
    setError("ออกจากระบบไม่ได้ กรุณาลองอีกครั้ง");
    setIsSubmitting(false);
  }

  return (
    <div className={styles.signOut}>
      <button
        type="button"
        className={styles.secondary}
        onClick={signOut}
        disabled={isSubmitting}
        aria-busy={isSubmitting}
      >
        <BusyLabel busy={isSubmitting} pending="กำลังออกจากระบบ…">
          ออกจากระบบ
        </BusyLabel>
      </button>
      <p className={styles.feedback} role="alert">
        {error}
      </p>
    </div>
  );
}
