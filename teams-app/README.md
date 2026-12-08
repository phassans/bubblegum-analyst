# Teams app package

Teams only shows the attach (paperclip) button in a bot chat when the app's manifest has `supportsFiles: true`.
This builds that package: manifest, a 192×192 color icon and a 32×32 outline icon.

```bash
TEAMS_APP_ID=<the bot's Microsoft App ID> APP_URL=https://bubblegum-analyst.vercel.app node scripts/build-teams-app.mjs
# → teams-app/build/bubblegum-analyst.zip
```

Upload it in Teams: **Apps → Manage your apps → Upload an app → Upload a custom app** (or Developer Portal →
Apps → Import app). The Teams app id is fixed in the script, so uploading again updates the same app.
`TEAMS_APP_ID` must be the same bot id the deployed app uses (its `TEAMS_APP_ID` variable), or the app will
open a chat with a bot that never answers.

Attached files are downloaded from Teams' short-lived URL, loaded exactly like a web upload (they appear in
the web data panel), and the analyst replies with a first look. Personal chat only, as Teams allows.
