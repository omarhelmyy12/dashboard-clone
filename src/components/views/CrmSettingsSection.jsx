import React, { useEffect } from "react";
import { CRM_LABELS as L, CRM_ERRORS, CRM_FAMILIES, CRM_SALE_TYPES } from "../../../shared/crm-vocabulary.mjs";

// New CRM, round 1b: Settings → CRM (contract docs/branches/t1-new-crm-r1b.md §1.10). Administrator only,
// like the rest of Settings: the AED-to-EGP rate and its date (never fetched from anywhere), and each service
// template's CRM family and suggested type. The template fields are saved through their own narrow route,
// so setting a family can never touch a template's stages.
//
// This section owns no state and makes no request: the state is App-owned (`crmSettingsUi`, so a half-typed
// rate survives leaving the page) and the three calls are App actions that SettingsView takes from
// useActions(). That keeps every Settings write inside the Settings closure, where the guarded-set suite
// looks for it.
//
// Rounds 5-6: a third block, the renewal settings (fee floor, suggested uplift, default notice), with its OWN
// classes, Save, error and notice. It never uses crm2-settings-row, crm2-settings-name or crm2-rate-current: the
// rendered suite counts and reads those (docs/crm-r1b-rendered.mjs P6, P14).
const UNSET = "";
const RENEWAL_FIELDS = [["feeFloorPercent", "settingsFeeFloor"], ["suggestedUpliftPercent", "settingsUplift"], ["defaultNoticeDays", "settingsNoticeDefault"]];
// When the stored settings were last saved, as the browser's date and time.
function renewalWhen(iso) {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("en-CA", { dateStyle: "short", timeStyle: "short" }) : String(iso || "");
}

export default function CrmSettingsSection({ ui, setUi, load, saveRate, saveService, saveRenewal, templatesKey }) {
  const state = ui || {};
  const patch = (next) => setUi((prev) => ({ ...(prev || {}), ...next }));
  // Loaded on every visit to Settings AND whenever the template list above changes (a template created,
  // renamed, archived or deleted in "Services & checklists"). The first version loaded once per session, so
  // a new template could not be made ready without reloading the browser (verification finding, 22 Sep).
  // A reload keeps what is being typed: loadCrmSettings leaves dirty forms alone. Ticket 1894 (review fix): it loads even
  // while an earlier load is still out, so a template created meanwhile is listed; each load carries a token, and the
  // earlier answer, landing later, is dropped (it could not list that template).
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [templatesKey]);
  // Ticket 1894: a row's form is what is being chosen, or else exactly what is stored. A form is never started from
  // nothing: it would hold only the field chosen, and Save would send the other as "not set", clearing it.
  const storedForm = (s) => ({ family: s.family || UNSET, suggestedType: s.suggestedType || UNSET, dirty: false });
  const setForm = (s, next) => setUi((prev) => {
    const forms = prev.forms || {};
    return { ...prev, forms: { ...forms, [s.id]: { ...storedForm(s), ...forms[s.id], ...next, dirty: true } } };
  });

  const x = state.rate?.exchangeRate;
  const rateForm = state.rateForm || { rate: "", asOf: "" };
  const renewal = state.renewal || null;
  const renewalForm = state.renewalForm || { feeFloorPercent: "", suggestedUpliftPercent: "", defaultNoticeDays: "" };
  // Unavailable (the server could not read its file, so the defaults apply): nothing can be saved.
  const renewalLocked = !renewal || renewal.available === false;
  const renewalDefaults = (renewal && renewal.defaults) || {};
  return (
    <div className="settings-card crm2-settings">
      <p className="eyebrow">{L.title}</p>
      <h2>{L.settingsCrmTitle}</h2>
      <p>{L.settingsCrmLede}</p>
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {state.notice && <div className="crm2-notice" role="status">{state.notice}</div>}
      {!state.loaded && <p className="crm2-hint">{L.loading}</p>}
      {state.loaded && state.rate && (
        <div className="crm2-settings-block" data-section="rate">
          <h3>{L.settingsRateTitle}</h3>
          <p className="crm2-hint">{L.settingsRateHint}</p>
          <p className="crm2-rate-current">{x ? L.settingsRateCurrent(x.rate, x.asOf) : L.settingsRateNone}</p>
          <div className="crm2-row2">
            <label className="modal-label">{L.settingsRate}
              <input className="crm-form-input" inputMode="decimal" value={rateForm.rate} onChange={(e) => patch({ rateForm: { ...rateForm, rate: e.target.value, dirty: true } })} />
            </label>
            <label className="modal-label">{L.settingsRateDate}
              <input className="crm-form-input" type="date" value={rateForm.asOf} onChange={(e) => patch({ rateForm: { ...rateForm, asOf: e.target.value, dirty: true } })} />
            </label>
          </div>
          <div className="crm2-actions">
            {x && <button type="button" className="contacts-refresh" onClick={() => saveRate(true)} disabled={state.busy}>{L.settingsRateClear}</button>}
            <button type="button" className="primary-action" onClick={() => saveRate(false)} disabled={state.busy}>{L.settingsRateSave}</button>
          </div>
        </div>
      )}
      {state.loaded && state.services && (
        <div className="crm2-settings-block" data-section="services">
          <h3>{L.settingsServicesTitle}</h3>
          <p className="crm2-hint">{L.settingsServicesHint}</p>
          {state.services.map((s) => {
            const form = (state.forms || {})[s.id] || storedForm(s);
            return (
              <div key={s.id} className="crm2-settings-row" data-template={s.id}>
                <div className="crm2-settings-name">
                  <strong>{s.name}</strong>
                  <span className={s.ready ? "crm2-ready" : "crm2-not-ready"}>{s.ready ? L.settingsOffered : L.settingsNotOffered}</span>
                </div>
                <select className="crm-form-input" aria-label={L.settingsFamily} value={form.family} onChange={(e) => setForm(s, { family: e.target.value })}>
                  <option value={UNSET}>{L.settingsFamily}: {L.settingsNotSet}</option>
                  {CRM_FAMILIES.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
                <select className="crm-form-input" aria-label={L.settingsSuggestedType} value={form.suggestedType} onChange={(e) => setForm(s, { suggestedType: e.target.value })}>
                  <option value={UNSET}>{L.settingsSuggestedType}: {L.settingsNotSet}</option>
                  {CRM_SALE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
                <button type="button" className="link-btn" onClick={() => saveService(s.id)} disabled={state.busy || !form.dirty}>{L.settingsSave}</button>
              </div>
            );
          })}
        </div>
      )}
      {state.loaded && (renewal || state.renewalError) && (
        <div className="crm2-settings-block crm2-renewal-settings" data-section="renewal">
          <h3>{L.settingsRenewalTitle}</h3>
          <p className="crm2-hint">{L.settingsRenewalHint}</p>
          {renewal && <p className="crm2-renewal-current">{renewal.stored ? L.settingsRenewalStored(renewalWhen(renewal.updatedAt)) : L.settingsRenewalNotSet}</p>}
          {renewal && renewal.available === false && <div className="crm2-error" role="alert">{renewal.error || CRM_ERRORS.RENEWAL_SETTINGS_UNAVAILABLE}</div>}
          {state.renewalError && <div className="crm2-error" role="alert">{state.renewalError}</div>}
          {state.renewalNotice && <div className="crm2-notice" role="status">{state.renewalNotice}</div>}
          {renewal && RENEWAL_FIELDS.map(([field, labelKey]) => (
            <div key={field} className="crm2-renewal-row" data-field={field}>
              <label className="modal-label">{L[labelKey]}
                <input className="crm-form-input" inputMode="numeric" value={renewalForm[field] ?? ""} disabled={renewalLocked || Boolean(state.renewalBusy)}
                  onChange={(e) => patch({ renewalForm: { ...renewalForm, [field]: e.target.value, dirty: true }, renewalNotice: "" })} />
              </label>
              {renewalDefaults[field] !== undefined && renewalDefaults[field] !== null && <span className="crm2-renewal-default">{L.settingsDefault(renewalDefaults[field])}</span>}
            </div>
          ))}
          {renewal && (
            <div className="crm2-actions">
              <button type="button" className="primary-action" onClick={() => saveRenewal()} disabled={renewalLocked || Boolean(state.renewalBusy) || !renewalForm.dirty}>{L.settingsRenewalSave}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
