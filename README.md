# Endless API Client

A Windows command-line client for authorized Endless users. It talks to the Endless API and provides account, profile, messaging, presence, game spoofing, achievement, party, and feedback tools.

> **Access:** For Endless users with an authorized API key and valid Xbox Live (XBL) tokens. Never share your API key, tokens, or `data\credentials.json`.

> This is not malware or a key-sharing tool. It only sends requests to the Endless API Worker.

## Requirements

- Windows
- Node.js 18+ to run from source; Node.js 22+ to build the exe
- An Endless API key
- XBL tokens for the accounts you want to use

## Quick start

**Exe:** put `EndlessAPI.exe` in its own folder and run it. See [EXE.md](./EXE.md).

**Source:**

```powershell
node app.js
```

On launch:

1. Enter your **API key** (masked). It is **never saved**, so you enter it every launch.
2. If no account is saved, enter an **XBL token**. Accounts are renamed to their real Xbox username automatically.
3. Type a menu number. Actions apply to the accounts shown under **ACTIVE ACCOUNTS**.

There are no confirmation prompts; actions run immediately.

## Menu

| Group | # | Option |
| --- | --- | --- |
| Accounts | 1 | Manage accounts (add, list, select, rename, remove) |
| | 13 | Change API key (not saved to disk) |
| Profiles & Social | 2 | View my profiles |
| | 3 | Send a message |
| | 4 | Look up a username |
| | 7 / 8 | Edit bio / location |
| | 16 | Set profile picture |
| Presence | 5 / 6 | Appear online / offline |
| | 17 | Spoof game |
| Games | 9 | Unlock achievements (search by name or enter IDs) |
| | 15 | Game achievements (browse and scan the title list) |
| | 18 | Custom games (Title ID + SCID) |
| | 19 | Game search |
| Party | 10 / 14 | Invite to party / set party privacy |
| Feedback | 11 / 12 | Look up feedback types / submit a report |

## Games and achievements

An achievement unlock needs a **Title ID**, an **SCID**, and an **Achievement ID**. The app finds them for you.

### Game search (19)

Type a game name and pick from the Microsoft Store results (DLC is hidden). The app then looks up:

- **Title ID** from the store product
- **SCID** and the **achievement list** from the server (the SCID is calculated from the Title ID if the server doesn't return one)
- **Achievement count and total gamerscore**

From the result screen you can unlock achievements or save the game to your custom games.

### Game achievements (15)

Browse the full game list, 20 per page.

- Number: pick a game
- `N` / `P`: next / previous page; `G5`: go to page 5
- Any text: filter the list; `C` clears the filter
- `A`: show only games found to have achievements
- **Scan all games:** checks every game for achievements and saves the result to `data\achievement-games.json`. It retries on rate limits and can be stopped with Ctrl+C and resumed later.

The list comes from `data\titles-with-scid.csv` (`titleId,name,scid`), or `data\titles.csv` (`titleId,name`) if that is missing. Without an SCID column, the SCID is calculated as `00000000-0000-0000-0000-0000` plus the Title ID in 8 hex digits.

### Custom games (18)

Add your own game with a name, Title ID and SCID (leave the SCID blank to calculate it), remove games, or unlock achievements for one. They are saved in `data\custom-games.json`, appear at the top of the game list marked with `*`, and override list entries with the same Title ID.

### Unlocking

- Choose a single achievement or **Unlock ALL**.
- Requests go out one at a time. On "too many requests" the app waits and retries; failed achievements are retried, and the summary shows the failure reasons.
- Each run saves a log to `data\achievement-unlock-*.json`.
- The server only returns achievements for titles it knows. Unknown games show 0 achievements or an error.

### Spoof game (17)

Pick a game from the same paged list (or enter a Title ID of 8+ digits) to show it as your current game on the selected accounts. The SCID is shown for reference.

## Files

Everything is stored in a `data` folder next to the exe (or next to `app.js` when run from source). Nothing is written to `%LOCALAPPDATA%` or `%APPDATA%`.

```text
EndlessAPI.exe
data\
  credentials.json            saved XBL accounts (plain JSON, no API key)
  titles-with-scid.csv        game list: titleId,name,scid
  titles.csv                  fallback game list: titleId,name
  custom-games.json           your custom games
  achievement-games.json      scan results
  achievement-unlock-*.json   unlock logs
```

Files from older versions sitting next to the exe are moved into `data` automatically. `credentials.json` contains readable XBL tokens, so keep the folder private. Old DPAPI-encrypted credential files are still read and rewritten as plain JSON.

## Build the exe

```powershell
npm.cmd run build:exe
```

Output: `dist\EndlessAPI.exe` (Node 22, Windows x64). Use `npm.cmd` if PowerShell blocks `npm`. Close any running exe first, or the build fails with `EPERM ... unlink`.

The exe checks the latest public GitHub Release at startup. If a newer `vX.Y.Z` release exists, it downloads `EndlessAPI.exe`, verifies the SHA-256 digest, replaces itself after exit, and restarts. Keep it in a folder your Windows user can write to.

The GitHub Actions workflow publishes the exe when a `vX.Y.Z` tag is pushed:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

The release repository must be public for the updater to work without an embedded token. Remove credentials and account databases from the repository and its history before publishing.

## Feedback reports

Choose a selected account with an XBL token, resolve a Gamertag or XUID, and pick a feedback type. The report is sent immediately. **All of the above** sends every category as an array in `feedbackType`, which the Worker must accept. Only report genuine policy violations.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Crashes right after loading | Delete a 0-byte or unreadable `data\credentials.json` |
| Every unlock fails | Read the `Reason` line: wrong API key, expired XBL token, wrong IDs, or rate limiting |
| Game shows 0 achievements | The server doesn't know that title; try Game search (19) or a custom entry with the correct SCID |
| Game list is empty | Put `titles-with-scid.csv` or `titles.csv` in the `data` folder |
| Garbled symbols | Use Windows Terminal or run `chcp 65001` |
