import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { createImportSql } from "../scripts/prepare-supabase-import";
import {
  createAthlete,
  emptyAccountData,
  parseAccountData,
  diffAccountData,
  applyChanges,
  type AccountData,
  type Change,
} from "../src/lib/account-data";
import { AccountSync, type RemoteAccount, type AccountGateway } from "../src/lib/account-sync";

const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const importedUser = "33333333-3333-4333-8333-333333333333";
const athlete = () => ({ ...createAthlete(), id: "a", prenom: "Léa", nom: "D'Azur" });
const fixture = (): AccountData => ({
  ...emptyAccountData(),
  athletes: [athlete()],
  results: [
    {
      id: "r",
      athleteId: "a",
      axis: "Vitesse motrice / CPS",
      score: 20,
      rawScore: 190,
      side: "G",
      duration: 30,
      date: "2026-12-28T10:00:00.000Z",
      mode: "CPS G",
      niveau: "National",
      source: "test",
    },
  ],
});
const database = new PGlite();
beforeAll(async () => {
  await database.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    grant usage on schema public, auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    insert into auth.users values ('${alice}'),('${bob}'),('${importedUser}');
  `);
  await database.exec(
    await readFile(
      new URL("../supabase/migrations/202612280001_private_accounts.sql", import.meta.url),
      "utf8",
    ),
  );
}, 30000);
afterAll(async () => {
  await database.close();
});

async function asUser<T>(user: string, operation: () => Promise<T>): Promise<T> {
  await database.exec("set role authenticated");
  await database.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  try {
    return await operation();
  } finally {
    await database.exec("reset role");
  }
}
async function save(changes: Change[], id = crypto.randomUUID()): Promise<RemoteAccount> {
  const result = await database.query<{ value: RemoteAccount }>(
    "select public.apply_account_changes($1::jsonb,$2::uuid) as value",
    [JSON.stringify(changes), id],
  );
  return result.rows[0]!.value;
}

describe("Supabase : vraie migration PostgreSQL et isolation des comptes", () => {
  test("un compte peut enregistrer puis relire son propre dossier", async () => {
    const saved = await asUser(alice, () => save(diffAccountData(emptyAccountData(), fixture())));
    expect(saved.data).toEqual(fixture());
    const rows = await asUser(alice, () =>
      database.query("select user_id from public.account_data"),
    );
    expect(rows.rows).toEqual([{ user_id: alice }]);
  });
  test("un autre compte ne peut ni lire, ni modifier, ni créer un dossier pour Alice", async () => {
    const rows = await asUser(bob, () => database.query("select * from public.account_data"));
    expect(rows.rows).toEqual([]);
    const changed = await asUser(bob, () =>
      database.query(
        "update public.account_data set data = data where user_id = $1 returning user_id",
        [alice],
      ),
    );
    expect(changed.rows).toEqual([]);
    await expect(
      asUser(bob, () =>
        database.query("insert into public.account_data(user_id) values ($1)", [alice]),
      ),
    ).rejects.toThrow();
    await asUser(bob, () =>
      save([{ collection: "athletes", id: "b", kind: "insert", value: { ...athlete(), id: "b" } }]),
    );
    await expect(
      asUser(bob, () =>
        database.query("update public.account_data set user_id = $1 where user_id = $2", [
          alice,
          bob,
        ]),
      ),
    ).rejects.toThrow();
  });
  test("un visiteur anonyme ne peut ni lire la table ni appeler la fonction", async () => {
    await database.exec("set role anon");
    try {
      await expect(database.query("select * from public.account_data")).rejects.toThrow();
      await expect(
        save([{ collection: "athletes", id: "anon", kind: "insert", value: athlete() }]),
      ).rejects.toThrow();
    } finally {
      await database.exec("reset role");
    }
  });
  test("les modifications de deux navigateurs se combinent sans écraser leurs résultats", async () => {
    await asUser(alice, () =>
      save([{ collection: "athletes", id: "a", kind: "patch", value: { prenom: "Emma" } }]),
    );
    const saved = await asUser(alice, () =>
      save([
        { collection: "athletes", id: "a", kind: "patch", value: { discipline: "Rugby" } },
        {
          collection: "results",
          id: "r2",
          kind: "insert",
          value: { ...fixture().results[0], id: "r2", side: "D" },
        },
      ]),
    );
    expect(saved.data.athletes[0]).toMatchObject({ prenom: "Emma", discipline: "Rugby" });
    expect(saved.data.results).toHaveLength(2);
  });
  test("la reprise d'une requête dont la réponse a été perdue ne la rejoue pas", async () => {
    const mutationId = crypto.randomUUID();
    const changes: Change[] = [
      { collection: "athletes", id: "a", kind: "patch", value: { poste: "Gardien" } },
    ];
    const first = await asUser(alice, () => save(changes, mutationId));
    await asUser(alice, () =>
      save([{ collection: "athletes", id: "a", kind: "patch", value: { poste: "Ailier" } }]),
    );
    const repeated = await asUser(alice, () => save(changes, mutationId));
    expect(repeated.revision).toBe(first.revision + 1);
    expect(repeated.data.athletes[0]!.poste).toBe("Ailier");
  });
  test("un changement invalide est annulé entièrement", async () => {
    await expect(
      asUser(alice, () =>
        save([
          { collection: "athletes", id: "a", kind: "patch", value: { nom: "NE DOIT PAS RESTER" } },
          {
            collection: "results",
            id: "orphan",
            kind: "insert",
            value: { ...fixture().results[0], id: "orphan", athleteId: "absent" },
          },
        ]),
      ),
    ).rejects.toThrow();
    const rows = await asUser(alice, () =>
      database.query<{ data: AccountData }>("select data from public.account_data"),
    );
    expect(rows.rows[0]!.data.athletes[0]!.nom).toBe("D'Azur");
  });
  test("l'import administrateur gère les apostrophes, ne touche que le compte indiqué et refuse de l'écraser", async () => {
    const sql = createImportSql(importedUser, fixture());
    await database.exec(sql);
    const rows = await asUser(importedUser, () =>
      database.query<{ data: AccountData }>("select data from public.account_data"),
    );
    expect(rows.rows[0]!.data).toEqual(fixture());
    await expect(database.exec(sql)).rejects.toThrow("déjà des données");
    await database.exec("rollback");
    const bobsRows = await asUser(bob, () =>
      database.query<{ data: AccountData }>("select data from public.account_data"),
    );
    expect(bobsRows.rows[0]!.data.athletes[0]!.id).toBe("b");
  });
  test("supprimer un sportif supprime ses résultats et notes sans toucher aux autres comptes", async () => {
    const removed = await asUser(alice, () =>
      save([{ collection: "athletes", id: "a", kind: "remove" }]),
    );
    expect(removed.data).toEqual(emptyAccountData());
    await expect(
      asUser(alice, () =>
        save([{ collection: "athletes", id: "a", kind: "patch", value: { nom: "Resurrection" } }]),
      ),
    ).rejects.toThrow("supprimé");
    const bobRows = await asUser(bob, () =>
      database.query<{ data: AccountData }>("select data from public.account_data"),
    );
    expect(bobRows.rows[0]!.data.athletes).toHaveLength(1);
  });
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
function memoryDraft() {
  let value: string | null = null;
  return {
    read: () => value,
    write: (next: string) => {
      value = next;
    },
    clear: () => {
      value = null;
    },
  };
}
function fakeGateway(initial = fixture()) {
  let remote: RemoteAccount = { data: initial, revision: 1 };
  let failing = false;
  const ids = new Set<string>();
  const gateway: AccountGateway = {
    load: async () => structuredClone(remote),
    save: async (mutation) => {
      await tick();
      if (failing) throw new Error("Réseau indisponible");
      if (!ids.has(mutation.id)) {
        remote = {
          data: applyChanges(remote.data, mutation.changes),
          revision: remote.revision + 1,
        };
        ids.add(mutation.id);
      }
      return structuredClone(remote);
    },
  };
  return {
    gateway,
    setFailing: (next: boolean) => {
      failing = next;
    },
  };
}
describe("synchronisation navigateur", () => {
  test("un nouveau compte reste vide, sans importer les données locales", async () => {
    const engine = new AccountSync(fakeGateway(emptyAccountData()).gateway, memoryDraft());
    await engine.start();
    expect(engine.getSnapshot().data).toEqual(emptyAccountData());
    expect(engine.getSnapshot().pending).toBe(0);
    engine.stop();
  });
  test("les modifications faites pendant une sauvegarde sont aussi enregistrées", async () => {
    const fake = fakeGateway();
    const draft = memoryDraft();
    const engine = new AccountSync(fake.gateway, draft);
    await engine.start();
    engine.change((s) => ({ ...s, athletes: s.athletes.map((a) => ({ ...a, prenom: "Emma" })) }));
    engine.change((s) => ({ ...s, results: [...s.results, { ...s.results[0]!, id: "r3" }] }));
    for (let i = 0; i < 30 && engine.getSnapshot().pending; i++) await tick();
    expect(engine.getSnapshot().pending).toBe(0);
    expect((await fake.gateway.load()).data.results).toHaveLength(2);
    expect(draft.read()).toBeNull();
    engine.stop();
  });
  test("une panne conserve le brouillon et une reconnexion le reprend", async () => {
    const fake = fakeGateway();
    const draft = memoryDraft();
    const engine = new AccountSync(fake.gateway, draft);
    await engine.start();
    fake.setFailing(true);
    engine.change((s) => ({ ...s, athletes: s.athletes.map((a) => ({ ...a, nom: "Brouillon" })) }));
    await tick();
    await tick();
    expect(engine.getSnapshot().error).toBe("Réseau indisponible");
    expect(engine.getSnapshot().pending).toBe(1);
    expect(draft.read()).not.toBeNull();
    engine.stop();
    fake.setFailing(false);
    const resumed = new AccountSync(fake.gateway, draft);
    await resumed.start();
    expect(resumed.getSnapshot().data.athletes[0]!.nom).toBe("Brouillon");
    expect(resumed.getSnapshot().pending).toBe(0);
    expect(draft.read()).toBeNull();
    resumed.stop();
  });
  test("un autre navigateur retrouve les ajouts sans recharger un ancien dossier", async () => {
    const fake = fakeGateway();
    const first = new AccountSync(fake.gateway, memoryDraft());
    const second = new AccountSync(fake.gateway, memoryDraft());
    await Promise.all([first.start(), second.start()]);
    first.change((s) => ({ ...s, results: [...s.results, { ...s.results[0]!, id: "first" }] }));
    second.change((s) => ({ ...s, results: [...s.results, { ...s.results[0]!, id: "second" }] }));
    for (let i = 0; i < 30 && (first.getSnapshot().pending || second.getSnapshot().pending); i++)
      await tick();
    await first.refresh();
    await second.refresh();
    expect(
      first
        .getSnapshot()
        .data.results.map((r) => r.id)
        .sort(),
    ).toEqual(["first", "r", "second"]);
    expect(second.getSnapshot().data).toEqual(first.getSnapshot().data);
    first.stop();
    second.stop();
  });
  test("l'import refuse un résultat orphelin et ne note pas un CPS de trois minutes", () => {
    const data = fixture();
    data.results[0]!.duration = 180;
    expect(parseAccountData(data).results[0]!.score).toBeNull();
    data.results[0]!.athleteId = "missing";
    expect(() => parseAccountData(data)).toThrow("sportif associé");
  });
  test("une lecture lente ne remplace pas une sauvegarde plus récente", async () => {
    const fake = fakeGateway();
    const engine = new AccountSync(fake.gateway, memoryDraft());
    await engine.start();
    const old = await fake.gateway.load();
    let release!: () => void;
    fake.gateway.load = () =>
      new Promise((resolve) => {
        release = () => resolve(old);
      });
    const reading = engine.refresh();
    engine.change((s) => ({
      ...s,
      athletes: s.athletes.map((a) => ({ ...a, prenom: "Plus récent" })),
    }));
    for (let i = 0; i < 30 && engine.getSnapshot().pending; i++) await tick();
    release();
    await reading;
    expect(engine.getSnapshot().data.athletes[0]!.prenom).toBe("Plus récent");
    engine.stop();
  });
});
