// Receiving from a phone: its status, kept up to date by the app's events (`receive-status`), for the page From phone,
// the sidebar and Settings.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ReceiveStatus } from "../api/types";
import { useBackend } from "./app";

interface ReceiveValue {
  /** Null until the app answered. */
  status: ReceiveStatus | null;
  set(status: ReceiveStatus): void;
}

const ReceiveContext = createContext<ReceiveValue | null>(null);

export function ReceiveProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const [status, setStatus] = useState<ReceiveStatus | null>(null);
  useEffect(() => {
    let current = true;
    backend.receiveStatus().then(
      (value) => {
        if (current) {
          setStatus(value);
        }
      },
      () => undefined,
    );
    const stop = backend.onReceiveStatus(setStatus);
    return () => {
      current = false;
      stop();
    };
  }, [backend]);
  const value = useMemo(() => ({ status, set: setStatus }), [status]);
  return <ReceiveContext.Provider value={value}>{children}</ReceiveContext.Provider>;
}

export function useReceive(): ReceiveValue {
  const value = useContext(ReceiveContext);
  if (value === null) {
    throw new Error("useReceive is used outside its provider");
  }
  return value;
}
