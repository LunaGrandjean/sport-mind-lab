# Tester avant de publier

## Organisation choisie

| Usage                      | Branche Git | Environnement Vercel | Adresse                           |
| -------------------------- | ----------- | -------------------- | --------------------------------- |
| Site utilisé par Valentin  | `main`      | Production           | https://sport-mind-lab.vercel.app |
| Essais en ligne            | `develop`   | Preview              | Lien de branche fourni par Vercel |
| Travail sur cet ordinateur | `develop`   | Development / local  | http://localhost:5173             |

Sur Vercel, **Development** désigne les variables pour le travail local.
Le site de test accessible en ligne utilise **Preview**.

Par choix de l'utilisatrice, les trois environnements utilisent le **même projet
Supabase**. Les modifications de code sur `develop` ne changent pas le site de
production, mais les données créées/modifiées restent dans la base partagée.
Utiliser le compte Luna pour les essais. Les règles d'accès continuent à séparer
les dossiers de chaque compte. Les tests automatiques ne touchent pas cette base.

## Réglages Vercel

Conserver un seul projet Vercel, relié au dépôt
`LunaGrandjean/sport-mind-lab` :

1. Vérifier que la **Production Branch** est `main`.
2. Autoriser les déploiements Git de `develop` : Vercel les traite comme Preview.
3. Pour `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY`, cocher
   **Production**, **Preview** et **Development**. Les valeurs sont identiques
   pour l'instant, conformément au choix de partager la base.
4. Après le premier déploiement Preview, ouvrir **Deployments**, sélectionner le
   déploiement de `develop`, puis copier son lien de branche stable. Garder ce
   lien comme favori « Sport Mind Lab — TEST ».
5. Si un lien de Preview demande de se connecter à Vercel, utiliser le compte
   autorisé au projet. Ne pas désactiver la protection du site pour contourner
   ce contrôle.

La configuration `vercel.json` conserve `bun.lock`. Une version testée et une
version publiée installent ainsi les mêmes dépendances. Les vérifications locales
et GitHub utilisent Bun 1.4.4 ; Vercel utilise le Bun fourni dans son environnement
de compilation et refuse de modifier le verrouillage des dépendances.

## Réglages Supabase pour la Preview

La connexion avec e-mail/mot de passe fonctionne sur le domaine Preview avec les
mêmes comptes. Pour tester aussi les e-mails de réinitialisation :

- Conserver **Site URL** à `https://sport-mind-lab.vercel.app`.
- Dans **Authentication → URL Configuration → Redirect URLs**, ajouter
  `https://ADRESSE-DE-BRANCHE-DEVELOP.vercel.app/**` en remplaçant le domaine par
  le véritable lien de branche Vercel.
- Conserver `http://localhost:5173/**` pour les essais locaux.

## Réglages GitHub : protéger main

La branche `main` doit être protégée côté GitHub pour empêcher un push direct
depuis un autre ordinateur ou depuis l'interface GitHub.

Dans le dépôt → **Settings → Branches → Add classic branch protection rule** :

1. **Branch name pattern** : `main`.
2. Cocher **Require a pull request before merging**.
3. Pour pouvoir travailler seule, ne pas exiger d'approbation par une autre
   personne. La validation consiste à tester la Preview puis à fusionner la PR.
4. Cocher **Require status checks to pass before merging** et sélectionner
   **Tests, types et compilation** après son premier passage dans GitHub Actions.
5. Cocher **Require branches to be up to date before merging**.
6. Cocher **Do not allow bypassing the above settings** si proposé, pour appliquer
   la règle aussi à l'administratrice.
7. Laisser les force-push et suppressions de branche interdits.

La vérification CI compile et exécute les tests ; elle ne remplace pas l'essai
visuel dans la Preview. Le déploiement de production démarre après la fusion.

Un hook local est fourni dans `scripts/git-hooks/pre-push`. Il bloque les pushes
directs vers `main` depuis ce clone. Pour l'activer sur un nouvel ordinateur :

```powershell
git config core.hooksPath scripts/git-hooks
```

Cette protection locale ne remplace pas celle de GitHub et peut être ignorée par
certains outils : configurer aussi la règle de branche ci-dessus.

## À chaque modification

Rester sur `develop` dans VS Code/Codex :

```powershell
git switch develop
git pull --ff-only
bun install --frozen-lockfile
bun run dev -- --port 5173
```

Quand la modification est terminée :

```powershell
bun run verify
git add chemin/du/fichier-modifie
git commit -m "Decrire la modification"
git push origin develop
```

Ouvrir ensuite la Preview Vercel de `develop`, vérifier que GitHub Actions est
vert et essayer l'exercice modifié. Le site de production reste sur `main`.

Une fois satisfaite :

1. Ouvrir https://github.com/LunaGrandjean/sport-mind-lab/compare/main...develop
2. Créer une **Pull request**, de `develop` vers `main`.
3. Vérifier les tests et le déploiement Preview.
4. Cliquer sur **Merge pull request** pour publier. Pour cette branche longue,
   préférer un commit de fusion plutôt qu'un squash, afin de garder un historique
   commun simple entre `develop` et `main`.
5. Attendre que le déploiement Production soit **Ready**, puis vérifier le site.
6. Ne pas supprimer `develop`. Après la publication, la remettre à jour :

```powershell
git fetch origin
git switch develop
git merge origin/main
git push origin develop
```

Pour une correction urgente, créer une branche dédiée depuis `main`, tester sa
Preview et passer également par une pull request avant publication. Réintégrer
ensuite la correction dans `develop`.

## Déploiement en échec

Un échec de vérification ou de Preview se corrige sur `develop`, suivi d'un
nouveau commit et d'un nouveau push. Ne pas fusionner la PR tant que les tests
ou la Preview échouent. Pour un problème découvert après publication, revenir
au déploiement précédent dans Vercel puis corriger via le même circuit.

Références :

- https://vercel.com/docs/git
- https://vercel.com/docs/environment-variables
- https://vercel.com/docs/package-managers
- https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
