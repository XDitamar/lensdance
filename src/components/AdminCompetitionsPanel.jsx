// src/components/AdminCompetitionsPanel.jsx
//
// Create and remove competitions, and switch their sign-up options (Grand Prix,
// second photographer) on or off, from /admin/registrations.
//
// A competition carries a name, the farm hosting it, a date range and a
// country. The country is what decides who is offered it: /register shows a
// visitor only the events in their own country, so a German rider is not
// invited to a show outside Tel Aviv. See src/lib/competitions.js.
//
// UPCOMING vs HISTORY. The list is split by date, and an event crosses over on
// its own the day after it ends — there is nothing to archive by hand. The same
// cutoff is what stops riders being offered a show that already happened.
//
// DELETING. Removing a competition removes the EVENT, not the sign-ups people
// submitted for it; those live in `registrations` and are cleared separately
// from the archive list on /admin/registrations. So a deleted competition never
// takes a deposit record with it by surprise.

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ANY_COUNTRY,
  COMPETITION_COUNTRIES,
  countryName,
  createCompetition,
  deleteCompetition,
  formatRange,
  hasEnded,
  updateCompetition,
} from "../lib/competitions";

const EMPTY = { name: "", farm: "", country: "IL", startDate: "", endDate: "", grandPrix: false, secondShooter: false };
const SWITCHES = ["grandPrix", "secondShooter"];

