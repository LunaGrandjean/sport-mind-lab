# Connexion Supabase

L'application utilise Supabase Auth (e-mail et mot de passe) et une table privée
`account_data`. Chaque ligne appartient à un seul utilisateur `auth.users`.
Les sportifs, résultats, séances et bilans sont dans son document JSON.
Les règles RLS s'appliquent aux lectures comme aux écritures.

## 1. Initialiser la base

Dans le projet Supabase **sport-mind-lab**, ouvrir **SQL Editor**, créer une
requête et exécuter une seule fois le contenu de :

`supabase/migrations/202612280001_private_accounts.sql`

La migration crée la table, les règles d'accès et la fonction d'enregistrement.
Elle n'importe aucun sportif et ne crée aucun compte.

## 2. Configurer l'authentification

Dans **Authentication** :

- Laisser activée la connexion **Email / Password**.
- Désactiver les inscriptions publiques (**Allow new users to sign up**) :
  les comptes sont créés par l'administratrice.
- Régler la longueur minimale des mots de passe à **12 caractères**.
- Dans **URL Configuration**, mettre comme **Site URL** :
  `https://sport-mind-lab.vercel.app`.
- Ajouter comme **Redirect URLs** :
  `https://sport-mind-lab.vercel.app/**` et `http://localhost:5173/**`
  (le second sert uniquement aux essais locaux).

La réinitialisation renvoie vers `/?reset-password=1` sur le site ayant demandé
le lien. L'écran permet ensuite de choisir un nouveau mot de passe. Un utilisateur
déjà connecté peut aussi le changer via le bouton **Mot de passe**.

## 3. Variables de l'application

Copier `.env.example` vers `.env.local` et renseigner :

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
```

Le fichier `.env.local` est ignoré par Git. Ces deux variables sont publiques ;
aucune clé `service_role`, `secret` ou clé SMTP ne doit être placée dans une
variable `VITE_*`.

Dans **Vercel → sport-mind-lab → Settings → Environment Variables**, ajouter les
mêmes variables pour **Production**, **Preview** et **Development**, puis
redéployer l'environnement concerné. L'utilisatrice a choisi de partager la base
Supabase existante entre ces environnements : utiliser le compte Luna pour les
essais. Le [guide développement](DEVELOPPEMENT.md) décrit le circuit de publication.
En production, une configuration absente affiche un écran d'indisponibilité,
sans basculer silencieusement vers des données locales.

## 4. Créer le compte de Valentin

Dans **Authentication → Users → Add user → Create new user** :

1. Utiliser son adresse e-mail et un mot de passe temporaire solide.
2. Confirmer l'adresse uniquement après avoir vérifié qu'elle lui appartient
   (l'option d'auto-confirmation évite l'envoi d'une invitation avant le SMTP).
3. Copier son **User UID**. Ce n'est pas son adresse e-mail.

Ne pas ajouter Valentin aux administrateurs de l'organisation Supabase.
Son compte utilisateur dans l'application suffit.

## 5. Importer la sauvegarde une seule fois, comme administratrice

Cette méthode importe le fichier directement pour le compte choisi, sans se
connecter dans l'application avec le mot de passe de Valentin.

```powershell
bun scripts/prepare-supabase-import.ts --user-id "SON-UUID-SUPABASE" --input "C:\chemin\sauvegarde.json" --output "import-valentin.private.sql"
```

Ouvrir le fichier SQL généré et exécuter son contenu dans **SQL Editor**.
Le script valide les données et les références aux sportifs, conserve les
identifiants existants et applique les règles historiques des notes CPS.
Il refuse l'import si le compte contient déjà une ligne, pour ne pas écraser
des résultats enregistrés depuis. Tout est exécuté dans une transaction.

Le SQL généré contient les données personnelles du fichier : le garder comme
une sauvegarde privée. Les fichiers `*.private.sql` sont ignorés par Git.
Le script refuse de remplacer un fichier SQL déjà présent.

L'import JSON depuis l'application reste également disponible pour le compte
connecté : il ajoute les éléments manquants sans supprimer les données existantes,
et conserve les enregistrements déjà présents en cas d'identifiant identique.
Il ne faut pas importer la sauvegarde de Valentin depuis un autre compte.

## 6. E-mails de réinitialisation

Le SMTP de test Supabase envoie uniquement aux adresses autorisées de
l'organisation. Configurer un SMTP personnalisé pour les utilisateurs réels.
La connexion avec le mot de passe initial fonctionne indépendamment du SMTP.

Exemple avec Brevo (offre gratuite, à vérifier au moment de la configuration) :

1. Créer un compte et faire valider l'expéditeur et l'accès aux e-mails
   transactionnels par Brevo.
2. Dans Brevo, ouvrir **SMTP & API → SMTP** et générer une **clé SMTP**.
3. Dans Supabase, ouvrir les réglages **Authentication → SMTP** et renseigner
   l'expéditeur, l'hôte `smtp-relay.brevo.com`, le port `587`, le login SMTP et
   la clé SMTP. Le login peut être différent de l'adresse Gmail du compte.
4. Envoyer un vrai e-mail de réinitialisation à un compte de test, ouvrir le lien
   et vérifier le changement de mot de passe avant de livrer à Valentin.

Gmail/Outlook ne permettent pas d'authentifier leur domaine à ton nom. Brevo
documente un remplacement de l'expéditeur par son domaine pour ces adresses ;
vérifier le comportement et la délivrabilité lors de l'activation du compte.
Un domaine personnel authentifié reste préférable à terme. Aucun secret SMTP
ne doit être ajouté au dépôt ou envoyé dans le chat.

## Synchronisation et limites

- Le navigateur charge uniquement le dossier du compte connecté. Les anciennes
  données locales et les données de démonstration ne sont jamais importées
  automatiquement dans un compte.
- Les modifications sont appliquées en base sous verrou, par enregistrement et
  par champ, pour préserver les ajouts faits depuis un autre navigateur.
  Si deux appareils modifient le même champ, la dernière écriture reçue gagne.
- Le dossier est actualisé au retour sur l'onglet et toutes les 30 secondes
  lorsque celui-ci est visible.
- Les modifications en attente sont conservées dans un brouillon de l'onglet,
  séparé par identifiant de compte. Une erreur affiche **Réessayer** et permet
  d'exporter une sauvegarde. La déconnexion est empêchée tant qu'il reste des
  modifications en attente. Éviter de fermer un onglet non synchronisé.
- L'historique principal des résultats est synchronisé ; les préférences et
  historiques internes des exercices HTML restent locaux. L'historique CPS
  local est séparé par compte pour éviter de mélanger deux utilisateurs.
- L'administratrice du projet Supabase conserve l'accès à la base. Les comptes
  de l'application n'accèdent qu'à leurs propres données.

## Vérification

```powershell
bun test tests/supabase-accounts.test.ts
```

Ces tests exécutent la migration dans PostgreSQL via PGlite : accès anonyme
refusé, isolation des comptes, import, modifications depuis deux navigateurs,
reprise après une panne et absence de doublons lors d'une nouvelle tentative.
Ils ne modifient jamais le projet Supabase distant.

Après configuration, tester avec deux comptes fictifs et deux navigateurs :
création d'un sportif, enregistrement d'un résultat, consultation sur le second
navigateur avec le même compte, puis vérification que l'autre compte reste vide.

Documentation :

- https://supabase.com/docs/guides/getting-started/quickstarts/reactjs
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/auth/auth-smtp
- https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP
- https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication
