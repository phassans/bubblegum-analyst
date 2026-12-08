#!/usr/bin/env node
/**
 * Builds the Teams app package (manifest + icons) to upload in Teams: Apps → Manage your apps →
 * Upload an app (or Developer Portal → Apps → Import). It enables file attachments in the bot's
 * personal chat (`supportsFiles`), so spreadsheets attached in Teams reach the analyst.
 *
 *   TEAMS_APP_ID=… APP_URL=https://… node scripts/build-teams-app.mjs
 *   (or: node --env-file=.env.local scripts/build-teams-app.mjs)
 *
 * The bot id is read from the environment and never printed. Output: teams-app/build/bubblegum-analyst.zip
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const botId = process.env.TEAMS_APP_ID;
const appUrl = (process.env.TEAMS_APP_URL ?? process.env.APP_URL ?? "").replace(/\/+$/, "");
if (!botId) throw new Error("Set TEAMS_APP_ID (the bot's Microsoft App ID).");
if (!/^https:\/\//.test(appUrl)) throw new Error("Set APP_URL (or TEAMS_APP_URL) to the deployed https URL.");
const domain = new URL(appUrl).hostname;

// The Teams app's own id: fixed, so re-uploading updates the same app instead of adding another.
const TEAMS_APP_ID = "9a329a83-2c02-48ab-a377-3ccf8613a002";

const manifest = {
  $schema: "https://developer.microsoft.com/en-us/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
  manifestVersion: "1.17",
  // Teams only accepts an update with a higher version: TEAMS_APP_VERSION, or a new one per build (minutes since 2026).
  version: process.env.TEAMS_APP_VERSION ?? `1.1.${Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60_000)}`,
  id: TEAMS_APP_ID,
  developer: { name: "BubbleGum Analyst", websiteUrl: appUrl, privacyUrl: appUrl, termsOfUseUrl: appUrl },
  name: { short: "BubbleGum Analyst", full: "BubbleGum Analyst: ask your spreadsheets" },
  description: {
    short: "Ask questions about any spreadsheet; schedules, alerts and patrol.",
    full: "Attach a spreadsheet (Excel, CSV or OpenDocument) and ask about it in plain English. Answers are computed with SQL. Set up scheduled messages, alerts, and watches that patrol checks for you; findings arrive here with Useful, Not useful and Snooze buttons.",
  },
  icons: { color: "color.png", outline: "outline.png" },
  accentColor: "#E8466A",
  bots: [
    {
      botId,
      scopes: ["personal"],
      // Lets users attach files in the personal chat; the bot downloads them from Teams' short-lived URL.
      supportsFiles: true,
      isNotificationOnly: false,
      commandLists: [
        {
          scopes: ["personal"],
          commands: [
            { title: "What can you do?", description: "What the analyst can answer and set up" },
            { title: "Run patrol", description: "Check the latest data for problems now" },
            { title: "My watches", description: "List the watches patrol keeps on your data" },
          ],
        },
      ],
    },
  ],
  permissions: ["identity", "messageTeamMembers"],
  validDomains: [domain],
};

const out = path.join(root, "teams-app", "build");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
writeFileSync(path.join(out, "color.png"), png(192, colorIcon));
writeFileSync(path.join(out, "outline.png"), png(32, outlineIcon));
execFileSync("zip", ["-q", "-j", path.join(out, "bubblegum-analyst.zip"), ...["manifest.json", "color.png", "outline.png"].map((f) => path.join(out, f))]);
console.log(`Built ${path.relative(root, path.join(out, "bubblegum-analyst.zip"))} for ${domain} (app ${TEAMS_APP_ID}).`);

/** Brand-pink tile with a white speech bubble. */
function colorIcon(x, y, size) {
  const pink = [232, 70, 106, 255];
  const white = [255, 255, 255, 255];
  const c = size / 2;
  const inBubble = (x - c) ** 2 / 62 ** 2 + (y - c + 8) ** 2 / 50 ** 2 <= 1;
  const inTail = y > c + 30 && y < c + 62 && x > c - 46 && x < c - 14 && x - (c - 46) > (y - (c + 30)) * 0.4;
  const inDot = [-26, 0, 26].some((dx) => (x - c - dx) ** 2 + (y - c + 8) ** 2 <= 9 ** 2);
  if (inDot) return pink;
  return inBubble || inTail ? white : pink;
}

/** White outline of the bubble on transparent, as Teams requires for the 32x32 icon. */
function outlineIcon(x, y, size) {
  const c = size / 2;
  const r = (x - c) ** 2 / 12 ** 2 + (y - c + 1) ** 2 / 10 ** 2;
  return r <= 1 && r >= 0.62 ? [255, 255, 255, 255] : [0, 0, 0, 0];
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) raw.set(pixel(x, y, size), y * (size * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
