"use client";

import liff from "@line/liff";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

export function LineSmokeForm({ liffId }: { liffId: string }) {
  const [code, setCode] = useState("");
  const [canSend, setCanSend] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [hasSent, setHasSent] = useState(false);
  const [message, setMessage] = useState("กำลังเชื่อมต่อกับ LINE");
  const retryKey = useRef<string | null>(null);
  const isSendingRef = useRef(false);

  useEffect(() => {
    let isActive = true;
    async function initialize() {
      try {
        await liff.init({ liffId });
        if (!isActive) return;
        if (!liff.isInClient() || !liff.getIDToken()) {
          setMessage("กรุณาเปิดลิงก์ทดสอบในแอป LINE");
          return;
        }
        setCanSend(true);
        setMessage("กรอกรหัสทดสอบเพื่อส่งข้อความถึงบัญชี LINE ของคุณ");
      } catch {
        if (isActive) setMessage("เชื่อมต่อกับ LINE ไม่สำเร็จ กรุณาเปิดลิงก์อีกครั้ง");
      }
    }
    void initialize();
    return () => {
      isActive = false;
    };
  }, [liffId]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSendingRef.current || hasSent || !canSend) return;

    const idToken = liff.getIDToken();
    if (!idToken) {
      setMessage("กรุณาเปิดลิงก์ทดสอบในแอป LINE อีกครั้ง");
      return;
    }
    isSendingRef.current = true;
    setIsSending(true);
    setMessage("กำลังส่งข้อความทดสอบ");
    try {
      retryKey.current ??= crypto.randomUUID();
      const response = await fetch("/api/line-smoke", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, retryKey: retryKey.current }),
      });
      if (response.status === 200) {
        setHasSent(true);
        setCode("");
        setMessage("LINE รับคำขอแล้ว กรุณาตรวจสอบข้อความในแชทของร้าน");
      } else if (response.status === 403) {
        setMessage("รหัสทดสอบไม่ถูกต้อง");
      } else if (response.status === 401) {
        setMessage("ยืนยันบัญชี LINE ไม่สำเร็จ กรุณาเปิดลิงก์อีกครั้ง");
      } else {
        setMessage("ส่งข้อความทดสอบไม่สำเร็จ กรุณาลองอีกครั้ง");
      }
    } catch {
      setMessage("ส่งข้อความทดสอบไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  }

  return (
    <>
      <p role="status">{message}</p>
      {canSend && !hasSent && (
        <form onSubmit={send}>
          <label htmlFor="smoke-code">รหัสทดสอบ</label>{" "}
          <input
            id="smoke-code"
            type="password"
            autoComplete="off"
            maxLength={128}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
          />{" "}
          <button type="submit" disabled={isSending}>
            ส่งข้อความทดสอบ
          </button>
        </form>
      )}
    </>
  );
}
