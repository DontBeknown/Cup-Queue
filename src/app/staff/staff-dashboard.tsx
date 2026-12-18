"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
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
const REQUEST_TIMEOUT_MS = 12_000;

type StaffOperation = PickupAction | "retry";

function isActivePickup(row: StaffPickup) {
  return (
    row.status === "new" || row.status === "preparing" || row.status === "ready"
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
  initialPickups: StaffPickup[];
}) {
  const [initialIds] = useState(
    () => new Set(initialPickups.map((row) => row.pickupId)),
  );
  const [active, setActive] = useState(initialPickups);
  const [matches, setMatches] = useState<StaffPickup[] | null>(null);
  const [input, setInput] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [queueRefreshError, setQueueRefreshError] = useState(false);
  const [lookupRefreshError, setLookupRefreshError] = useState(false);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [uncertain, setUncertain] = useState<ReadonlySet<string>>(new Set());

  const searchNumber = useRef<number | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const activeRows = useRef(active);
  const activeVersion = useRef(0);
  const searchVersion = useRef(0);
  const refreshInFlight = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const writes = useRef(new Set<string>());
  const needsRecovery = useRef(new Set<string>());
  const handedOver = useRef(new Set<string>());
  const isSignedOut = useRef(false);
  const invalidateRefresh = useCallback(() => {
    ++activeVersion.current;
  }, []);

  const request = useCallback(async (url: string, options?: RequestInit) => {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401 && !isSignedOut.current) {
      isSignedOut.current = true;
      setActive([]);
      setMatches(null);
      window.location.replace("/staff?expired=1");
    }
    return response;
  }, []);

  const storeActive = useCallback((rows: StaffPickup[]) => {
    activeRows.current = rows;
    setActive(rows);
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
    const version = ++activeVersion.current;
    const number = searchNumber.current;
    const lookupVersion = searchVersion.current;
    async function list(url: string) {
      const response = await request(url);
      if (!response.ok) throw new Error("Pickup list failed");
      return readPickups(await response.json());
    }

    function isCurrent() {
      return !isSignedOut.current && version === activeVersion.current;
    }

    async function refreshQueue() {
      try {
        const rows = await list(PICKUPS_URL);
        if (!isCurrent()) return;
        const unresolved = activeRows.current.filter(
          (row) =>
            needsRecovery.current.has(row.pickupId) &&
            !rows.some((saved) => saved.pickupId === row.pickupId),
        );
        storeActive([...rows, ...unresolved]);
        setQueueRefreshError(false);
      } catch {
        if (isCurrent()) setQueueRefreshError(true);
      }
    }

    async function refreshLookup(value: number) {
      try {
        const rows = await list(`${PICKUPS_URL}?number=${value}`);
        if (!isCurrent() || lookupVersion !== searchVersion.current) return;
        setMatches(rows);
        setLookupRefreshError(false);
      } catch {
        if (isCurrent() && lookupVersion === searchVersion.current)
          setLookupRefreshError(true);
      }
    }

    try {
      await Promise.all([
        refreshQueue(),
        number === null ? null : refreshLookup(number),
      ]);
    } finally {
      refreshInFlight.current = false;
      setIsRefreshing(false);
    }
  }, [request, storeActive]);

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

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const number = parsePickupNumber(input);
    const version = ++searchVersion.current;
    searchNumber.current = null;
    setMatches(null);
    setLookupRefreshError(false);
    setHighlight(undefined);
    setNotice("");
    setActionError("");
    if (number === null) {
      setActionError("กรุณากรอกหมายเลขคิวให้ถูกต้อง");
      return;
    }
    setIsSearching(true);
    try {
      const response = await request(`${PICKUPS_URL}?number=${number}`);
      if (!response.ok) throw new Error("Pickup lookup failed");
      const rows = readPickups(await response.json());
      if (version !== searchVersion.current || isSignedOut.current) return;
      searchNumber.current = number;
      setMatches(rows);
      setHighlight(rows.find(isActivePickup)?.pickupId);
      setNotice(
        rows.length ? `พบ ${rows.length} คิว` : "ไม่พบคิวนี้ กรุณาตรวจสอบหมายเลข",
      );
    } catch {
      if (!isSignedOut.current && version === searchVersion.current)
        setActionError("ค้นหาคิวไม่ได้ กรุณาลองอีกครั้ง");
    } finally {
      if (version === searchVersion.current) setIsSearching(false);
    }
  }

  function changeSearchInput(value: string) {
    ++searchVersion.current;
    searchNumber.current = null;
    setInput(value);
    setMatches(null);
    setIsSearching(false);
    setHighlight(undefined);
    setLookupRefreshError(false);
  }

  function showSaved(row: StaffPickup) {
    if (row.status === "picked_up") handedOver.current.add(row.pickupId);
    if (handedOver.current.has(row.pickupId) && row.status !== "picked_up")
      return;
    invalidateRefresh();
    const rows = activeRows.current;
    const index = rows.findIndex((saved) => saved.pickupId === row.pickupId);
    const nextId = rows[index + 1]?.pickupId;
    const updated = rows.filter((saved) => saved.pickupId !== row.pickupId);
    if (isActivePickup(row)) {
      updated.push(row);
      updated.sort(
        (a, b) =>
          (a.activatedAt ?? "").localeCompare(b.activatedAt ?? "") ||
          a.pickupId.localeCompare(b.pickupId),
      );
    }
    storeActive(updated);
    setMatches(
      (current) =>
        current?.map((saved) =>
          saved.pickupId === row.pickupId ? row : saved,
        ) ?? null,
    );
    return nextId;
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
      const nextId = showSaved(saved);
      if (operation === "confirm_pickup" && saved.status === "picked_up") {
        announceHandover(saved, nextId);
      }
      setActionError("");
    } catch {
      if (!isSignedOut.current) setActionError("ยังยืนยันสถานะไม่ได้");
    } finally {
      writes.current.delete(key);
      setPending(new Set(writes.current));
    }
  }

  function announceHandover(row: StaffPickup, nextId?: string) {
    setNotice(`ส่งมอบคิว ${formatPickupNumber(row.pickupNumber)} แล้ว`);
    window.requestAnimationFrame(() => {
      (nextId
        ? (document.getElementById(`active-${nextId}`) ?? queueHeading.current)
        : queueHeading.current
      )?.focus();
    });
  }

  async function mutate(row: StaffPickup, operation: StaffOperation) {
    const pickupId = row.pickupId;
    const key = `${pickupId}:${operation}`;
    const lookupVersion = searchVersion.current;
    if (writes.current.has(key) || needsRecovery.current.has(pickupId)) return;
    writes.current.add(key);
    setPending(new Set(writes.current));
    setActionError("");
    setNotice("");
    const number = formatPickupNumber(row.pickupNumber);
    try {
      const url = `${PICKUPS_URL}/${pickupId}`;
      const response =
        operation === "retry"
          ? await request(`${url}/ready-notification/retry`, { method: "POST" })
          : await request(url, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: operation }),
            });
      if (isSignedOut.current) return;
      if (!response.ok && response.status !== 409)
        throw new Error("Pickup action uncertain");
      const saved = readPickup(await response.json(), pickupId);
      if (isSignedOut.current) return;
      const nextId = showSaved(saved);
      if (response.status === 409) {
        setActionError("สถานะคิวเปลี่ยนแล้ว กรุณาตรวจสอบอีกครั้ง");
      } else if (operation === "activate") {
        if (lookupVersion === searchVersion.current) {
          changeSearchInput("");
          setHighlight(pickupId);
          searchInput.current?.focus();
        }
        setNotice(`เพิ่มคิว ${number} แล้ว`);
      } else if (operation === "confirm_pickup") {
        announceHandover(saved, nextId);
      } else if (operation === "mark_ready") {
        setNotice(`คิว ${number} พร้อมรับแล้ว`);
      }
    } catch {
      if (!isSignedOut.current) {
        setActionError("ยังยืนยันสถานะไม่ได้");
        await recover(row, operation);
      }
    } finally {
      writes.current.delete(key);
      setPending(new Set(writes.current));
    }
  }

  function renderRow(row: StaffPickup, isSearch: boolean) {
    const { pickupId, status, nextAction, notification } = row;
    const number = formatPickupNumber(row.pickupNumber);
    const date = THAI_DATE.format(new Date(row.issueDate));
    const hasUncertainWrite = uncertain.has(pickupId);
    const canAct = nextAction && (!isSearch || nextAction === "activate");
    const isSaving = pending.has(`${pickupId}:${nextAction}`);
    const isRecovering = pending.has(pickupId + ":recover");
    const isRetrying = pending.has(`${pickupId}:retry`);

    return (
      <li
        key={pickupId}
        id={isSearch ? undefined : `active-${pickupId}`}
        tabIndex={isSearch ? undefined : -1}
        className={styles.pickupRow}
        data-initial={!isSearch && initialIds.has(pickupId)}
        data-highlight={!isSearch && highlight === pickupId}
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
          {isSearch && status === "waiting_for_activation" && (
            <p>ยืนยันหลังลูกค้าชำระเงินแล้ว</p>
          )}
        </div>
        {!isSearch && (notification || isRetrying) && (
          <div className={styles.delivery}>
            <span>
              {isRetrying
                ? "กำลังส่ง…"
                : notification && NOTIFICATION_LABELS[notification.state]}
            </span>
            {(notification?.canRetry || isRetrying) && (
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
        ) : canAct ? (
          <button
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
        ) : isSearch && isActivePickup(row) ? (
          <button
            type="button"
            className={styles.secondary}
            aria-label={`ดูคิว ${number} ${date}`}
            onClick={() => {
              setHighlight(pickupId);
              document.getElementById(`active-${pickupId}`)?.focus();
            }}
          >
            ดูในคิว
          </button>
        ) : null}
      </li>
    );
  }

  const refreshError = queueRefreshError || lookupRefreshError;
  return (
    <>
      <div className={styles.dashboardFeedback}>
        <p role="status">{notice}</p>
        <p role="alert">
          {actionError || (refreshError ? "อัปเดตคิวไม่ได้ กรุณาลองอีกครั้ง" : "")}
        </p>
        {refreshError && (
          <button
            type="button"
            className={styles.secondary}
            disabled={isRefreshing}
            aria-busy={isRefreshing}
            onClick={() => void refresh()}
          >
            <BusyLabel busy={isRefreshing} pending="กำลังอัปเดต…">
              ลองอีกครั้ง
            </BusyLabel>
          </button>
        )}
      </div>
      <div className={styles.dashboard}>
        <section className={styles.panel} aria-labelledby="lookup-heading">
          <h2 id="lookup-heading">ยืนยันคิว</h2>
          <form className={styles.search} onSubmit={search}>
            <label htmlFor="lookup-number">หมายเลขคิว</label>
            <div>
              <input
                ref={searchInput}
                id="lookup-number"
                inputMode="numeric"
                autoComplete="off"
                value={input}
                onChange={(event) => changeSearchInput(event.target.value)}
                placeholder="024"
              />
              <button
                type="submit"
                className={styles.primary}
                disabled={isSearching}
                aria-busy={isSearching}
              >
                <BusyLabel busy={isSearching} pending="ค้นหา…">
                  ค้นหา
                </BusyLabel>
              </button>
            </div>
          </form>
          {isSearching && (
            <span aria-hidden="true" className={styles.rowPlaceholder} />
          )}
          {matches?.length === 0 && <p>ไม่พบคิวนี้ กรุณาตรวจสอบหมายเลข</p>}
          {Boolean(matches?.length) && (
            <ul className={styles.pickups}>
              {matches?.map((row) => renderRow(row, true))}
            </ul>
          )}
        </section>
        <section className={styles.panel} aria-labelledby="active-heading">
          <div className={styles.queueHeader}>
            <h2 id="active-heading" ref={queueHeading} tabIndex={-1}>
              คิวที่กำลังดำเนินการ
            </h2>
            <span className={styles.refresh} aria-hidden={!isRefreshing}>
              กำลังอัปเดต…
            </span>
          </div>
          {active.length ? (
            <ul className={styles.pickups}>
              {active.map((row) => renderRow(row, false))}
            </ul>
          ) : (
            <p>ยังไม่มีออเดอร์ในคิว</p>
          )}
        </section>
      </div>
    </>
  );
}
