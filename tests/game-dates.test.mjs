import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidPartialDate,
  readGameDatesFromForm,
  resolveReleaseYear,
  renderGameDateFields,
} from "../scripts/game-dates.mjs";

const emptyForm = new URLSearchParams();
const slots = ["firstKnown", "lastActivity", "releaseMilestone"];
for (const slot of slots) for (const key of ["date", "kind", "sourceUrl"]) emptyForm.set(`dates.${slot}.${key}`, "");

test("Accept year, month and day precision", () => {
  assert.equal(isValidPartialDate("2021"), true);
  assert.equal(isValidPartialDate("2024-02"), true);
  assert.equal(isValidPartialDate("2024-02-29"), true);
  assert.equal(isValidPartialDate("2023-02-29"), false);
  assert.equal(isValidPartialDate("2024-13"), false);
  assert.equal(isValidPartialDate("2024-06-31"), false);
  assert.equal(isValidPartialDate("2025-00"), false);
  assert.equal(isValidPartialDate("2025-04-00"), false);
});

test("Blank form does not create empty dates", () => {
  assert.equal(readGameDatesFromForm(emptyForm), undefined);
});

test("Dates preserve event semantics, source and precision", () => {
  const form = new URLSearchParams(emptyForm);
  form.set("dates.firstKnown.date", "2022");
  form.set("dates.firstKnown.kind", "announcement");
  form.set("dates.firstKnown.sourceUrl", "https://example.com/game");
  form.set("dates.lastActivity.date", "2024-05");
  form.set("dates.lastActivity.kind", "devlog");
  form.set("dates.releaseMilestone.date", "2025-03-02");
  form.set("dates.releaseMilestone.kind", "version_1_0");
  assert.deepEqual(readGameDatesFromForm(form), {
    firstKnown: { date: "2022", kind: "announcement", sourceUrl: "https://example.com/game" },
    lastActivity: { date: "2024-05", kind: "devlog" },
    releaseMilestone: { date: "2025-03-02", kind: "version_1_0" },
  });
});

test("Reject partial date without kind or with URL of wrong protocol", () => {
  const missingKind = new URLSearchParams(emptyForm);
  missingKind.set("dates.firstKnown.date", "2022");
  assert.throws(() => readGameDatesFromForm(missingKind), /тип події/);
  missingKind.set("dates.firstKnown.kind", "announcement");
  missingKind.set("dates.firstKnown.sourceUrl", "http://example.com");
  assert.throws(() => readGameDatesFromForm(missingKind), /HTTPS/);
});

test("Full release populates legacy year but version 1.0 does not", () => {
  assert.equal(resolveReleaseYear(null, { releaseMilestone: { date: "2025-06", kind: "full_release" } }), 2025);
  assert.equal(resolveReleaseYear(null, { releaseMilestone: { date: "2025-06", kind: "version_1_0" } }), null);
  assert.throws(() => resolveReleaseYear(2024, { releaseMilestone: { date: "2025", kind: "full_release" } }), /суперечить/);
});

test("Editor dates render with safe escaped content", () => {
  const html = renderGameDateFields({ firstKnown: { date: "2021", kind: "announcement", sourceUrl: 'https://example.com/?q="<x>' } });
  assert.match(html, /dates\.firstKnown\.date/);
  assert.match(html, /dates\.lastActivity\.date/);
  assert.ok(!html.includes('value="https://example.com/?q="<x>"'));
});
