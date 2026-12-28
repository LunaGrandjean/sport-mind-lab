import {
  applyChanges,
  diffAccountData,
  emptyAccountData,
  parseAccountData,
  type AccountData,
  type Mutation,
} from "./account-data";

export type RemoteAccount = { data: AccountData; revision: number };
export interface AccountGateway {
  load(): Promise<RemoteAccount>;
  save(mutation: Mutation): Promise<RemoteAccount>;
}
export interface DraftStorage {
  read(): string | null;
  write(value: string): void;
  clear(): void;
}
export type SyncSnapshot = {
  data: AccountData;
  ready: boolean;
  pending: number;
  saving: boolean;
  error: string | null;
};

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Connexion à Supabase impossible. Réessaie sans fermer cet onglet.";
}

export class AccountSync {
  private listeners = new Set<() => void>();
  private queue: Mutation[] = [];
  private revision = -1;
  private stopped = false;
  private loading = false;
  private snapshot: SyncSnapshot = {
    data: emptyAccountData(),
    ready: false,
    pending: 0,
    saving: false,
    error: null,
  };

  constructor(
    private gateway: AccountGateway,
    private storage: DraftStorage,
  ) {}
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private emit(patch: Partial<SyncSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, pending: this.queue.length };
    for (const listener of this.listeners) listener();
  }
  private persist() {
    try {
      if (this.queue.length)
        this.storage.write(JSON.stringify({ data: this.snapshot.data, queue: this.queue }));
      else this.storage.clear();
    } catch {
      this.emit({
        error:
          "Le navigateur ne peut pas conserver le brouillon. Garde cet onglet ouvert jusqu'à la synchronisation, ou exporte une sauvegarde.",
      });
    }
  }
  async start() {
    this.stopped = false;
    if (this.loading) return;
    this.loading = true;
    try {
      // Only a draft for this authenticated user is ever read. Legacy local data
      // is never attached automatically to whoever signs in on this computer.
      if (!this.snapshot.ready && !this.queue.length) {
        const draft = this.storage.read();
        if (draft) {
          const parsed = JSON.parse(draft);
          if (!Array.isArray(parsed.queue)) throw new Error("Brouillon invalide.");
          this.queue = parsed.queue;
          this.emit({ data: parseAccountData(parsed.data), ready: true });
        }
      }
      const remote = await this.gateway.load();
      if (this.stopped) return;
      this.revision = remote.revision;
      const data = this.queue.reduce(
        (current, mutation) => applyChanges(current, mutation.changes),
        remote.data,
      );
      this.emit({ data, ready: true, error: null });
      await this.flush();
    } catch (error) {
      if (!this.stopped) this.emit({ error: message(error) });
    } finally {
      this.loading = false;
    }
  }
  stop() {
    this.stopped = true;
  }
  change(update: (data: AccountData) => AccountData) {
    if (!this.snapshot.ready || this.stopped) return;
    const data = update(this.snapshot.data);
    const changes = diffAccountData(this.snapshot.data, data);
    if (!changes.length) return;
    this.queue.push({ id: crypto.randomUUID(), changes });
    this.emit({ data });
    this.persist();
    void this.flush();
  }
  async flush() {
    if (this.stopped || this.snapshot.saving || !this.queue.length) return;
    this.emit({ saving: true, error: null });
    try {
      while (this.queue.length && !this.stopped) {
        const mutation = this.queue[0]!;
        const remote = await this.gateway.save(mutation);
        if (this.stopped) return;
        this.queue.shift();
        this.revision = remote.revision;
        const data = this.queue.reduce(
          (current, item) => applyChanges(current, item.changes),
          remote.data,
        );
        this.emit({ data });
        this.persist();
      }
    } catch (error) {
      if (!this.stopped) this.emit({ error: message(error) });
    } finally {
      if (!this.stopped) this.emit({ saving: false });
    }
  }
  async refresh() {
    if (this.stopped || this.loading || this.snapshot.saving) return;
    if (!this.snapshot.ready) return this.start();
    if (this.queue.length) return this.flush();
    this.loading = true;
    try {
      const remote = await this.gateway.load();
      if (this.stopped) return;
      // A local edit may have started while this GET was in flight.
      if (this.queue.length || this.snapshot.saving) return;
      // The GET may have captured the state before a save that has now finished.
      if (remote.revision < this.revision) return;
      if (remote.revision !== this.revision) {
        this.revision = remote.revision;
        this.emit({ data: remote.data, error: null });
      } else if (this.snapshot.error) this.emit({ error: null });
    } catch (error) {
      if (!this.stopped) this.emit({ error: message(error) });
    } finally {
      this.loading = false;
    }
  }
}
