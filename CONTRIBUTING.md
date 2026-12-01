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
git push -u origin feat/your-change
```

Open a pull request to `main`, describe the behavior and verification, and ask a teammate to review. Keep provider secrets, SQLite data and uploaded résumés out of the repository. Only the repository owner or an administrator can invite additional collaborators under Settings → Collaborators.
