"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isCustomerTicket,
  type CustomerTicket,
} from "../../domain/pickup/customer-ticket";
import { BusyLabel } from "../../components/busy-label";
import TicketLoading from "./loading";
import styles from "./ticket.module.css";

const PICKUPS_URL = "/api/customer/pickups";
const REFRESH_INTERVAL_MS = 15_000;
const REQUEST_TIMEOUT_MS = 8_000;
const THAI_DATE_FORMAT = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeZone: "Asia/Bangkok",
});
const THAI_TIME_FORMAT = new Intl.DateTimeFormat("th-TH", {
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});
const TICKET_COPY = {
  waiting_for_activation: ["รอพนักงานยืนยัน", "แสดงหมายเลขนี้เมื่อสั่งที่เคาน์เตอร์"],
  new: ["รับออเดอร์แล้ว", "รอข้อความทาง LINE เมื่อออเดอร์พร้อมรับ"],
  preparing: ["กำลังเตรียมออเดอร์", "กลับมาดูสถานะที่หน้านี้ได้"],
  ready: ["พร้อมรับแล้ว", "แสดงหมายเลขนี้เพื่อรับออเดอร์ที่เคาน์เตอร์"],
  picked_up: ["รับสินค้าเรียบร้อยแล้ว", "ขอบคุณที่ใช้บริการ"],
  expired: ["คิวหมดอายุแล้ว", "กรุณารับคิวใหม่ก่อนสั่งที่เคาน์เตอร์"],
} satisfies Record<CustomerTicket["status"], [string, string]>;

