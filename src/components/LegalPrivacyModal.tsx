import { useState } from 'react';
import { Building2, Check, Edit3, ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';
import { loadImprintInfo, saveImprintInfo } from '../data/storage';
import { ImprintInfo } from '../types/tactics';

interface LegalPrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'privacy' | 'imprint';
}

export function LegalPrivacyModal({
  isOpen,
  onClose,
  initialTab = 'privacy',
}: LegalPrivacyModalProps) {
  const [tab, setTab] = useState<'privacy' | 'imprint'>(initialTab);
  const [imprint, setImprint] = useState<ImprintInfo>(() => loadImprintInfo());
  const [editingImprint, setEditingImprint] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isOpen) return null;

  const hasCustomImprint = Boolean(
    imprint.operatorName.trim() || imprint.contactEmail.trim() || imprint.streetAddress.trim()
  );

  const handleSaveImprint = () => {
    saveImprintInfo(imprint);
    setEditingImprint(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-privacy-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <h2 id="legal-privacy-title" className="text-base font-bold text-slate-900">
            Datenschutz, KI-Transparenz &amp; Impressum
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hinweise schließen"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 flex gap-2 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'privacy'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Datenschutz &amp; KI
          </button>
          <button
            type="button"
            onClick={() => setTab('imprint')}
            data-testid="legal-tab-imprint"
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'imprint'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Impressum (§ 5 DDG)
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs text-slate-600 leading-relaxed">
          {tab === 'privacy' ? (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  Cloud-Speicherung &amp; Datentrennung (Firebase)
                </h3>
                <p>
                  Bei Anmeldung per Google oder E-Mail werden dein Kader, Spielprotokolle,
                  Gegnerprofile und Aufstellungen in Google Cloud Firestore gespeichert. Zugriff
                  haben ausschließlich du und ausdrücklich per Einladungs-Code hinzugefügte
                  Co-Trainer. Für den Einsatz am Sportplatz werden Daten zusätzlich lokal im
                  Browser-Cache zwischengespeichert.
                </p>
              </section>

              <section className="space-y-1.5 bg-amber-50/70 border border-amber-200 rounded-lg p-3">
                <h3 className="text-sm font-semibold text-amber-950 inline-flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  Empfehlung für Amateur- &amp; Jugendteams (DSGVO)
                </h3>
                <p className="text-amber-900/90">
                  Wenn du Jugendmannschaften oder Minderjährige betreust, nutze für Spielernamen
                  möglichst <strong>Kürzel, Vornamen oder Rückennummern</strong> (z. B. „Lukas B.“ oder
                  „#11 LA“) und verzichte in Freitext-Notizen auf detaillierte medizinische Diagnosen.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  KI-Verarbeitung bei Stichworten, Spielberichten &amp; Sprachnotizen
                </h3>
                <p>
                  Die optionalen KI-Funktionen (Spieler-Einschätzung &amp; Spielprotokoll per Text
                  oder Sprachnotiz) werden nur auf deinen ausdrücklichen Klick hin ausgeführt und
                  verschlüsselt an Google Gemini übermittelt. Audiodateien werden nach der
                  Transkription nicht dauerhaft gespeichert. Zum Schutz vor Missbrauch gilt ein
                  Tageslimit von 40 KI-Auswertungen pro Konto.
                </p>
              </section>

              <section className="space-y-1.5 border-t border-slate-200 pt-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  Deine Rechte (Export &amp; vollständige Löschung – Art. 17 DSGVO)
                </h3>
                <p>
                  Du kannst deinen gesamten Datenbestand jederzeit unter{' '}
                  <strong className="text-slate-900">„Daten sichern / laden“</strong> als JSON-Datei
                  exportieren oder sämtliche Cloud- und Browser-Daten unwiderruflich löschen. Im
                  lokalen Testmodus ohne Anmeldung verlassen deine Daten deinen Browser nicht.
                </p>
              </section>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  Angaben gemäß § 5 DDG (Betreiber / Verein)
                </h3>
                {!editingImprint && (
                  <button
                    type="button"
                    onClick={() => setEditingImprint(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    Anpassen
                  </button>
                )}
              </div>

              {savedNotice && (
                <p className="inline-flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
                  <Check className="w-3.5 h-3.5" />
                  Betreiberangaben gespeichert.
                </p>
              )}

              {editingImprint ? (
                <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Verantwortliche Person / Betreiber
                    </label>
                    <input
                      type="text"
                      value={imprint.operatorName}
                      onChange={(e) => setImprint({ ...imprint, operatorName: e.target.value })}
                      placeholder="Vor- und Nachname"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Verein / Organisation (optional)
                    </label>
                    <input
                      type="text"
                      value={imprint.clubOrOrg ?? ''}
                      onChange={(e) => setImprint({ ...imprint, clubOrOrg: e.target.value })}
                      placeholder="z. B. SV Eintracht Nordstadt e. V."
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        Straße &amp; Hausnummer
                      </label>
                      <input
                        type="text"
                        value={imprint.streetAddress}
                        onChange={(e) => setImprint({ ...imprint, streetAddress: e.target.value })}
                        placeholder="Musterstraße 12"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        PLZ &amp; Ort
                      </label>
                      <input
                        type="text"
                        value={imprint.cityPostal}
                        onChange={(e) => setImprint({ ...imprint, cityPostal: e.target.value })}
                        placeholder="12345 Musterstadt"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Kontakt-E-Mail
                    </label>
                    <input
                      type="email"
                      value={imprint.contactEmail}
                      onChange={(e) => setImprint({ ...imprint, contactEmail: e.target.value })}
                      placeholder="kontakt@verein.de"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingImprint(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveImprint}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                    >
                      Speichern
                    </button>
                  </div>
                </div>
              ) : hasCustomImprint ? (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1 text-slate-700">
                  {imprint.clubOrOrg && <p className="font-semibold text-slate-900">{imprint.clubOrOrg}</p>}
                  {imprint.operatorName && <p>{imprint.operatorName}</p>}
                  {imprint.streetAddress && <p>{imprint.streetAddress}</p>}
                  {imprint.cityPostal && <p>{imprint.cityPostal}</p>}
                  {imprint.contactEmail && (
                    <p className="pt-1">
                      E-Mail: <strong className="text-slate-900">{imprint.contactEmail}</strong>
                    </p>
                  )}
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <p className="text-slate-700">
                    <strong>TaktikPuls — Fußball-Taktik &amp; Spielanalyse</strong>
                  </p>
                  <p>
                    Vor dem öffentlichen Produktiv-Rollout an externe Vereine hinterlege hier über{' '}
                    <strong>„Anpassen“</strong> deinen Namen, deine ladungsfähige Anschrift und
                    deine Kontakt-E-Mail-Adresse gemäß § 5 DDG.
                  </p>
                </div>
              )}

              <section className="space-y-1 border-t border-slate-200 pt-3">
                <h4 className="font-semibold text-slate-900">Haftungshinweis</h4>
                <p>
                  Alle taktischen Prognosen und Positions-Empfehlungen sind statistische
                  Entscheidungshilfen auf Basis deiner eingegebenen Spieldaten und ersetzen nicht
                  die sportliche und gesundheitliche Einschätzung des Trainerteams vor Ort.
                </p>
              </section>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
