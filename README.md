# Kingfall

3D online chess for family play. Full FIDE rules, chess clocks, a ranked ladder for each clock speed, and bots at
four levels. Works on phones (upright or sideways), tablets and computers.

The name, logo, piece art and board are original. Chess itself is public domain.

## Rules

Every rule in the FIDE Laws of Chess that applies to online play is in `packages/rules`:

* All piece moves, castling (both sides, with every "can't castle through check" condition), en passant and promotion
  to any piece.
* Check, checkmate and stalemate.
* Dead positions end the game as a draw (king vs king, king and minor piece vs king, same-colour bishops).
* Threefold repetition and the 50-move rule can be claimed; fivefold repetition and the 75-move rule end the game
  automatically. Repetition counts en passant only when the capture is really possible.
* Draw offers, resignation, and flag fall. Running out of time is a draw when the opponent has no way to ever
  checkmate (Article 6.9).

The engine passes the standard perft test positions (start position, Kiwipete and positions 3 to 5).

## Clocks and ladders

| Ladder | Clock | Notes |
| --- | --- | --- |
| Blitz | 3 min + 2 s a move | |
| Rapid | 10 min + 5 s a move | |
| Classical | 30 min + 20 s a move | |

A game is ranked only on one of those exact clocks with takebacks and hints off. Create table also offers Bullet,
5+0, 15+10, no clock, or any custom time, as casual games. The clock starts after White's first move and the
increment is added after each move.

Titles follow the rating: Pawn, Knight (1100), Bishop (1250), Rook (1400), Queen (1600), King (1800). Bot games never
change ratings. "Learn" tables (practice) can turn on hints and takebacks.

## What's in the repo

The layout follows Skyline Syndicate and Iron Horizon, so all the games deploy and talk to the launcher the same way.

| Package | What it is |
| --- | --- |
| `packages/rules` | The whole game as pure TypeScript: move generation, every draw rule, clocks, ladders, what each player sees, SAN, and the four bots. |
| `packages/server` | The game server (Node.js + [Colyseus](https://colyseus.io) 0.16): lobby with live tables and chat, tables with bots, spectators, reconnects, draw offers and takebacks, flag timers. Sends signed match results to the launcher and hands out LiveKit voice tokens. |
| `packages/client` | The web client (Vite + plain TypeScript): lobby with quick match per ladder and practice vs bots, create table, the CSS 3D board with hop and capture animations, flip and top view, clocks, move list, results, rankings and profile (board themes). Installs as a web app. |
| `packages/launcher-mock` | A stand-in for the Game Launcher, for local play, including OpenSkill ratings. |
| `docs/launcher-sync.md` | **The contract between this game and the Game Launcher**: player tokens, settings, stats, match results. |
| `deploy/` | One Dockerfile for game server plus client, and a LiveKit config for self-hosting voice. |

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

This starts the dev launcher on :4000, the game server on :2567 and the client on http://localhost:5173. Type a name
to sign in, then pick a ladder under Quick match or play a bot under Practice. Open a private window with another name
to play against yourself.

The game server reads its dev defaults from `packages/server/dev.env`. Copy `packages/server/.env.example` to
`packages/server/.env` to change them. Voice needs a LiveKit server; without one the mic button stays hidden.

## Test

```bash
npm run build
npm test
```

## Deploy behind the Game Launcher

Kingfall runs as its own container behind the launcher's proxy at `/play/kingfall/`.

```bash
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/kingfall/ -t kingfall .
```

The container serves the client and the WebSocket on port 2567 and keeps undelivered results in `/data`. Set
`LAUNCHER_JWKS_URL` (or `LAUNCHER_JWT_SECRET`), `LAUNCHER_API_URL`, `LAUNCHER_RESULT_SECRET` and, for voice,
`LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. See `docs/launcher-sync.md`.

## Bots

| Level | Rating (about) | How it plays |
| --- | --- | --- |
| Easy | 600 | Mostly random, but takes free pieces and mates when it sees them. |
| Normal | 1000 | Looks one move ahead, with some mistakes. |
| Hard | 1400 | Looks two moves ahead and follows captures to the end. |
| Expert | 1800 | Looks three moves ahead plus captures; thinks for up to about a second. |
