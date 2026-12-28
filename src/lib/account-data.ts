import { z } from "zod";
import {
  AXES,
  isCpsExercise,
  type Athlete,
  type Result,
  type SessionNote,
  type BilanNote,
} from "./domain";
import { clampRadarScore, RADAR_MAX_SCORE } from "./scoring";

const id = z.string().min(1);
const athleteSchema = z.object({
  id,
  nom: z.string(),
  prenom: z.string(),
  age: z.number().finite().nonnegative(),
  sexe: z.enum(["Homme", "Femme"]),
  discipline: z.string(),
  poste: z.string(),
  pathologie: z.string(),
  niveau: z.string(),
});
const resultSchema = z.object({
  id,
  athleteId: id,
  axis: z.enum(AXES),
  score: z.number().finite().nullable(),
  rawScore: z.number().finite().optional(),
  side: z.enum(["G", "D"]).optional(),
  duration: z.number().finite().positive().optional(),
  attemptId: id.optional(),
  mode: z.string(),
  niveau: z.string(),
  commentaire: z.string().optional(),
  date: z.string().datetime({ offset: true }),
  source: z.enum(["test", "manuel"]),
});
const sessionSchema = z.object({
  id,
  athleteId: id,
  date: z.string(),
  title: z.string(),
  content: z.string(),
  objectives: z.string().optional(),
  nextSteps: z.string().optional(),
});
const bilanSchema = z.object({
  athleteId: id,
  startDate: z.string(),
  endDate: z.string(),
  observations: z.string(),
  summary: z.string(),
  recommendations: z.string(),
  updatedAt: z.string().datetime({ offset: true }),
});
const accountSchema = z.object({
  athletes: z.array(athleteSchema),
  results: z.array(resultSchema),
  sessionNotes: z.array(sessionSchema).default([]),
  bilanNotes: z.array(bilanSchema).default([]),
});

export type AccountData = {
  athletes: Athlete[];
  results: Result[];
  sessionNotes: SessionNote[];
  bilanNotes: BilanNote[];
};
export const COLLECTIONS = ["athletes", "results", "sessionNotes", "bilanNotes"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export type Change = {
  collection: Collection;
  id: string;
  kind: "insert" | "patch" | "remove";
  value?: Record<string, unknown>;
};
export type Mutation = { id: string; changes: Change[] };

export function emptyAccountData(): AccountData {
  return { athletes: [], results: [], sessionNotes: [], bilanNotes: [] };
}

export function createAthlete(): Athlete {
  return {
    id: `athlete-${crypto.randomUUID()}`,
    nom: "",
    prenom: "",
    age: 0,
    sexe: "Homme",
    discipline: "",
    poste: "",
    pathologie: "",
    niveau: "",
  };
}

export function parseAccountData(value: unknown): AccountData {
  const parsed = accountSchema.safeParse(value);
  if (!parsed.success)
    throw new Error("Sauvegarde invalide : vérifie le format des sportifs, résultats et notes.");
  const data = parsed.data as AccountData;
  const athleteIds = new Set(data.athletes.map((a) => a.id));
  for (const collection of COLLECTIONS) {
    const keys = new Set<string>();
    for (const entry of data[collection]) {
      const key = "id" in entry ? entry.id : entry.athleteId;
      if (keys.has(key)) throw new Error("Sauvegarde invalide : identifiants en double.");
      keys.add(key);
      if ("athleteId" in entry && !athleteIds.has(entry.athleteId)) {
        throw new Error(
          "Sauvegarde invalide : un résultat ou une note n'a pas de sportif associé.",
        );
      }
    }
  }
  data.results = data.results.map((result) => ({
    ...result,
    score:
      result.score === null || isCpsExercise(result)
        ? null
        : clampRadarScore(
            result.score > RADAR_MAX_SCORE ? Math.round(result.score / 5) : result.score,
          ),
  }));
  return data;
}

type Entry = Record<string, unknown>;
function entries(data: AccountData, collection: Collection): Entry[] {
  return data[collection] as unknown as Entry[];
}
function keyFor(collection: Collection) {
  return collection === "bilanNotes" ? "athleteId" : "id";
}

// Send only the changed fields/records: another browser's results must survive.
export function diffAccountData(before: AccountData, after: AccountData): Change[] {
  return COLLECTIONS.flatMap((collection) => {
    const key = keyFor(collection);
    const previous = new Map(entries(before, collection).map((entry) => [entry[key], entry]));
    const next = new Map(entries(after, collection).map((entry) => [entry[key], entry]));
    const changes: Change[] = [];
    for (const [entryId, value] of next) {
      const old = previous.get(entryId);
      if (!old) changes.push({ collection, id: String(entryId), kind: "insert", value });
      else {
        const patch = Object.fromEntries(
          Object.entries(value).filter(
            ([field, v]) => JSON.stringify(old[field]) !== JSON.stringify(v),
          ),
        );
        if (Object.keys(patch).length)
          changes.push({ collection, id: String(entryId), kind: "patch", value: patch });
      }
    }
    for (const entryId of previous.keys()) {
      if (!next.has(entryId)) changes.push({ collection, id: String(entryId), kind: "remove" });
    }
    return changes;
  });
}

export function applyChanges(data: AccountData, changes: Change[]): AccountData {
  const next = { ...data };
  for (const change of changes) {
    const key = keyFor(change.collection);
    const list = entries(next, change.collection);
    const found = list.find((entry) => entry[key] === change.id);
    if (change.kind === "insert" && found) continue;
    if (change.kind === "patch" && !found)
      throw new Error(
        "Ce dossier a été supprimé dans un autre navigateur. Exporte tes modifications avant de recharger.",
      );
    const updated =
      change.kind === "remove"
        ? list.filter((entry) => entry[key] !== change.id)
        : found
          ? list.map((entry) =>
              entry[key] === change.id ? { ...entry, ...change.value, [key]: change.id } : entry,
            )
          : [...list, { ...change.value, [key]: change.id }];
    (next as unknown as Record<string, Entry[]>)[change.collection] = updated;
    if (change.collection === "athletes" && change.kind === "remove") {
      next.results = next.results.filter((r) => r.athleteId !== change.id);
      next.sessionNotes = next.sessionNotes.filter((s) => s.athleteId !== change.id);
      next.bilanNotes = next.bilanNotes.filter((b) => b.athleteId !== change.id);
    }
  }
  return next;
}

// Import is a merge, not a replacement. Re-importing the same JSON is idempotent.
export function mergeAccountData(current: AccountData, imported: AccountData): AccountData {
  const merged = { ...current };
  for (const collection of COLLECTIONS) {
    const key = keyFor(collection);
    const existing = new Set(entries(current, collection).map((entry) => entry[key]));
    (merged as unknown as Record<string, Entry[]>)[collection] = [
      ...entries(current, collection),
      ...entries(imported, collection).filter((entry) => !existing.has(entry[key])),
    ];
  }
  return merged;
}
