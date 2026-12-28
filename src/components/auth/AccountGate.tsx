import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { AppStoreProvider } from "@/store/app-store";
import { CloudAppStoreProvider } from "@/store/cloud-app-store";
import { useAccountSync } from "@/store/cloud-sync-context";

function authMessage(error: { message: string; code?: string | undefined }) {
  if (error.code === "invalid_credentials") return "Adresse e-mail ou mot de passe incorrect.";
  if (error.code === "email_not_confirmed") return "Ton adresse e-mail doit être confirmée.";
  if (error.code === "email_address_not_authorized")
    return "L'envoi des e-mails n'est pas encore configuré. Contacte l'administratrice.";
  if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit")
    return "Trop de tentatives. Patiente quelques minutes avant de réessayer.";
  return "La demande n'a pas abouti. Vérifie ta connexion et réessaie.";
}

export function AccountGate({ children }: { children: ReactNode }) {
  // The server and first client render both show a neutral loading state.
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [message, setMessage] = useState("");
  const [initialError, setInitialError] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoaded(true);
      return;
    }
    let active = true;
    const params = new URLSearchParams(location.hash.slice(1));
    if (
      params.get("type") === "recovery" ||
      new URLSearchParams(location.search).has("reset-password")
    )
      setRecovery(true);
    if (params.has("error"))
      setMessage("Ce lien est invalide ou a expiré. Demande un nouveau lien de réinitialisation.");
    const client = getSupabase();
    const { data: subscription } = client.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      setSession(next);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
      setLoaded(true);
    });
    void client.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setMessage("Impossible de vérifier la connexion. Réessaie.");
          setInitialError(true);
        } else setSession(data.session);
        setLoaded(true);
      })
      .catch(() => {
        if (active) {
          setMessage("Impossible de vérifier la connexion.");
          setInitialError(true);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  if (!loaded)
    return (
      <p className="p-12 text-center" role="status">
        Chargement de la connexion…
      </p>
    );
  if (!isSupabaseConfigured) {
    if (import.meta.env.DEV) return <AppStoreProvider>{children}</AppStoreProvider>;
    return (
      <p className="p-12 text-center">
        La connexion au compte est en cours de configuration. Réessaie plus tard.
      </p>
    );
  }
  if (initialError)
    return (
      <div className="space-y-4 p-12 text-center" role="alert">
        <p>{message}</p>
        <Button onClick={() => location.reload()}>Réessayer</Button>
      </div>
    );
  if (!session || recovery)
    return (
      <AuthForm
        recovery={Boolean(session && recovery)}
        notice={message}
        onRecovered={() => {
          setRecovery(false);
          setMessage("");
          history.replaceState(null, "", location.pathname);
        }}
      />
    );
  return (
    <CloudAppStoreProvider
      key={session.user.id}
      userId={session.user.id}
      controls={
        <AccountToolbar
          email={session.user.email ?? "Compte connecté"}
          onChangePassword={() => setRecovery(true)}
        />
      }
    >
      {children}
    </CloudAppStoreProvider>
  );
}

function AuthForm({
  recovery,
  notice,
  onRecovered,
}: {
  recovery: boolean;
  notice: string;
  onRecovered: () => void;
}) {
  const [reset, setReset] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const [failed, setFailed] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const client = getSupabase();
      if (recovery) {
        if (password !== confirmation)
          throw new Error("Les deux mots de passe doivent être identiques.");
        const { error } = await client.auth.updateUser({ password });
        if (error) throw new Error(authMessage(error));
        onRecovered();
      } else if (reset) {
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${location.origin}/?reset-password=1`,
        });
        if (error) throw new Error(authMessage(error));
        setMessage(
          "Si un compte correspond à cette adresse, un lien de réinitialisation va être envoyé. Vérifie aussi les courriers indésirables.",
        );
      } else {
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error(authMessage(error));
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Connexion impossible. Réessaie.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <section className="w-full max-w-md space-y-6 rounded-xl border bg-white p-8 shadow-sm">
        <img src="/logo.png" alt="Sport Mind Lab" className="mx-auto h-20 w-20 object-contain" />
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-semibold">
            {recovery
              ? "Changer le mot de passe"
              : reset
                ? "Mot de passe oublié"
                : "Connexion à ton espace"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {recovery
              ? "Choisis ton nouveau mot de passe."
              : "Retrouve tes sportifs et tes résultats sur tes différents appareils."}
          </p>
        </div>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {!recovery && (
            <div className="space-y-2">
              <Label htmlFor="account-email">Adresse e-mail</Label>
              <Input
                id="account-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          )}
          {(recovery || !reset) && (
            <div className="space-y-2">
              <Label htmlFor="account-password">
                {recovery ? "Nouveau mot de passe (12 caractères minimum)" : "Mot de passe"}
              </Label>
              <Input
                id="account-password"
                type="password"
                autoComplete={recovery ? "new-password" : "current-password"}
                required
                minLength={recovery ? 12 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}
          {recovery && (
            <div className="space-y-2">
              <Label htmlFor="account-confirmation">Confirmer le mot de passe</Label>
              <Input
                id="account-confirmation"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </div>
          )}
          {message && (
            <p
              role={failed ? "alert" : "status"}
              className={`text-sm ${failed ? "text-red-700" : "text-slate-700"}`}
            >
              {message}
            </p>
          )}
          <Button className="w-full" type="submit" disabled={busy}>
            {busy
              ? "Patiente…"
              : recovery
                ? "Enregistrer le mot de passe"
                : reset
                  ? "Recevoir un lien"
                  : "Se connecter"}
          </Button>
          {!recovery && (
            <Button
              className="w-full"
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setReset(!reset);
                setMessage("");
                setFailed(false);
              }}
            >
              {reset ? "Retour à la connexion" : "Mot de passe oublié ?"}
            </Button>
          )}
        </form>
      </section>
    </main>
  );
}

function AccountToolbar({
  email,
  onChangePassword,
}: {
  email: string;
  onChangePassword: () => void;
}) {
  const engine = useAccountSync();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    // Saving is asynchronous. Do not silently discard unsent results on logout.
    if (engine.getSnapshot().pending > 0) {
      setError(
        "Des modifications attendent leur enregistrement. Réessaie la synchronisation avant de te déconnecter.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { error: authError } = await getSupabase().auth.signOut({ scope: "local" });
      if (authError) throw authError;
    } catch {
      setError("Déconnexion impossible. Réessaie.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="no-print flex flex-wrap items-center justify-end gap-3 border-b bg-white px-4 py-2 text-sm">
      <span className="break-all text-slate-600">{email}</span>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (engine.getSnapshot().pending)
            setError("Attends la fin de la synchronisation avant de changer ton mot de passe.");
          else onChangePassword();
        }}
      >
        Mot de passe
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void signOut()}>
        Se déconnecter
      </Button>
      {error && (
        <p role="alert" className="w-full text-right text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