export function PickupTicket({
  token,
  isInitializing = false,
}: {
  token: string | null;
  isInitializing?: boolean;
}) {
  const [ticket, setTicket] = useState<CustomerTicket | null>(null);
  const [confirmedAt, setConfirmedAt] = useState<Date | null>(null);
  const [error, setError] = useState<"identity" | "claim" | "refresh" | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<
    "claim" | "refresh" | "reload" | null
  >(null);
  const isLoading = pendingAction !== null;
  const currentTicket = useRef<CustomerTicket | null>(null);
  const pending = useRef<AbortController | null>(null);

  const loadTicket = useCallback(
    async (operation: "claim" | "refresh") => {
      if (pending.current || !token) return;

      const currentId = currentTicket.current?.pickupId;
      if (operation === "refresh" && !currentId) return;
      const controller = new AbortController();
      pending.current = controller;
      const timeout = window.setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS,
      );
      setPendingAction(operation);
      try {
        const response = await fetch(
          operation === "refresh" ? `${PICKUPS_URL}/${currentId}` : PICKUPS_URL,
          {
            method: operation === "refresh" ? "GET" : "POST",
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (pending.current !== controller) return;
        if (response.status === 401) {
          setError("identity");
          return;
        }
        if (!response.ok) throw new Error("Pickup request failed");

        const data: unknown = await response.json();
        if (pending.current !== controller) return;
        if (
          typeof data !== "object" ||
          data === null ||
          !("ticket" in data) ||
          !isCustomerTicket(data.ticket) ||
          (operation === "refresh" && data.ticket.pickupId !== currentId)
        ) {
          throw new Error("Invalid pickup response");
        }

        currentTicket.current = data.ticket;
        setTicket(data.ticket);
        setConfirmedAt(new Date());
        setError(null);
      } catch {
        if (pending.current === controller) setError(operation);
      } finally {
        window.clearTimeout(timeout);
        if (pending.current === controller) {
          pending.current = null;
          setPendingAction(null);
        }
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return;
    const open = window.setTimeout(() => void loadTicket("claim"), 0);
    function refreshVisibleTicket() {
      if (
        currentTicket.current &&
        currentTicket.current.status !== "expired" &&
        currentTicket.current.status !== "picked_up" &&
        document.visibilityState === "visible"
      ) {
        void loadTicket("refresh");
      }
    }
    const interval = window.setInterval(
      refreshVisibleTicket,
      REFRESH_INTERVAL_MS,
    );
    document.addEventListener("visibilitychange", refreshVisibleTicket);
    window.addEventListener("focus", refreshVisibleTicket);
    return () => {
      window.clearTimeout(open);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisibleTicket);
      window.removeEventListener("focus", refreshVisibleTicket);
      pending.current?.abort();
      pending.current = null;
    };
  }, [loadTicket, token]);

  const hasIdentityError = error === "identity" || (!token && !isInitializing);
  const hasProblem = Boolean(hasIdentityError || error);

  function retryOrRefresh() {
    if (isLoading) return;
    if (token && !hasIdentityError) {
      void loadTicket(ticket ? "refresh" : "claim");
    } else {
      setPendingAction("reload");
      window.location.reload();
    }
  }

  if (!ticket) {
    if (!hasProblem) return <TicketLoading />;

    return (
      <main className={styles.page}>
        <article className={`${styles.ticket} ${styles.openError}`}>
          <p className={styles.brand}>CupQueue</p>
          <div role="alert">
            <h1>{hasIdentityError ? "ยืนยันบัญชี LINE ไม่สำเร็จ" : "เปิดคิวไม่ได้"}</h1>
            <p>
              {hasIdentityError
                ? "เปิดจากปุ่มรับคิวในแชตร้าน"
                : "ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"}
            </p>
          </div>
          <button
            type="button"
            className={`${styles.ticketButton} ${styles.primary}`}
            aria-disabled={isLoading}
            aria-busy={isLoading}
            onClick={retryOrRefresh}
          >
            <BusyLabel busy={isLoading} pending="กำลังตรวจสอบคิว…">
              ลองอีกครั้ง
            </BusyLabel>
          </button>
        </article>
      </main>
    );
  }

  const number = `#${String(ticket.pickupNumber).padStart(3, "0")}`;
  const status = TICKET_COPY[ticket.status];
  const isClosed = ticket.status === "expired" || ticket.status === "picked_up";
  const isUpdating = isLoading && pendingAction !== "claim";
  const failureMessage = error === "claim" ? "รับคิวใหม่ไม่ได้" : "อัปเดตสถานะไม่ได้";

  return (
    <main className={styles.page}>
      <article
        className={styles.ticket}
        data-closed={isClosed}
        aria-labelledby={isClosed ? "ticket-status" : "ticket-title"}
      >
        <header className={styles.numberArea}>
          <p className={styles.brand}>CupQueue</p>
          <h1 id="ticket-title">หมายเลขคิวของคุณ</h1>
          <p
            key={ticket.pickupId}
            className={styles.number}
            data-long={number.length > 6}
          >
            {number}
          </p>
          <time dateTime={ticket.issueDate}>
            {THAI_DATE_FORMAT.format(new Date(ticket.issueDate))}
          </time>
        </header>
        <div
          className={styles.status}
          data-status={ticket.status}
          role="status"
        >
          <div key={ticket.status} className={styles.statusCopy}>
            <h2 id="ticket-status">
              {ticket.status === "ready" && (
                <svg
                  className={styles.check}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    d="m4 12 5 5 11-11"
                    pathLength="1"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              {status[0]}
            </h2>
            <p>{status[1]}</p>
          </div>
        </div>
        <div className={styles.feedback}>
          <div className={styles.message} role="alert">
            {hasProblem && (
              <p>
                {hasIdentityError ? "ยืนยันบัญชี LINE ไม่สำเร็จ" : failureMessage}
                {confirmedAt && (
                  <> · ข้อมูลล่าสุด {THAI_TIME_FORMAT.format(confirmedAt)} น.</>
                )}
                {hasIdentityError && <> · เปิดจากปุ่มรับคิวในแชตร้าน</>}
              </p>
            )}
          </div>
          <div className={styles.actions}>
            {isClosed && !hasIdentityError && (
              <button
                type="button"
                className={`${styles.ticketButton} ${styles.primary}`}
                aria-disabled={isLoading}
                aria-busy={pendingAction === "claim"}
                onClick={() => void loadTicket("claim")}
              >
                <BusyLabel busy={pendingAction === "claim"} pending="กำลังรับคิว…">
                  รับคิวใหม่
                </BusyLabel>
              </button>
            )}
            <button
              type="button"
              className={styles.ticketButton}
              aria-disabled={isLoading}
              aria-busy={isUpdating}
              onClick={retryOrRefresh}
            >
              <BusyLabel busy={isUpdating} pending="กำลังอัปเดต…">
                {hasProblem && (!isClosed || hasIdentityError)
                  ? "ลองอีกครั้ง"
                  : "อัปเดตสถานะ"}
              </BusyLabel>
            </button>
          </div>
        </div>
      </article>
    </main>
  );
}