export default function AdminCompetitionsPanel({ competitions, onChanged }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) return setError(t("competitions.errors.name"));
    if (!form.startDate) return setError(t("competitions.errors.start"));
    // An end before the start is a typo, not a date range — catching it here
    // saves an event that would sort into the past the moment it is saved.
    if (form.endDate && form.endDate < form.startDate) {
      return setError(t("competitions.errors.range"));
    }
    setBusy(true);
    try {
      await createCompetition(form);
      setForm(EMPTY);
      setOpen(false);
      await onChanged();
    } catch (err) {
      setError(t("common.errorWithCode", { detail: err?.code || err?.message || "unknown" }));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (comp) => {
    if (!window.confirm(t("competitions.confirmDelete", { name: comp.name }))) return;
    setBusy(true);
    setError("");
    try {
      await deleteCompetition(comp.id);
      await onChanged();
    } catch (err) {
      setError(t("common.errorWithCode", { detail: err?.code || err?.message || "unknown" }));
    } finally {
      setBusy(false);
    }
  };

  const flip = async (comp, key, on) => {
    setBusy(true);
    setError("");
    try {
      await updateCompetition(comp.id, { [key]: on });
      await onChanged();
    } catch (err) {
      setError(t("common.errorWithCode", { detail: err?.code || err?.message || "unknown" }));
    } finally {
      setBusy(false);
    }
  };

  /* Clearing out finished events one ✕ at a time gets tedious after a season,
     so there is a single button for it. The confirmation states the count —
     "remove 7 finished competitions?" is a decision; "are you sure?" is not. */
  const finished = competitions.filter(hasEnded);
  const upcoming = competitions.filter((c) => !hasEnded(c));

  const removeFinished = async () => {
    if (finished.length === 0) return;
    if (!window.confirm(t("competitions.confirmDeleteFinished", { count: finished.length }))) return;
    setBusy(true);
    setError("");
    try {
      // Sequential rather than Promise.all: a partial failure then leaves a
      // clear picture of what did and did not go, instead of an unknown mix.
      for (const comp of finished) await deleteCompetition(comp.id);
      await onChanged();
    } catch (err) {
      setError(t("common.errorWithCode", { detail: err?.code || err?.message || "unknown" }));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <span style={s.eyebrow}>{t("competitions.title")}</span>
        <button type="button" style={s.addBtn} onClick={() => setOpen((v) => !v)}>
          {open ? t("common.cancel") : t("competitions.add")}
        </button>
      </div>

      {error && <div style={s.error} role="alert">{error}</div>}

      {open && (
        <form onSubmit={submit} style={s.form}>
          <FormRow label={t("competitions.nameLabel")}>
            {(id) => (
              <input id={id} style={s.input} value={form.name} onChange={set("name")}
                placeholder={t("competitions.namePlaceholder")} />
            )}
          </FormRow>

          <FormRow label={t("competitions.farmLabel")}>
            {(id) => (
              <input id={id} style={s.input} value={form.farm} onChange={set("farm")}
                placeholder={t("competitions.farmPlaceholder")} />
            )}
          </FormRow>

          <div style={s.pair}>
            <FormRow label={t("competitions.startLabel")}>
              {(id) => (
                <input id={id} style={s.input} type="date" value={form.startDate}
                  onChange={set("startDate")} />
              )}
            </FormRow>
            <FormRow label={t("competitions.endLabel")} hint={t("competitions.endHint")}>
              {(id) => (
                <input id={id} style={s.input} type="date" value={form.endDate}
                  min={form.startDate || undefined} onChange={set("endDate")} />
              )}
            </FormRow>
          </div>

          <FormRow label={t("competitions.countryLabel")} hint={t("competitions.countryHint")}>
            {(id) => (
              <select id={id} style={s.input} value={form.country} onChange={set("country")}>
                {COMPETITION_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code === ANY_COUNTRY ? t("competitions.anyCountry") : c.name}
                  </option>
                ))}
              </select>
            )}
          </FormRow>

          <fieldset style={s.options}>
            <legend style={s.label}>{t("competitions.optionsLabel")}</legend>
            {SWITCHES.map((key) => (
              <label key={key} style={s.option}>
                <input type="checkbox" style={s.box} checked={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.checked }))} />
                {t(`competitions.${key}`)}
              </label>
            ))}
            <p style={s.hint}>{t("competitions.optionsHint")}</p>
          </fieldset>

          <button type="submit" style={{ ...s.saveBtn, opacity: busy ? 0.6 : 1 }} disabled={busy}>
            {busy ? t("common.saving") : t("competitions.create")}
          </button>
        </form>
      )}

      {finished.length > 0 && !open && (
        <button type="button" style={s.clearBtn} onClick={removeFinished} disabled={busy}>
          {t("competitions.clearFinished", { count: finished.length })}
        </button>
      )}

      {/* Upcoming above, finished below. A competition moves between the two
          on its own the moment its last day passes — there is no "archive"
          button to remember to press, because the dates already say when an
          event is over. The same cutoff hides it from riders (see
          visibleCompetitions in src/lib/competitions.js). */}
      <div style={{ marginTop: 6 }}>
        {competitions.length === 0 && (
          <p style={s.empty}>{t("competitions.empty")}</p>
        )}

        {upcoming.length > 0 && (
          <div style={s.groupLabel}>{t("competitions.upcoming")}</div>
        )}
        {upcoming.map((comp) => <Row key={comp.id} comp={comp} past={false} t={t} busy={busy} onRemove={remove} onFlip={flip} />)}

        {finished.length > 0 && (
          <div style={s.groupLabel}>{t("competitions.history")}</div>
        )}
        {finished.map((comp) => <Row key={comp.id} comp={comp} past t={t} busy={busy} onRemove={remove} />)}
      </div>
    </div>
  );
}

