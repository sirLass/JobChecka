#!/usr/bin/env node
/**
 * Turns a manually downloaded official warning / licensed-agency list into SQL
 * rows for the `warning_lists` table.
 *
 * Why manual: SEC/DMW/DOLE offer no documented public APIs, so a human
 * downloads the file (respecting each site's terms), then this script converts
 * it. Nothing here scrapes or fetches anything.
 *
 * Usage:
 *   node tools/import-warning-list.mjs <file.csv> \
 *     --list-name "DMW licensed agencies" \
 *     --source-url "https://dmw.gov.ph/..." > import.sql
 *
 * CSV rules: first row is a header. A column named entry, name, company, or
 * agency holds the raw name (required). Optional per-row columns list_name and
 * source_url override the flags.
 *
 * After generating: review import.sql, then run it in the Supabase SQL editor.
 * Duplicates are skipped with a NOT EXISTS guard on (list_name, entry_key).
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function usage() {
  console.error(
    `Usage: node tools/import-warning-list.mjs <file.csv> --list-name <name> --source-url <url>`,
  );
}

function parseArgs(argv) {
  const args = { file: null, listName: null, sourceUrl: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list-name") args.listName = argv[++i] ?? null;
    else if (arg === "--source-url") args.sourceUrl = argv[++i] ?? null;
    else if (arg === "--help" || arg === "-h") return null;
    else if (!arg.startsWith("--") && !args.file) args.file = arg;
  }
  return args;
}

/** Minimal RFC-4180-ish CSV parser: quoted fields, escaped quotes, newlines. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

/**
 * Same normalization as apps/web/lib/scam/tools.ts normalizeCompanyKey.
 * Keep the two in sync (that one runs at check time, this one at import time).
 */
export function normalizeCompanyKey(name) {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(
      /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|philippines|ph|phils)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args || !args.file || !args.listName || !args.sourceUrl) {
    usage();
    process.exit(1);
  }

  const rows = parseCsv(readFileSync(args.file, "utf8"));
  if (rows.length < 2) {
    console.error("CSV has no data rows.");
    process.exit(1);
  }

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const entryCol = header.findIndex((name) =>
    ["entry", "name", "company", "agency", "employer"].includes(name),
  );
  if (entryCol === -1) {
    console.error(
      "No entry column found (expected one of: entry, name, company, agency, employer).",
    );
    process.exit(1);
  }
  const listCol = header.indexOf("list_name");
  const urlCol = header.indexOf("source_url");

  const seen = new Set();
  const values = [];
  for (const row of rows.slice(1)) {
    const entry = (row[entryCol] ?? "").trim();
    if (!entry) continue;
    const listName = (listCol !== -1 ? row[listCol]?.trim() : "") || args.listName;
    const sourceUrl = (urlCol !== -1 ? row[urlCol]?.trim() : "") || args.sourceUrl;
    const key = normalizeCompanyKey(entry);
    if (!key) continue;
    const dedupeKey = `${listName}|${key}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    values.push(
      `  (${sqlString(listName)}, ${sqlString(sourceUrl)}, ${sqlString(key)}, ${sqlString(entry)})`,
    );
  }

  if (values.length === 0) {
    console.error("No usable entries found.");
    process.exit(1);
  }

  console.log(`-- Generated from ${args.file} on ${new Date().toISOString().slice(0, 10)}`);
  console.log(`-- ${values.length} entries; duplicates are skipped at insert time.`);
  console.log(
    "insert into warning_lists (list_name, source_url, entry_key, entry_raw)\nselect v.list_name, v.source_url, v.entry_key, v.entry_raw\nfrom (values",
  );
  console.log(values.join(",\n"));
  console.log(
    ") as v(list_name, source_url, entry_key, entry_raw)\nwhere not exists (\n  select 1 from warning_lists w\n  where w.list_name = v.list_name and w.entry_key = v.entry_key\n);",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
