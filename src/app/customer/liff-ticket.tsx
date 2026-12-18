"use client";

import liff from "@line/liff";
import { useEffect, useState } from "react";
import { PickupTicket } from "./pickup-ticket";

export function LiffTicket({ liffId }: { liffId: string | null }) {
  const [identity, setIdentity] = useState<{ token: string | null } | null>(
    null,
  );

  useEffect(() => {
    if (!liffId) return;
    let isActive = true;
    async function openTicket(id: string) {
      try {
        await liff.init({ liffId: id });
        if (isActive)
          setIdentity({ token: liff.isInClient() ? liff.getIDToken() : null });
      } catch {
        if (isActive) setIdentity({ token: null });
      }
    }
    void openTicket(liffId);
    return () => {
      isActive = false;
    };
  }, [liffId]);

  return (
    <PickupTicket
      token={identity?.token ?? null}
      isInitializing={Boolean(liffId) && identity === null}
    />
  );
}
