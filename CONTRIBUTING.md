# Team workflow

Clone the team repository and follow the setup in the README. Use a separate local account for manual QA and fictional records for shared evidence.

```sh
git switch main
git pull --ff-only
git switch -c feat/your-change
npm ci
```

Run `npm test` and `npm run build` before opening a pull request. Exercise the modified route once in a browser. When changing the schema, run `npm run db:generate`, inspect the SQL, and commit both the migration and its metadata. Preserve published migrations.

```sh
git add <changed-files>
git commit -m "Describe the user-visible change"
```

Before every push, fetch the team's latest commits and inspect your branch and its base.

```sh
git fetch origin --prune
git status --short --branch
git log --left-right --oneline HEAD...origin/main
```

If the feature branch already exists on GitHub, also compare `HEAD...origin/feat/your-change` using the actual branch name. A `>` marks a commit present only on the remote side. Fast-forward with `git merge --ff-only <remote-branch>` when possible. When both sides have commits, merge the remote changes into your working branch, resolve any conflicts, and rerun the affected checks. If GitHub rejects a push because someone pushed in the meantime, fetch and repeat the comparison.

```sh
git push -u origin feat/your-change
```

Open a pull request to `main`, describe the behavior and verification, and ask a teammate to review. Keep provider secrets, SQLite data and uploaded résumés out of the repository. Only the repository owner or an administrator can invite additional collaborators under Settings → Collaborators.
