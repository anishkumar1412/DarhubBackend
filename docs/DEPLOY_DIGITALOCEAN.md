# Auto-deploy to the DigitalOcean droplet

Every push to `main` runs [.github/workflows/deploy-backend.yml](../.github/workflows/deploy-backend.yml): the unit tests
run on GitHub, and if they pass GitHub logs in to the droplet over SSH and runs [deploy.sh](../deploy.sh) (git pull,
`npm ci` only when the packages changed, `pm2 restart`, a `/health` check, automatic rollback when the app does not
come back).

## One-time setup

### 1. A separate Linux user for deployments (droplet console, as root)
```bash
adduser deploy                       # choose a password, press Enter through the name questions
chown -R deploy:deploy /var/www
su - deploy -c "node -v && pm2 -v"   # both must print a version; "command not found" = node/pm2 are only installed for root
```

### 2. Run the app under that user's pm2
pm2 keeps one process list per Linux user, and the deploy logs in as `deploy`.
```bash
pm2 stop 5                                   # root: the current copy (use your own id from `pm2 list`)
su - deploy
cd /var/www/DarhubBackend
pm2 start server.js --name darhub-backend
curl http://127.0.0.1:5678/health            # {"status":"ok",...}
pm2 save
exit
pm2 startup systemd -u deploy --hp /home/deploy   # root: run the line it prints, if any
su - deploy -c "pm2 save"
pm2 delete 5 && pm2 save                     # root: remove the old copy so it cannot start twice after a reboot
```
If the new copy does not start, `pm2 start 5` (as root) brings the old one back.

### 3. SSH key for GitHub (as `deploy`)
```bash
su - deploy
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" -C "github-actions"
cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
cat ~/.ssh/github_deploy      # copy everything from BEGIN to END into the GitHub secret below
rm ~/.ssh/github_deploy       # then delete the private key from the server
```
The private key is a password: never paste it in chat, e-mail or code.

### 4. GitHub secrets
Repository -> Settings -> Secrets and variables -> Actions -> New repository secret:

| Name | Value |
|---|---|
| `DROPLET_HOST` | the droplet's public IP |
| `DROPLET_USER` | `deploy` |
| `DROPLET_SSH_KEY` | the whole private key, BEGIN and END lines included |

Optional: Settings -> Environments -> `production` -> "Required reviewers" makes every deploy wait for an approval click.

### 5. First deploy
Commit and push `deploy.sh`, `.gitattributes` and `.github/workflows/deploy-backend.yml` to `main`, then watch the
**Actions** tab. The server's own `.env` is never touched by a deploy.

## When a deploy fails (open the red run and read its last lines)

| Message | Fix |
|---|---|
| `Permission denied (publickey)` | The `DROPLET_SSH_KEY` secret is incomplete: paste it again, BEGIN and END lines included. |
| `files on the server were edited by hand` | `git status` in `/var/www/DarhubBackend`; commit, discard (`git checkout -- file`) or stash the edit. |
| `did not become healthy` | The new code failed to start; it was rolled back. See `pm2 logs darhub-backend`. |
| `detected dubious ownership` | `chown -R deploy:deploy /var/www/DarhubBackend` (as root). |
| `pm2: command not found` | pm2 is not on the `deploy` user's PATH: install it for that user or system-wide. |

Roll back by hand (as `deploy`): `cd /var/www/DarhubBackend && git reset --hard <older-commit> && pm2 restart darhub-backend`
(`git log --oneline` lists the commits).

## Database changes

A deploy does not change the database. Schema changes (migrations or the SQL files in `db/sql/manual/`) are applied
separately, before the code that needs them is pushed. Running `npm run db:migrate` automatically from `deploy.sh` makes
sense once the database has a migration history (docs/DATABASE.md, "Existing database").
