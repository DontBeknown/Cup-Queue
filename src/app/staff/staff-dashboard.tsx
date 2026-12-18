"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  formatPickupNumber,
  isStaffPickup,
  parsePickupNumber,
  type NotificationState,
  type PickupAction,
  type StaffPickup,
} from "../../domain/pickup/staff-pickup";
import { BusyLabel } from "../../components/busy-label";
import styles from "./staff.module.css";

const PICKUPS_URL = "/api/staff/pickups";
const STATUS_LABELS = {
  waiting_for_activation: "รอยืนยัน",
  new: "ออเดอร์ใหม่",
  preparing: "กำลังเตรียม",
  ready: "พร้อมรับ",
  picked_up: "รับแล้ว",
  expired: "หมดอายุ",
} satisfies Record<StaffPickup["status"], string>;
const ACTION_LABELS = {
  activate: "ยืนยันคิว",
  start_preparing: "เริ่มเตรียม",
  mark_ready: "พร้อมรับและแจ้ง LINE",
  confirm_pickup: "รับแล้ว",
} satisfies Record<PickupAction, string>;
const NOTIFICATION_LABELS = {
  pending: "รอส่ง",
  sending: "กำลังส่ง…",
  retryable: "ส่งไม่สำเร็จ",
  unknown: "ยังยืนยันการส่งไม่ได้",
  accepted: "LINE รับคำขอแล้ว",
  failed: "ส่งไม่สำเร็จ กรุณาแจ้งลูกค้าที่เคาน์เตอร์",
  retry_window_closed: "ส่งซ้ำไม่ได้ กรุณาแจ้งลูกค้าที่เคาน์เตอร์",
} satisfies Record<NotificationState, string>;
const THAI_DATE = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeZone: "Asia/Bangkok",
});
const REFRESH_INTERVAL_MS = 10_000;
const READY_CHECK_INTERVAL_MS = 500;
const REQUEST_TIMEOUT_MS = 12_000;

type StaffOperation = PickupAction | "retry";

function isWaiting(row: StaffPickup) {
  return row.status === "waiting_for_activation";
}

function comparePickups(a: StaffPickup, b: StaffPickup) {
  if (a.activatedAt === null && b.activatedAt === null) {
    return a.pickupNumber - b.pickupNumber;
  }
  return (
    (a.activatedAt ?? "").localeCompare(b.activatedAt ?? "") ||
    a.pickupId.localeCompare(b.pickupId)
  );
}

function readPickups(data: unknown): StaffPickup[] {
  if (
    typeof data === "object" &&
    data !== null &&
    "pickups" in data &&
    Array.isArray(data.pickups) &&
    data.pickups.every(isStaffPickup)
  )
    return data.pickups;
  throw new Error("Invalid pickup list");
}

function readPickup(data: unknown, pickupId: string): StaffPickup {
  if (
    typeof data === "object" &&
    data !== null &&
    "pickup" in data &&
    isStaffPickup(data.pickup) &&
    data.pickup.pickupId === pickupId
  )
    return data.pickup;
  throw new Error("Invalid pickup");
}

