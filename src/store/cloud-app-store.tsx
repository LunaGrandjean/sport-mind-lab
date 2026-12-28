import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AccountSync } from "@/lib/account-sync";
import { createAthlete, mergeAccountData, parseAccountData } from "@/lib/account-data";
import { accountGateway } from "@/lib/supabase-account";
import { StoreContext, type AppStore } from "./app-store";
import { CloudSyncContext } from "./cloud-sync-context";

const EMPTY_ATHLETE = {
  id: "",
  nom: "",
  prenom: "",
  age: 0,
  sexe: "Homme" as const,
  discipline: "",
  poste: "",
  pathologie: "",
  niveau: "",
};

function exportJson(value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `sport-mind-lab-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CloudAppStoreProvider({
  userId,
  controls,
  children,
}: {
  userId: string;
  controls: ReactNode;
  children: ReactNode;
}) {
  const [engine] = useState(
    () =>
      new AccountSync(accountGateway(userId), {
        read: () => sessionStorage.getItem(`sport-mind-lab:draft:${userId}`),
        write: (value) => sessionStorage.setItem(`sport-mind-lab:draft:${userId}`, value),
        clear: () => sessionStorage.removeItem(`sport-mind-lab:draft:${userId}`),
      }),
  );
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const [selectedId, setSelectedId] = useState(() => {
    try {
      return sessionStorage.getItem(`sport-mind-lab:selected:${userId}`) ?? "";
    } catch {
      return "";
    }
  });
  const data = snapshot.data;
  const selectedAthlete =
    data.athletes.find((a) => a.id === selectedId) ?? data.athletes[0] ?? EMPTY_ATHLETE;

  useEffect(() => {
    void engine.start();
    const refresh = () => {
      if (document.visibilityState === "visible") void engine.refresh();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (engine.getSnapshot().pending) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => {
      engine.stop();
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [engine]);
  useEffect(() => {
    try {
      sessionStorage.setItem(`sport-mind-lab:selected:${userId}`, selectedId);
    } catch {
      /* Optional preference. */
    }
  }, [selectedId, userId]);

  const actions = useMemo(
    () =>
      ({
        selectAthlete: setSelectedId,
        addAthlete: () => {
          const athlete = createAthlete();
          engine.change((s) => ({ ...s, athletes: [...s.athletes, athlete] }));
          setSelectedId(athlete.id);
        },
        updateAthlete: (id, patch) =>
          engine.change((s) => ({
            ...s,
            athletes: s.athletes.map((a) => (a.id === id ? { ...a, ...patch, id } : a)),
          })),
        addResults: (entries) =>
          engine.change((s) => ({
            ...s,
            results: [
              ...s.results,
              ...entries.map((entry) => ({
                ...entry,
                id: `r-${crypto.randomUUID()}`,
                date: new Date().toISOString(),
              })),
            ],
          })),
        deleteResult: (athleteId, resultId) => {
          const result = engine
            .getSnapshot()
            .data.results.find((r) => r.id === resultId && r.athleteId === athleteId);
          if (result?.axis === "Vitesse motrice / CPS") {
            try {
              const key = `sport-mind-lab:cps:${userId}:${athleteId}`;
              const history: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
              if (Array.isArray(history))
                localStorage.setItem(
                  key,
                  JSON.stringify(
                    history.filter(
                      (entry) =>
                        !(
                          entry &&
                          (result.attemptId
                            ? entry.id === result.attemptId
                            : entry.side === result.side &&
                              entry.duration === result.duration &&
                              entry.clicks === result.rawScore &&
                              Math.abs(Date.parse(entry.date) - Date.parse(result.date)) < 1000)
                        ),
                    ),
                  ),
                );
            } catch {
              /* A local history error must not block a cloud deletion. */
            }
          }
          engine.change((s) => ({
            ...s,
            results: s.results.filter((r) => r.id !== resultId || r.athleteId !== athleteId),
          }));
        },
        addSessionNote: (session) =>
          engine.change((s) => ({
            ...s,
            sessionNotes: [...s.sessionNotes, { ...session, id: `s-${crypto.randomUUID()}` }],
          })),
        saveBilanNote: (bilan) =>
          engine.change((s) => ({
            ...s,
            bilanNotes: [
              ...s.bilanNotes.filter((b) => b.athleteId !== bilan.athleteId),
              { ...bilan, updatedAt: new Date().toISOString() },
            ],
          })),
        clearAthleteData: (athleteId) =>
          engine.change((s) => ({
            ...s,
            results: s.results.filter((r) => r.athleteId !== athleteId),
            sessionNotes: s.sessionNotes.filter((n) => n.athleteId !== athleteId),
            bilanNotes: s.bilanNotes.filter((n) => n.athleteId !== athleteId),
          })),
        deleteAthlete: (athleteId) =>
          engine.change((s) => ({
            athletes: s.athletes.filter((a) => a.id !== athleteId),
            results: s.results.filter((r) => r.athleteId !== athleteId),
            sessionNotes: s.sessionNotes.filter((n) => n.athleteId !== athleteId),
            bilanNotes: s.bilanNotes.filter((n) => n.athleteId !== athleteId),
          })),
        importData: (backup) => {
          const imported = parseAccountData(backup);
          engine.change((s) => mergeAccountData(s, imported));
          if (imported.athletes[0]) setSelectedId(imported.athletes[0].id);
        },
        exportData: () => ({
          ...engine.getSnapshot().data,
          selectedAthleteId: selectedId,
          version: 1 as const,
          exportedAt: new Date().toISOString(),
        }),
      }) satisfies Omit<
        AppStore,
        | "athletes"
        | "results"
        | "sessionNotes"
        | "bilanNotes"
        | "selectedAthleteId"
        | "selectedAthlete"
      >,
    [engine, selectedId, userId],
  );

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      actions.importData(JSON.parse(await file.text()));
      toast.success("Sauvegarde importée. Synchronisation en cours.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import impossible.");
    }
  };
  if (!snapshot.ready)
    return (
      <CloudSyncContext.Provider value={engine}>
        {controls}
        <div className="mx-auto max-w-lg space-y-4 p-8 text-center" role="status">
          <p>{snapshot.error ?? "Chargement de tes données…"}</p>
          {snapshot.error && <Button onClick={() => void engine.start()}>Réessayer</Button>}
        </div>
      </CloudSyncContext.Provider>
    );

  return (
    <CloudSyncContext.Provider value={engine}>
      {controls}
      <StoreContext.Provider
        value={{
          ...data,
          ...actions,
          accountId: userId,
          selectedAthlete,
          selectedAthleteId: selectedAthlete.id,
        }}
      >
        {(snapshot.error || snapshot.pending > 0) && (
          <div
            className="no-print flex flex-wrap items-center justify-between gap-2 border-b bg-white px-4 py-2 text-sm"
            role="status"
            aria-live="polite"
          >
            <p className={snapshot.error ? "text-red-700" : "text-slate-600"}>
              {snapshot.error ?? "Enregistrement en cours…"}
            </p>
            <div className="flex gap-2">
              {(snapshot.error || snapshot.pending > 0) && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={snapshot.saving}
                    onClick={() => void engine.refresh()}
                  >
                    Réessayer
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => exportJson(actions.exportData())}
                  >
                    Exporter une sauvegarde
                  </Button>
                </>
              )}
              <span data-sync-pending={snapshot.pending} className="sr-only">
                {snapshot.pending} modification(s) en attente
              </span>
            </div>
          </div>
        )}
        {data.athletes.length ? (
          children
        ) : (
          <section className="mx-auto my-12 max-w-lg space-y-5 rounded-xl border bg-white p-8 text-center shadow-sm">
            <h1 className="text-2xl font-semibold">Bienvenue sur ton espace</h1>
            <p>
              Ton compte ne contient pas encore de sportif. Ajoute le premier ou importe ta
              sauvegarde JSON.
            </p>
            <Button onClick={actions.addAthlete}>Créer un sportif</Button>
            <div>
              <label htmlFor="initial-backup" className="mb-2 block text-sm font-medium">
                Importer une sauvegarde JSON
              </label>
              <input
                id="initial-backup"
                type="file"
                accept=".json,application/json"
                onChange={(event) => void importFile(event)}
                className="w-full text-sm"
              />
            </div>
          </section>
        )}
      </StoreContext.Provider>
    </CloudSyncContext.Provider>
  );
}
