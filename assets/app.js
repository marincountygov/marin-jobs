/* Job-class and published pay explorer, using public County Open Data only.
   The shell draws the cards (marinCard), and a job class's page (?job=) and the comparison (?compare=) (marinRecordPage). */
(() => {
  "use strict";
  const Core = window.MarinJobPayCore;
  const API_URL = "https://data.marincounty.gov/resource/w7uw-fvda.json?$limit=5000";
  const SOURCE = { text: "Job Classifications and Pay Rates, Marin County open data", href: "https://data.marincounty.gov/d/w7uw-fvda" };
  const CACHE_KEY = "marin-jobs-cache-v1";
  const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const usdCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const $ = (id) => document.getElementById(id);
  const list = $("job-results");
  const countEl = $("job-results-count");
  const jobList = $("job-list");
  const jobPage = $("job-page");
  const feedStatus = $("job-feed-status");
  const PAGE = 100; // cards drawn at a time: all of them together made a page of about 28,000 elements
  let rows = [];
  let view = []; // the rows that match the filters, in the chosen order; the list shows the first `shown` of them
  let shown = PAGE;
  let drawn = false; // the list on the page matches the filters and the sort
  let pages = null; // the job class's page and the comparison, once the rows have loaded
  let loading = false;

  function money(value, cents = false) {
    return Number.isFinite(value) ? (cents ? usdCents.format(value) : usd.format(value)) : "Not published";
  }

  function payRange(low, high, cents = false) {
    return low === high ? money(low, cents) : `${money(low, cents)}–${money(high, cents)}`;
  }

  function readCache(allowStale = false) {
    try {
      const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (!saved || !Array.isArray(saved.rows) || !saved.rows.length || !Number.isFinite(saved.savedAt)) return null;
      if (!allowStale && Date.now() - saved.savedAt > CACHE_TTL_MS) return null;
      return saved;
    } catch { return null; }
  }

  function saveCache(raw) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ rows: raw, savedAt: Date.now() })); }
    catch { /* Browsers may disable local storage. Live fetch still works. */ }
  }

  function setFeedStatus(text = "") {
    feedStatus.hidden = !text;
    feedStatus.textContent = text;
  }

  function reportError(text) {
    $("job-loading").hidden = true;
    $("job-error").hidden = false;
    $("job-error-text").textContent = text;
    countEl.textContent = "Unable to load job classes and pay rates.";
  }

  async function loadData(force = false) {
    if (loading) return;
    loading = true;
    $("job-error").hidden = true;
    $("job-loading").hidden = !jobList.hidden; // the list has its own line
    const cache = force ? null : readCache();
    if (cache) {
      try {
        renderRows(Core.normalizeRows(cache.rows));
        loading = false;
        return;
      } catch { /* A malformed cache should not prevent a fresh fetch. */ }
    }
    countEl.textContent = "Loading job classes and pay rates…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(API_URL, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw = await response.json();
      const parsed = Core.normalizeRows(raw);
      if (!parsed.length) throw new Error("No job classes returned");
      saveCache(raw);
      setFeedStatus();
      renderRows(parsed);
    } catch {
      const stale = readCache(true);
      if (stale) {
        try {
          renderRows(Core.normalizeRows(stale.rows));
          setFeedStatus("The live data feed could not be reached. Showing an older copy saved in this browser. Reload when connected for current rates.");
        } catch {
          reportError("Could not load the County Open Data feed or the saved copy. Check your connection and retry.");
        }
      } else {
        reportError("Could not load the County Open Data feed. Check your connection and retry.");
      }
    } finally {
      clearTimeout(timeout);
      loading = false;
    }
  }

  // The filter column is drawn by the shell from filters.json. This app supplies the choices (counted from the rows)
  // and does the matching; the column keeps the search, the choices, the address and the result message.
  const column = document.querySelector("[data-filter-column]");

  function facetOptions(field, labels, orderedValues) {
    const counts = new Map();
    rows.forEach((row) => {
      const value = String(row[field] ?? "");
      if (value) counts.set(value, (counts.get(value) || 0) + 1);
    });
    const values = orderedValues || Array.from(counts.keys()).sort((a, b) => Number(a) - Number(b));
    return values.filter((value) => counts.has(value)).map((value) => ({ value, label: labels[value] || value, count: counts.get(value) }));
  }

  // The column does the matching: filters.json names the row field each group looks at and the fields the search reads.
  function applyFilter() {
    drawn = Boolean(column?.setResults) && rows.length > 0 && !jobList.hidden;
    if (!drawn) return; // a job class's page is on show, or the column is not ready: the list is drawn when it is
    const matching = new Set(column.filter(rows).map((row) => row.id));
    view = rows.filter((row) => matching.has(row.id));
    shown = PAGE;
    drawList();
    column.updateCounts(rows);
    column.setResults(matching.size, matching.size ? `${matching.size} of ${rows.length} job classes` : undefined);
  }

  // The shell's Sort buttons: job title (az, za) or maximum yearly pay (high, low).
  function sortRows() {
    const choice = $("job-sort").value || "az";
    const direction = choice === "za" || choice === "high" ? -1 : 1;
    rows.sort((first, second) => {
      if (choice === "az" || choice === "za") return first.title.localeCompare(second.title, undefined, { numeric: true }) * direction;
      const va = first.max_yearly, vb = second.max_yearly;
      // Unpublished pay values sort last in either direction.
      if (va === null || vb === null) return (va === null) - (vb === null) || first.title.localeCompare(second.title);
      return (va - vb) * direction || first.title.localeCompare(second.title);
    });
  }

  /** Draws the first batch of the matching rows, or the next one when `more` is set, under what is already there. */
  function drawList(more = false) {
    const from = more ? shown - PAGE : 0;
    const html = view.slice(from, shown).map((row) => window.marinCard(cardOf(row), { compare: view.length > 1 && Boolean(row.job_class_code) })).join("");
    if (more) list.insertAdjacentHTML("beforeend", html);
    else list.innerHTML = html;
    const left = view.length - shown;
    $("job-more-row").hidden = left <= 0;
    if (left > 0) $("job-more-label").textContent = `Show more (${Math.min(PAGE, left)} of ${left.toLocaleString("en-US")} left)`;
  }

  function cardOf(row) {
    return {
      id: row.id,
      name: row.name,
      href: row.job_class_code ? `?job=${encodeURIComponent(row.job_class_code)}` : "",
      detail: row.job_class_code ? `Class code ${row.job_class_code}` : "",
      figures: [["Yearly pay", payRange(row.min_yearly, row.max_yearly)]],
    };
  }

  // What is on a job class's page; the shell draws it.
  function jobPageOf(row) {
    const record = document.createElement("pre");
    record.className = "job-record";
    record.textContent = JSON.stringify(row.raw, null, 2);
    return {
      name: row.name,
      facts: [
        ["Class code", row.job_class_code],
        ["Yearly pay", payRange(row.min_yearly, row.max_yearly)],
        ["Hourly pay", payRange(row.min_hourly, row.max_hourly, true)],
        ["Biweekly hours", row.hours_per_period],
        ["Pay steps", row.number_of_steps],
      ],
      sections: [
        row.steps.length
          ? { heading: "Pay steps", table: { head: ["Pay step", "Hourly", "Yearly"], rows: row.steps.map((step) => [`Step ${step.number}`, money(step.hourly, true), money(step.yearly)]) } }
          : { heading: "Pay steps", content: "No salary steps published for this class." },
        { heading: "Record", content: record },
      ],
      source: SOURCE,
      fileName: `marin-job-class-${row.job_class_code}`,
      download: ["csv", "json", "text", "html", "markdown"],
      formats: { csv: () => csvOf([row]), json: () => jsonOf([row]) },
    };
  }

  const stepOf = (row, number) => row.steps.find((step) => step.number === number);
  const COMPARE_FIELDS = [
    ["Class code", (row) => row.job_class_code],
    ["Biweekly hours", (row) => row.hours_per_period ?? "Not published"],
    ["Pay steps", (row) => row.number_of_steps],
    ["Minimum yearly", (row) => money(row.min_yearly)],
    ["Maximum yearly", (row) => money(row.max_yearly)],
    ["Minimum hourly", (row) => money(row.min_hourly, true)],
    ["Maximum hourly", (row) => money(row.max_hourly, true)],
    ...[1, 2, 3, 4, 5].map((number) => [`Step ${number} hourly`, (row) => money(stepOf(row, number)?.hourly ?? null, true)]),
    ...[1, 2, 3, 4, 5].map((number) => [`Step ${number} yearly`, (row) => money(stepOf(row, number)?.yearly ?? null)]),
  ];

  // The shell shows the list, a job class's page or the comparison, and says which. The list stays as it was behind a page,
  // so Back finds the same cards; it is drawn here only when the visit began on a page.
  function startPages() {
    if (pages) return;
    jobPage.addEventListener("marin-record-page", (event) => {
      if (event.detail.id === null && !event.detail.compare.length && !drawn) applyFilter();
    });
    pages = window.marinRecordPage({
      list: jobList,
      page: jobPage,
      param: "job",
      noun: ["job class", "job classes"],
      find: (id) => rows.find((row) => row.job_class_code === id),
      draw: jobPageOf,
      compare: { name: (row) => row.name, fields: COMPARE_FIELDS },
    });
  }

  // Everything the search can find in a class, lowercased: its words and its pay, as numbers and as formatted dollars.
  function searchTextFor(row) {
    return [row.title, row.job_class_code, row.hours_per_period, row.number_of_steps, row.min_yearly, row.max_yearly,
      row.min_hourly, row.max_hourly, ...row.steps.flatMap((step) => [step.hourly, step.yearly])]
      .filter((value) => value !== null && value !== undefined)
      .flatMap((value) => [String(value), typeof value === "number" ? numberFormat.format(value) : ""])
      .join(" ").toLowerCase();
  }

  function renderRows(parsed) {
    rows = parsed;
    $("job-loading").hidden = true;
    $("job-total").textContent = numberFormat.format(rows.length);
    $("job-pay-schedules").textContent = new Set(rows.map((row) => row.hours_per_period).filter((value) => value !== null)).size;
    $("job-step-patterns").textContent = new Set(rows.map((row) => row.number_of_steps)).size;
    const yearlyMaximums = rows.map((row) => row.max_yearly).filter((value) => value !== null);
    $("job-highest").textContent = yearlyMaximums.length ? money(Math.max(...yearlyMaximums)) : "Not published";
    $("job-summary").hidden = false;
    rows.forEach((row) => { row.searchText = searchTextFor(row); });

    const offer = () => {
      column.setOptions("titlegroup", facetOptions("titlegroup", {}, [...Core.TITLE_GROUPS, "Other"]));
      column.setOptions("payband", facetOptions("payband", Object.fromEntries([...Core.PAY_BANDS.map((item) => [item.value, item.label]), ["unknown", "Not published"]]), [...Core.PAY_BANDS.map((item) => item.value), "unknown"]));
      column.setOptions("hours", facetOptions("hours_per_period", {}));
      column.setOptions("steps", facetOptions("number_of_steps", {}));
      applyFilter();
    };
    sortRows();
    view = rows.slice();
    // The column is drawn once its own file has loaded, which can be before or after the rows arrive.
    if (column.setOptions) offer();
    else column.addEventListener("marin-filter-ready", offer, { once: true });
    startPages();
  }

  // Download CSV and JSON are the shell's action buttons (<marin-actions id="job-actions">): they hold the job classes that match.
  const nothingToDownload = () => Object.assign(new Error("No matches"), { marinMessage: "No job classes match. Change the filters first." });
  const matches = () => {
    if (!view.length) throw nothingToDownload();
    return view; // every match, drawn or not
  };
  const jsonOf = (records) => JSON.stringify(records.map((row) => row.raw), null, 2) + "\n";
  const csvOf = (records) => {
    const headers = ["Title", "Job class code", "Hours per biweekly period", "Number of steps", "Min yearly", "Max yearly", "Min hourly", "Max hourly",
      ...Array.from({ length: 5 }, (_, i) => `Hourly step ${i + 1}`), ...Array.from({ length: 5 }, (_, i) => `Yearly step ${i + 1}`)];
    // County data is not trusted as spreadsheet instructions. Prevent formula evaluation in Excel.
    const csvCell = (value) => {
      const text = String(value ?? "");
      const safe = /^[\s\u0000-\u001f]*[=+@-]/u.test(text) ? `'${text}` : text;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = records.map((row) => [row.title, row.job_class_code, row.hours_per_period, row.number_of_steps, row.min_yearly, row.max_yearly, row.min_hourly, row.max_hourly,
      ...Array.from({ length: 5 }, (_, i) => stepOf(row, i + 1)?.hourly ?? ""),
      ...Array.from({ length: 5 }, (_, i) => stepOf(row, i + 1)?.yearly ?? "")].map(csvCell).join(","));
    return [headers.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
  };
  function wireJobActions() {
    const wire = () => window.marinActions($("job-actions"), { formats: { csv: () => csvOf(matches()), json: () => jsonOf(matches()) } });
    if (window.marinActions) wire();
    else document.addEventListener("DOMContentLoaded", wire, { once: true });
  }

  // User controls; local state is never sent to the County data service.
  $("job-retry").addEventListener("click", () => loadData(true));
  // The order changed, so start the list again at the first batch.
  $("job-sort").addEventListener("marin-sort", () => { sortRows(); applyFilter(); });
  column.addEventListener("marin-filter-change", applyFilter);
  $("job-more").addEventListener("click", () => {
    const from = shown;
    shown += PAGE;
    drawList(true);
    // The button goes away with the last batch: move on to the first new class, not back to the top of the page.
    if ($("job-more-row").hidden) list.children[from]?.querySelector("h3 a")?.focus();
  });
  wireJobActions();

  // A link to a job class or a comparison does not show the list while the rows load.
  const asked = new URLSearchParams(window.location.search);
  jobList.hidden = asked.has("job") || asked.has("compare");
  // The shell draws the header first: the page of a job class changes the header's h1.
  if (document.readyState === "complete") loadData();
  else document.addEventListener("DOMContentLoaded", () => loadData(), { once: true });
})();
