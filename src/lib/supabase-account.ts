import { emptyAccountData, parseAccountData } from "./account-data";
import { createAccountClient } from "./supabase";
import type { AccountGateway, RemoteAccount } from "./account-sync";

function check(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (["PGRST205", "PGRST202", "42P01", "42883"].includes(error.code ?? "")) {
    throw new Error(
      "La base n'est pas encore initialisée. Exécute la migration Supabase fournie avec l'application.",
    );
  }
  throw new Error(error.message);
}
function remote(value: { data: unknown; revision: number }): RemoteAccount {
  return { data: parseAccountData(value.data), revision: Number(value.revision) };
}
export function accountGateway(userId: string): AccountGateway {
  const client = createAccountClient(userId);
  return {
    async load() {
      const { data, error } = await client
        .from("account_data")
        .select("data,revision")
        .eq("user_id", userId)
        .maybeSingle();
      check(error);
      return data ? remote(data) : { data: emptyAccountData(), revision: 0 };
    },
    async save(mutation) {
      const { data, error } = await client.rpc("apply_account_changes", {
        p_changes: mutation.changes,
        p_mutation_id: mutation.id,
      });
      check(error);
      if (!data) throw new Error("Supabase n'a pas confirmé l'enregistrement.");
      return remote(data);
    },
  };
}