export function StaffDashboard({
  initialPickups,
}: {
  initialPickups: StaffPickup[] | undefined;
}) {
  const [pickups, setPickups] = useState(initialPickups ?? []);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [queueRefreshError, setQueueRefreshError] = useState(!initialPickups);
  const [hasLoadedQueue, setHasLoadedQueue] = useState(Boolean(initialPickups));
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [uncertain, setUncertain] = useState<ReadonlySet<string>>(new Set());

  const queueRows = useRef(pickups);
  const queueVersion = useRef(0);
  const focusAfterSave = useRef<{ pickupId?: string; headingId: string }>(null);
  const refreshInFlight = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [numberQuery, setNumberQuery] = useState("");
  const writes = useRef(new Set<string>());
  const needsRecovery = useRef(new Set<string>());
  const handedOver = useRef(new Set<string>());
  const isSignedOut = useRef(false);
  const invalidateRefresh = useCallback(() => {
    ++queueVersion.current;
  }, []);

  const request = useCallback(async (url: string, options?: RequestInit) => {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: options?.signal
        ? AbortSignal.any([
            options.signal,
            AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          ])
        : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401 && !isSignedOut.current) {
      isSignedOut.current = true;
      setPickups([]);
      window.location.replace("/staff?expired=1");
    }
    return response;
  }, []);

  const storePickups = useCallback((rows: StaffPickup[]) => {
    queueRows.current = rows;
    setPickups(rows);
  }, []);

  const refresh = useCallback(async () => {
    if (
      refreshInFlight.current ||
      isSignedOut.current ||
      document.visibilityState !== "visible"
    )
      return;
    refreshInFlight.current = true;
    setIsRefreshing(true);
    const version = ++queueVersion.current;

    function isCurrent() {
      return !isSignedOut.current && version === queueVersion.current;
    }

    try {
      const response = await request(PICKUPS_URL);
      if (!response.ok) throw new Error("Pickup list failed");
      const rows = readPickups(await response.json());
      if (!isCurrent()) return;
      const savedIds = new Set(rows.map((row) => row.pickupId));
      const unresolved = queueRows.current.filter(
        (row) =>
          needsRecovery.current.has(row.pickupId) &&
          !savedIds.has(row.pickupId),
      );
      storePickups(
        unresolved.length
          ? [...rows, ...unresolved].sort(comparePickups)
          : rows,
      );
      setHasLoadedQueue(true);
      setQueueRefreshError(false);
    } catch {
      if (isCurrent()) setQueueRefreshError(true);
    } finally {
      refreshInFlight.current = false;
      setIsRefreshing(false);
    }
  }, [request, storePickups]);

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(
      () => void refresh(),
      REFRESH_INTERVAL_MS,
    );
    const onReturn = () => void refresh();
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      invalidateRefresh();
    };
  }, [invalidateRefresh, refresh]);

  useLayoutEffect(() => {
    const focus = focusAfterSave.current;
    focusAfterSave.current = null;
    if (!focus || document.activeElement !== document.body) return;
    const row = focus.pickupId
      ? document.getElementById(`pickup-${focus.pickupId}`)
      : null;
    (row ?? document.getElementById(focus.headingId))?.focus();
  }, [pickups]);

  function showSaved(row: StaffPickup) {
    if (row.status === "picked_up") handedOver.current.add(row.pickupId);
    if (handedOver.current.has(row.pickupId) && row.status !== "picked_up")
      return;
    invalidateRefresh();
    const rows = queueRows.current;
    const previous = rows.find((saved) => saved.pickupId === row.pickupId);
    const rowElement = document.getElementById(`pickup-${row.pickupId}`);
    if (previous && rowElement?.contains(document.activeElement)) {
      const next = rows
        .slice(rows.indexOf(previous) + 1)
        .find((saved) => isWaiting(saved) === isWaiting(previous));
      focusAfterSave.current = {
        pickupId: row.nextAction ? row.pickupId : next?.pickupId,
        headingId: isWaiting(previous) ? "waiting-heading" : "active-heading",
      };
    }
    const updated = rows.filter((saved) => saved.pickupId !== row.pickupId);
    if (row.nextAction) updated.push(row);
    storePickups(updated.sort(comparePickups));
  }

  async function recover(row: StaffPickup, operation?: StaffOperation) {
    const pickupId = row.pickupId;
    const key = pickupId + ":recover";
    if (writes.current.has(key)) return;
    writes.current.add(key);
    setPending(new Set(writes.current));
    needsRecovery.current.add(pickupId);
    setUncertain(new Set(needsRecovery.current));
    try {
      const response = await request(`${PICKUPS_URL}/${pickupId}`);
      if (!response.ok) throw new Error("Pickup recovery failed");
      const saved = readPickup(await response.json(), pickupId);
      if (isSignedOut.current) return;
      needsRecovery.current.delete(pickupId);
      setUncertain(new Set(needsRecovery.current));
      showSaved(saved);
      if (operation === "confirm_pickup" && saved.status === "picked_up") {
        announceHandover(saved);
      }
      setActionError("");
    } catch {
      if (!isSignedOut.current) setActionError("ยังยืนยันสถานะไม่ได้");
    } finally {
      writes.current.delete(key);
      setPending(new Set(writes.current));
    }
  }

  function announceHandover(row: StaffPickup) {
    setNotice(`ส่งมอบคิว ${formatPickupNumber(row.pickupNumber)} แล้ว`);
  }

  async function mutate(row: StaffPickup, operation: StaffOperation) {
    const pickupId = row.pickupId;
    const key = `${pickupId}:${operation}`;
    if (writes.current.has(key) || needsRecovery.current.has(pickupId)) return;
    writes.current.add(key);
    setPending(new Set(writes.current));
    setActionError("");
    setNotice("");
    const number = formatPickupNumber(row.pickupNumber);
    const url = `${PICKUPS_URL}/${pickupId}`;
    const readyCheck = new AbortController();
    let readyCheckTimer: number | undefined;
    let isReadyConfirmed = false;

    async function checkReady() {
      if (readyCheck.signal.aborted || isSignedOut.current) return;
      try {
        const response = await request(url, { signal: readyCheck.signal });
        if (response.ok) {
          const saved = readPickup(await response.json(), pickupId);
          if (readyCheck.signal.aborted || isSignedOut.current) return;
          if (saved.status === "ready" || saved.status === "picked_up") {
            isReadyConfirmed = true;
            showSaved(saved);
            if (saved.status === "ready" && !handedOver.current.has(pickupId)) {
              setNotice(`คิว ${number} พร้อมรับแล้ว`);
            }
            return;
          }
        }
      } catch {
        // The update request still owns error reporting and recovery.
      }
      if (!readyCheck.signal.aborted && !isSignedOut.current) {
        readyCheckTimer = window.setTimeout(
          checkReady,
          READY_CHECK_INTERVAL_MS,
        );
      }
    }

    function stopReadyCheck() {
      window.clearTimeout(readyCheckTimer);
      readyCheck.abort();
    }

    if (operation === "mark_ready") {
      readyCheckTimer = window.setTimeout(checkReady, READY_CHECK_INTERVAL_MS);
    }
    try {
      const response =
        operation === "retry"
          ? await request(`${url}/ready-notification/retry`, { method: "POST" })
          : await request(url, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: operation }),
            });
      stopReadyCheck();
      if (isSignedOut.current) return;
      if (!response.ok && response.status !== 409)
        throw new Error("Pickup action uncertain");
      const saved = readPickup(await response.json(), pickupId);
      if (isSignedOut.current) return;
      showSaved(saved);
      if (response.status === 409) {
        setActionError("สถานะคิวเปลี่ยนแล้ว กรุณาตรวจสอบอีกครั้ง");
      } else if (operation === "activate") {
        setNotice(`เพิ่มคิว ${number} แล้ว`);
      } else if (operation === "confirm_pickup") {
        announceHandover(saved);
      } else if (
        operation === "mark_ready" &&
        !isReadyConfirmed &&
        saved.status === "ready" &&
        !handedOver.current.has(pickupId)
      ) {
        setNotice(`คิว ${number} พร้อมรับแล้ว`);
      }
    } catch {
      stopReadyCheck();
      if (isReadyConfirmed) {
        void refresh();
      } else if (!isSignedOut.current) {
        setActionError("ยังยืนยันสถานะไม่ได้");
        await recover(row, operation);
      }
    } finally {
      writes.current.delete(key);
      setPending(new Set(writes.current));
    }
  }

  function renderRow(row: StaffPickup) {
    const { pickupId, status, nextAction, notification } = row;
    const number = formatPickupNumber(row.pickupNumber);
    const date = THAI_DATE.format(new Date(row.issueDate));
    const hasUncertainWrite = uncertain.has(pickupId);
    const isSaving = pending.has(`${pickupId}:${nextAction}`);
    const isRecovering = pending.has(pickupId + ":recover");
    const isRetrying = pending.has(`${pickupId}:retry`);
    const isMarkingReady = pending.has(`${pickupId}:mark_ready`);
    const isSending =
      isRetrying || (isMarkingReady && notification?.state === "pending");

    return (
      <li
        key={pickupId}
        id={`pickup-${pickupId}`}
        tabIndex={-1}
        className={styles.pickupRow}
      >
        <div>
          <strong className={styles.pickupNumber}>{number}</strong>
          <time dateTime={row.issueDate}>{date}</time>
        </div>
        <div>
          <span
            key={status}
            className={styles.pickupStatus}
            data-status={status}
          >
            {STATUS_LABELS[status]}
          </span>
        </div>
        {(notification || isRetrying) && (
          <div className={styles.delivery}>
            <span>
              {isSending
                ? "กำลังส่ง…"
                : notification && NOTIFICATION_LABELS[notification.state]}
            </span>
            {((notification?.canRetry && !isMarkingReady) || isRetrying) && (
              <button
                type="button"
                className={styles.secondary}
                aria-busy={isRetrying}
                aria-disabled={isRetrying || hasUncertainWrite}
                aria-label={`ลองส่งอีกครั้ง ${number} ${date}`}
                onClick={() => void mutate(row, "retry")}
              >
                <BusyLabel busy={isRetrying} pending="กำลังส่ง…">
                  ลองส่งอีกครั้ง
                </BusyLabel>
              </button>
            )}
          </div>
        )}
        {hasUncertainWrite ? (
          <button
            type="button"
            className={styles.secondary}
            aria-disabled={isRecovering}
            aria-busy={isRecovering}
            onClick={() => void recover(row)}
            aria-label={`ตรวจสอบสถานะ ${number} ${date}`}
          >
            <BusyLabel busy={isRecovering} pending="กำลังตรวจ…">
              ตรวจสอบสถานะ
            </BusyLabel>
          </button>
        ) : nextAction ? (
          <button
            key={nextAction}
            type="button"
            className={styles.primary}
            aria-disabled={isSaving}
            aria-busy={isSaving}
            aria-label={`${ACTION_LABELS[nextAction]} ${number} ${date}`}
            onClick={() => void mutate(row, nextAction)}
          >
            <BusyLabel busy={isSaving} pending="กำลังบันทึก…">
              {nextAction === "activate"
                ? `ยืนยันคิว ${number}`
                : ACTION_LABELS[nextAction]}
            </BusyLabel>
          </button>
        ) : null}
      </li>
    );
  }

  const hasNumberQuery = numberQuery.trim() !== "";
  const searchedNumber = parsePickupNumber(numberQuery);
  const visiblePickups = hasNumberQuery
    ? pickups.filter((row) => row.pickupNumber === searchedNumber)
    : pickups;
  const waiting = visiblePickups.filter(isWaiting);
  const active = visiblePickups.filter((row) => !isWaiting(row));

  return (
    <>
      <div className={styles.dashboardFeedback}>
        <div className={styles.search}>
          <label htmlFor="pickup-number-search">ค้นหาหมายเลขคิว</label>
          <input
            id="pickup-number-search"
            type="search"
            inputMode="numeric"
            placeholder="#024"
            value={numberQuery}
            onChange={(event) => setNumberQuery(event.target.value)}
          />
        </div>
        <button
          type="button"
          className={styles.secondary}
          aria-disabled={isRefreshing}
          aria-busy={isRefreshing}
          onClick={() => void refresh()}
        >
          <BusyLabel busy={isRefreshing} pending="กำลังอัปเดต…">
            อัปเดตคิว
          </BusyLabel>
        </button>
        <div className={styles.queueMessages}>
          <p role="status">{notice}</p>
          <p role="alert">
            {actionError ||
              (queueRefreshError ? "อัปเดตคิวไม่ได้ กรุณาลองอีกครั้ง" : "")}
          </p>
        </div>
      </div>
      <div className={styles.dashboard}>
        <section className={styles.panel} aria-labelledby="waiting-heading">
          <div className={styles.queueHeader}>
            <h2 id="waiting-heading" tabIndex={-1}>
              รอยืนยันวันนี้
            </h2>
            {hasLoadedQueue && <span>{waiting.length} คิว</span>}
          </div>
          <p className={styles.panelHint}>ยืนยันคิวหลังลูกค้าชำระเงินแล้ว</p>
          {waiting.length > 0 ? (
            <ul className={styles.pickups}>{waiting.map(renderRow)}</ul>
          ) : hasLoadedQueue ? (
            <p className={styles.empty}>
              {hasNumberQuery ? "ไม่พบคิวรอยืนยันที่ตรงกัน" : "ยังไม่มีคิวรอยืนยัน"}
            </p>
          ) : null}
        </section>
        <section className={styles.panel} aria-labelledby="active-heading">
          <div className={styles.queueHeader}>
            <h2 id="active-heading" tabIndex={-1}>
              คิวที่กำลังดำเนินการ
            </h2>
            {hasLoadedQueue && <span>{active.length} คิว</span>}
          </div>
          {active.length > 0 ? (
            <ul className={styles.pickups}>{active.map(renderRow)}</ul>
          ) : hasLoadedQueue ? (
            <p className={styles.empty}>
              {hasNumberQuery ? "ไม่พบออเดอร์ที่ตรงกัน" : "ยังไม่มีออเดอร์ในคิว"}
            </p>
          ) : null}
        </section>
      </div>
    </>
  );
}
