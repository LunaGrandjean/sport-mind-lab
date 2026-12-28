import { createContext, useContext } from "react";
import type { AccountSync } from "@/lib/account-sync";

export const CloudSyncContext = createContext<AccountSync | null>(null);
export function useAccountSync() {
  const engine = useContext(CloudSyncContext);
  if (!engine) throw new Error("Compte non connecté.");
  return engine;
}