/** One competition in the list. Identical in both sections; only dimmed when past. */
function Row({ comp, past, t, busy, onRemove, onFlip }) {
  return (
    <div style={{ ...s.row, opacity: past ? 0.62 : 1 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={s.rowName}>{comp.name}</div>
        <div style={s.rowMeta}>
          {[comp.farm, formatRange(comp), comp.country === ANY_COUNTRY
            ? t("competitions.anyCountry")
            : countryName(comp.country)]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {past && <span style={s.pastTag}>{t("competitions.past")}</span>}
        {/* Only an event still ahead has a sign-up form to change. */}
        {!past && (
          <div style={s.rowOptions}>
            {SWITCHES.map((key) => (
              <label key={key} style={s.option}>
                <input type="checkbox" style={s.box} checked={comp[key] === true} disabled={busy}
                  aria-label={`${t(`competitions.${key}`)} — ${comp.name}`}
                  onChange={(e) => onFlip(comp, key, e.target.checked)} />
                {t(`competitions.${key}`)}
              </label>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onRemove(comp)}
        disabled={busy}
        style={s.delBtn}
        title={t("competitions.delete")}
        aria-label={`${t("competitions.delete")} — ${comp.name}`}
      >
        ✕
      </button>
    </div>
  );
}

function FormRow({ label, hint, children }) {
  const id = React.useId();
  return (
    <div style={{ marginBottom: 12 }}>
      <label htmlFor={id} style={s.label}>{label}</label>
      {children(id)}
      {hint && <p style={s.hint}>{hint}</p>}
    </div>
  );
}

const s = {
  options: { border: 0, padding: 0, margin: "0 0 12px" },
  rowOptions: { display: "flex", flexWrap: "wrap", columnGap: 14, marginTop: 4 },
  option:  { display: "flex", alignItems: "center", gap: 6, minHeight: 32, cursor: "pointer", fontFamily: "Arial,sans-serif", fontSize: 11, color: "#4A3525" },
  box:     { width: 16, height: 16, margin: 0, accentColor: "#B2967D" },
  wrap:    { padding: "16px 20px", borderBottom: "1px solid #DDD8CF" },
  head:    { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 },
  eyebrow: { fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".2em", textTransform: "uppercase", color: "#B2967D" },
  addBtn:  { fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".1em", textTransform: "uppercase", color: "#4A3525", background: "transparent", border: "1px solid #B2967D", padding: "6px 12px", cursor: "pointer", minHeight: 30 },
  form:    { background: "#F5F1EA", border: "1px solid #DDD8CF", padding: 14, marginBottom: 12 },
  pair:    { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  label:   { display: "block", fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".14em", textTransform: "uppercase", color: "#B2967D", marginBottom: 4 },
  input:   { width: "100%", boxSizing: "border-box", background: "#FFF", border: "1px solid #D7C9B8", padding: "8px 10px", fontFamily: "Arial,sans-serif", fontSize: 12, color: "#2C1E12", outline: "none", borderRadius: 0 },
  hint:    { fontFamily: "Arial,sans-serif", fontSize: 9.5, lineHeight: 1.6, color: "#8A7868", margin: "5px 0 0" },
  saveBtn: { width: "100%", background: "#4A3525", color: "#F5F1EA", border: "none", padding: "11px 0", fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".2em", textTransform: "uppercase", cursor: "pointer", marginTop: 4, minHeight: 40 },
  clearBtn:{ width: "100%", background: "transparent", color: "#8A7868", border: "1px dashed #C4B7A6", padding: "9px 0", fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".12em", textTransform: "uppercase", cursor: "pointer", marginBottom: 4, minHeight: 34 },
  row:     { display: "flex", alignItems: "flex-start", gap: 8, padding: "10px 0", borderBottom: "1px solid #E4DFD6" },
  rowName: { fontFamily: "Georgia,serif", fontSize: 12.5, color: "#2C1E12", lineHeight: 1.4 },
  rowMeta: { fontFamily: "Arial,sans-serif", fontSize: 9.5, color: "#8A7868", marginTop: 3, lineHeight: 1.5 },
  pastTag: { display: "inline-block", marginTop: 5, fontFamily: "Arial,sans-serif", fontSize: 8.5, letterSpacing: ".12em", textTransform: "uppercase", color: "#8A7868", background: "#E4DFD6", padding: "2px 7px" },
  delBtn:  { background: "transparent", border: "none", color: "#B2967D", cursor: "pointer", fontSize: 13, padding: "6px 8px", minHeight: 32, flexShrink: 0 },
  empty:   { fontFamily: "Arial,sans-serif", fontSize: 11, color: "#9A8878", margin: "8px 0" },
  error:   { background: "#FFF0EE", border: "1px solid #E8C4BC", color: "#8A2A1F", padding: "8px 11px", fontFamily: "Arial,sans-serif", fontSize: 10.5, lineHeight: 1.55, marginBottom: 10 },
};
