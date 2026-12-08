#!/usr/bin/env node
// Writes search-index.json: every job class in the County's dataset, for MarinOS search (marin-os reads it through the
// "searchIndex" of this app in its catalog.json). The page itself reads the live dataset, not this file.
//
// An entry is { k kind, n title, c class code, h address under `base` }. Pay is left out: it changes, and the page has it.
//
//   node scripts/build-search-index.js           read the dataset and write the file
//   node scripts/build-search-index.js --check   check the saved file, without the network
const fs = require("node:fs");
const path = require("node:path");
const Core = require("../assets/job-pay-core.js");
const FILE = path.join(__dirname, "..", "search-index.json");
const BASE = "https://marincountygov.github.io/marin-jobs/";
// The address the page reads, so the two cannot differ.
const API_URL = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8").match(/const API_URL = "([^"]+)"/)[1];
const LIMIT = Number(new URL(API_URL).searchParams.get("$limit"));

// Opens the page with the name in its search box, like a card's Share link.
const address = (name) => `?q=${encodeURIComponent(name)}`;

function entriesFrom(rows) {
  return Core.normalizeRows(rows)
    .map((row) => ({ k: "Job class", n: row.title, ...(row.job_class_code ? { c: row.job_class_code } : {}), h: address(row.title) }))
    .sort((a, b) => a.n.localeCompare(b.n, "en", { numeric: true }) || (a.c || "").localeCompare(b.c || "", "en"));
}

function check(doc) {
  const problems = [];
  if (doc.base !== BASE) problems.push(`base is not ${BASE}`);
  if (!Array.isArray(doc.entries) || !doc.entries.length) problems.push("there are no entries");
  const names = new Set();
  for (const entry of doc.entries || []) {
    if (entry.k !== "Job class" || !entry.n || entry.h !== address(entry.n)) problems.push(`bad entry: ${JSON.stringify(entry)}`);
    if (names.has(`${entry.n} ${entry.c || ""}`)) problems.push(`listed twice: ${entry.n}`);
    names.add(`${entry.n} ${entry.c || ""}`);
  }
  return problems;
}

async function read() {
  const response = await fetch(API_URL, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`The dataset answered ${response.status}`);
  const rows = await response.json();
  if (rows.length >= LIMIT) throw new Error(`The dataset has reached the ${LIMIT} rows this app reads`);
  return rows;
}

async function main() {
  const checking = process.argv.includes("--check");
  const doc = checking
    ? JSON.parse(fs.readFileSync(FILE, "utf8"))
    : { schemaVersion: "1.0.0", title: "Marin Jobs search list", base: BASE, entries: entriesFrom(await read()) };
  const problems = check(doc);
  if (problems.length) throw new Error(`search-index.json has problems:\n  - ${problems.join("\n  - ")}`);
  if (!checking) fs.writeFileSync(FILE, `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`${checking ? "ok:" : "wrote"} search-index.json: ${doc.entries.length} entries`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
