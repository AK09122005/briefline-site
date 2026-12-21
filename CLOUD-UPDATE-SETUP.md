# Run Briefline updates in the cloud (GitHub Actions)

This moves the 5-minute news update off your laptop and onto GitHub's servers, so
`briefline-news.web.app` keeps getting fresh stories even when your PC is off.

The workflow is already in this folder: `.github/workflows/update-news.yml`.
It fetches publisher feeds, rebuilds the site, deploys to Firebase Hosting,
mirrors to Cloudflare Pages, and commits the updated archive back to the repo.

You need to do four things once: create the repo, add two secrets, enable Actions.

---

## 1. Create the GitHub repository (public recommended)

1. Go to https://github.com/new
2. **Repository name:** `briefline-site`
3. **Visibility:** **Public** (important: on a *private* repo the 5-minute schedule
   would exceed the free Actions minutes; public repos get unlimited standard runners)
4. Do **not** tick "Add a README", ".gitignore" or a license.
5. Click **Create repository**.

## 2. Push this folder to that repo

In a terminal on this PC:

```powershell
cd "C:\Users\Mr. Kumawat\Documents\Default Project\briefline-site"
git init
git config user.name "Mr. Kumawat"
git config user.email "uniquegene09@gmail.com"
git add .
git commit -m "Briefline site + cloud updater"
git branch -M main
git remote add origin https://github.com/<YOUR-GITHUB-USERNAME>/briefline-site.git
git push -u origin main
```

A browser window will ask you to sign in to GitHub (Git Credential Manager).

- `GCP_SA_KEY` — Google Cloud service-account JSON key for the deployer
  `briefline-deployer@worldatlas-web-2026.iam.gserviceaccount.com` (roles:
  Firebase Hosting Admin + Service Account Token Creator). **Already configured**
  in this repo's GitHub secrets.
- `CLOUDFLARE_API_TOKEN` — optional; when present the workflow also mirrors the
  build to Cloudflare Pages (`briefline-news.pages.dev`). Without it, the mirror
  step is skipped and Firebase still deploys.
  Create at https://dash.cloudflare.com/profile/api-tokens →
  **Create Token** → **Create Custom Token** →
  `Account` → `Cloudflare Pages` → **Edit**, Account Resources: your account.

## 3. Add the secrets (already done for this repo)

Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

### a) `GCP_SA_KEY` (already set)

Create a service account key (if you ever need to rotate it):

```powershell
gcloud iam service-accounts keys create key.json `
  --iam-account briefline-deployer@worldatlas-web-2026.iam.gserviceaccount.com `
  --project worldatlas-web-2026
```

Paste the JSON contents as the secret value, then delete `key.json`.

### b) `CLOUDFLARE_API_TOKEN` (optional mirror)

1. Open https://dash.cloudflare.com/profile/api-tokens
2. **Create Token** → **Create Custom Token**
3. **Permissions:** `Account` → `Cloudflare Pages` → **Edit**
4. **Account Resources:** include your account (`Uniquegene09@gmail.com's Account`)
5. **Create token**, copy it, save it as the secret named `CLOUDFLARE_API_TOKEN`.

## 4. Enable and test

1. Repo → **Actions** tab → if prompted, click **I understand my workflows, go ahead and enable them**.
2. Open **Briefline news update** → **Run workflow** → **Run workflow** (manual test).
3. Wait ~2 minutes; the run should end green. Check:
   - https://briefline-news.web.app (new stories)
   - https://briefline-news.pages.dev (mirror)
4. After that it runs automatically every ~5 minutes.

## 5. Turn off the local updater (done)

Once a manual GitHub run succeeds, stop the PC tasks so both don't deploy:

```powershell
Disable-ScheduledTask -TaskName 'Briefline News Auto-Update'
```

(WorldAtlas keeps its own task; disable only if you move that project too.)

Re-enable later with:

```powershell
Enable-ScheduledTask -TaskName 'Briefline News Auto-Update'
```

## Notes

- GitHub's scheduler has a 5-minute minimum and can start runs a few minutes late
  under load; that is normal.
- The workflow commits `news-archive.json` and `news-seen.json` back to the repo so
  stories are never repeated. Commit messages carry `[skip ci]`.
- Never commit `.env`, tokens or keys — only the two repo secrets above.
- If you stop using GitHub Actions, re-enable the local task and `git pull` first.
