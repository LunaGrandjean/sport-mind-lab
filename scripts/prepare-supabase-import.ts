import { readFile, writeFile } from "node:fs/promises";
import { parseAccountData } from "../src/lib/account-data";

// Creates a SQL file to paste into the Supabase SQL Editor as project admin.
// No service-role key or account password is needed or written to disk.
export function createImportSql(userId: string, backup: unknown): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error("Identifiant utilisateur Supabase invalide.");
  }
  const data = parseAccountData(backup);
  if (!data.athletes.length) throw new Error("La sauvegarde ne contient aucun sportif.");
  // Standard-conforming SQL string literal, including apostrophes in French text.
  const json = JSON.stringify(data).replaceAll("'", "''");
  return `-- Import privé : ne pas committer ce fichier ni le partager.
begin;
set local standard_conforming_strings = on;
do $import$
begin
  if not exists (select 1 from auth.users where id = '${userId}'::uuid) then
    raise exception 'Crée le compte dans Authentication > Users avant cet import.';
  end if;
  if exists (select 1 from public.account_data where user_id = '${userId}'::uuid) then
    raise exception 'Ce compte contient déjà des données. Import annulé pour éviter un écrasement.';
  end if;
end;
$import$;
insert into public.account_data (user_id, data)
values ('${userId}'::uuid, '${json}'::jsonb);
commit;
`;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const option = (flag: string) => args[args.indexOf(flag) + 1];
  const userId = args.includes("--user-id") ? option("--user-id") : undefined;
  const input = args.includes("--input") ? option("--input") : undefined;
  const output = args.includes("--output") ? option("--output") : undefined;
  if (!userId || !input || !output?.endsWith(".private.sql")) {
    console.error(
      'Usage : bun scripts/prepare-supabase-import.ts --user-id UUID --input "sauvegarde.json" --output "import.private.sql"',
    );
    process.exitCode = 1;
  } else {
    try {
      const sql = createImportSql(userId, JSON.parse(await readFile(input, "utf8")));
      await writeFile(output, sql, { encoding: "utf8", flag: "wx" });
      console.log(
        "Fichier SQL privé créé. À exécuter une seule fois dans Supabase SQL Editor pour le compte choisi.",
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Import impossible.");
      process.exitCode = 1;
    }
  }
}
