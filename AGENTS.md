# Workflow de développement

L'utilisateur a remplacé le travail direct sur `main` par le circuit suivant :

- `develop` : travail courant et previews Vercel.
- `main` : production, publiée uniquement après validation d'une pull request.
- Faire un commit après chaque changement terminé et vérifié, sur la branche de
  développement courante. Ne plus créer les commits de travail sur `main`.
- Ne pas fusionner dans `main`, promouvoir une Preview ou publier en production
  sans demande explicite de l'utilisateur pour cette publication.
- Ne pas pousser sans demande de l'utilisateur. La mise en place initiale de la
  branche distante `develop` et de la CI a été autorisée pour cette tâche.

L'utilisateur a choisi de partager le projet Supabase existant entre Preview,
développement local et production. Respecter ce choix. Tester l'interface avec
un compte de test/Luna, jamais en modifiant le dossier de Valentin. Les tests
automatisés utilisent leurs propres données fictives et une base locale.

Vérifications : `bun test`, `bun run typecheck`, puis `bun run build` lorsqu'une
compilation est nécessaire. Ne pas supprimer `bun.lock` : CI et Vercel installent
les versions verrouillées avec Bun 1.4.4.

Le guide utilisateur est dans `docs/DEVELOPPEMENT.md`.
