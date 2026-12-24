# Discord Server Cloner — ULTRA Edition v5.4

A fast, modular TypeScript CLI suite to clone, sync, back up, and restore Discord servers with live progress bars, rate-limit protection, Smart Resume checkpoints, multi-account switching, and bilingual UI support (English / Arabic).

## What's New in v5.4
- **Live Discord Client Fingerprint Sync**: Dynamically fetches Discord's current web `client_build_number` and modern Chrome headers at startup instead of sending the archived 2025 build number hardcoded in `discord.js-selfbot-v13`.
- **Pre-Flight REST Auth Verification**: Validates real Discord REST API authentication (`GET /users/@me`) immediately after login and before wiping or cloning — catching expired, revoked, or flagged tokens before a single request is wasted.
- **Fatal Auth Circuit-Breaker (`401` / `40002`)**: Instantly aborts cloning or wiping on `401: Unauthorized` or `40002: Account Verification Required` instead of firing hundreds of failing requests (preventing Cloudflare IP bans and fixing the `0 ?? 401` retry bug).
- **Full TypeScript Strict Compatibility**: Clean `tsc --noEmit` build with zero errors across `discord.js-selfbot-v13@3.7.x` and Node.js 20.18+.

## Core Features
- **Full Wipe & Clone / Smart Sync / Append Modes**
- **Interactive Server Picker** (numbered list with `[OWNER]` / `[ADMIN]` badges or direct Server ID)
- **Live Progress Bars + Real-Time Rate-Limit Shield** with **Smart Resume (`[R]`)** checkpoints
- **Multi-Account Switcher (`[A]`)** stored locally in `accounts.json` (git-ignored)
- **Offline JSON Backup Manager** with optional Base64 asset embedding
- **Dry-Run Structure Tree Preview** before making any changes
- **Server Wipe Tool (`[W]`)** — Full wipe or remove `___hidden___` channels only

## Requirements
- **Node.js `v20.18.0` or newer** (required by `discord.js-selfbot-v13@3.7.x` and `undici@7`)
- A valid Discord User Token (recommended: use a secondary/alt account)

## Quick Start

### Windows
Double-click `start.bat`, or run in terminal:
```bash
npm install
npm start
```

### Linux / macOS / GitHub Codespaces
```bash
npm install
npm start
```

## Security Notice
- Never share or commit `accounts.json`, `.env`, `backups/`, or `logs/`. All of them are excluded in `.gitignore`.
- Using automated user accounts (selfbots) violates Discord's Terms of Service. Use responsibly and at your own risk.
