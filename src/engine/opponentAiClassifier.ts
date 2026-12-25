import { OpponentProfile } from '../types/tactics';

export type OpponentTriggerField =
  | 'name'
  | 'leagueContext'
  | 'pressingHeight'
  | 'buildupStrength'
  | 'wingFocus'
  | 'strongSide'
  | 'counterThreat'
  | 'setPieceThreat'
  | 'notes';

export interface OpponentAiTrigger {
  keyword: string;
  field: OpponentTriggerField;
  fieldLabel: string;
  previousValue?: string;
  newValue: string;
  reason: string;
}

export interface OpponentAiPerformanceProfile {
  playstyleLabel: string;
  overallThreatLevel: 'niedrig' | 'mittel' | 'hoch';
  expectedBehavior: string;
  strengths: string[];
  weaknesses: string[];
  matchTip: string;
}

export interface RawAiOpponentTrigger {
  keyword: string;
  field: string;
  value: string;
  reason?: string;
}

export interface RawAiOpponentClassification {
  triggers?: RawAiOpponentTrigger[];
  summary?: string;
  performanceProfile?: {
    playstyleLabel?: string;
    overallThreatLevel?: string;
    expectedBehavior?: string;
    strengths?: string[];
    weaknesses?: string[];
    matchTip?: string;
  };
}

export interface NormalizedOpponentClassificationResponse {
  transcript: string;
  patch: Partial<OpponentProfile>;
  triggers: OpponentAiTrigger[];
  summary: string;
  performanceProfile: OpponentAiPerformanceProfile;
}

export const OPPONENT_FIELD_LABELS: Record<OpponentTriggerField, string> = {
  name: 'Vereinsname',
  leagueContext: 'Einordnung',
  pressingHeight: 'Pressing-Höhe',
  buildupStrength: 'Aufbaustärke',
  wingFocus: 'Flügelfokus',
  strongSide: 'Starke Seite',
  counterThreat: 'Kontergefahr',
  setPieceThreat: 'Standards-Stärke',
  notes: 'Scouting-Notiz',
};

const SIDE_LABELS: Record<OpponentProfile['strongSide'], string> = {
  links: 'Links',
  ausgeglichen: 'Ausgeglichen',
  rechts: 'Rechts',
};

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function parseSlider(raw: string): number | null {
  const match = raw.match(/-?\d+/);
  if (!match) return null;
  const num = Number.parseInt(match[0], 10);
  if (!Number.isFinite(num)) return null;
  return clampInt(num, 1, 10);
}

export function normalizeStrongSide(raw: string): OpponentProfile['strongSide'] | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('link')) return 'links';
  if (lower.includes('recht')) return 'rechts';
  if (
    lower.includes('ausgeglichen') ||
    lower.includes('beid') ||
    lower.includes('zentrum') ||
    lower.includes('mitte') ||
    lower.includes('neutral')
  ) {
    return 'ausgeglichen';
  }
  return null;
}

function normalizeThreatLevel(raw?: string): 'niedrig' | 'mittel' | 'hoch' | null {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower === 'hoch' || lower.includes('stark') || lower.includes('high')) return 'hoch';
  if (lower === 'niedrig' || lower.includes('gering') || lower.includes('low')) return 'niedrig';
  if (lower === 'mittel' || lower.includes('medium') || lower.includes('ausgeglichen')) return 'mittel';
  return null;
}

function cleanBulletList(items: unknown, maxItems = 3): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((x) => (typeof x === 'string' ? x.trim().slice(0, 120) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function deriveFallbackPerformanceProfile(
  opp: Partial<OpponentProfile>
): OpponentAiPerformanceProfile {
  const pressing = opp.pressingHeight ?? 5;
  const buildup = opp.buildupStrength ?? 5;
  const wing = opp.wingFocus ?? 5;
  const counter = opp.counterThreat ?? 5;
  const setPiece = opp.setPieceThreat ?? 5;
  const strongSide = opp.strongSide ?? 'ausgeglichen';

  const avg = (pressing + buildup + counter + setPiece) / 4;
  const overallThreatLevel: 'niedrig' | 'mittel' | 'hoch' =
    avg >= 7.2 ? 'hoch' : avg <= 4.3 ? 'niedrig' : 'mittel';

  let playstyleLabel = 'Ausgeglichener Gegner';
  if (pressing >= 7 && buildup >= 7) {
    playstyleLabel = 'Aktives Dominanz- & Pressingteam';
  } else if (pressing >= 7) {
    playstyleLabel = 'Aggressives Pressing- & Umschaltteam';
  } else if (buildup >= 7 && pressing <= 5) {
    playstyleLabel = 'Geduldiges Ballbesitzteam';
  } else if (counter >= 7 && pressing <= 5) {
    playstyleLabel = 'Tief stehendes Konterteam';
  } else if (setPiece >= 8) {
    playstyleLabel = 'Physisches & standardstarkes Team';
  }

  const strengths: string[] = [];
  if (pressing >= 7) strengths.push(`Hoher Anlaufdruck (${pressing}/10) im Angriffspressing`);
  if (buildup >= 7) strengths.push(`Sicherer Spielaufbau (${buildup}/10) aus der eigenen Hälfte`);
  if (wing >= 7) {
    const sideText =
      strongSide === 'ausgeglichen' ? 'über beide Außenbahnen' : `besonders über ${SIDE_LABELS[strongSide]}`;
    strengths.push(`Viel Druck über die Flügel (${wing}/10, ${sideText})`);
  }
  if (counter >= 7) strengths.push(`Schnelles Umschalten bei Ballgewinn (${counter}/10)`);
  if (setPiece >= 7) strengths.push(`Hohe Gefahr bei Ecken & Freistößen (${setPiece}/10)`);
  if (strengths.length === 0) {
    strengths.push('Solide Grundordnung ohne einzelne extreme Ausreißer');
  }

  const weaknesses: string[] = [];
  if (pressing >= 7) weaknesses.push('Räume hinter der letzten Kette bei sauber überspielter erster Linie');
  if (buildup <= 4) weaknesses.push('Anfällig bei eigenem Pressing gegen den Spielaufbau');
  if (pressing <= 4) weaknesses.push('Wenig Druck auf unseren Aufbau – Zeit für geordnete Verlagerungen');
  if (counter <= 4) weaknesses.push('Geringes Umschalt-Tempo nach Ballverlusten');
  if (strongSide !== 'ausgeglichen') {
    const weakSide = strongSide === 'links' ? 'rechte' : 'linke';
    weaknesses.push(`Schwächere ${weakSide} Defensivseite bei schneller Spielverlagerung`);
  }
  if (weaknesses.length === 0) {
    weaknesses.push('Bei hohem Tempo im Halbraum und schnellen Seitenwechseln verwundbar');
  }

  const expectedBehavior =
    pressing >= 7
      ? `Greift früh an (${pressing}/10) und sucht ${wing >= 7 ? 'schnell die Flügel' : 'direkte Ballgewinne im Zentrum'}.`
      : counter >= 7
        ? `Steht kompakt (${pressing}/10) und lauert auf schnelle Konter (${counter}/10).`
        : `Agieren mit moderatem Pressing (${pressing}/10) und Aufbaustärke ${buildup}/10.`;

  let matchTip = 'Kompakt stehen, Zentrum schließen und eigene Stärken sauber ausspielen.';
  if (pressing >= 7) {
    matchTip = 'Erste Pressinglinie mutig diagonal überspielen und den Raum hinter der Abwehr attackieren.';
  } else if (counter >= 7) {
    matchTip = 'Bei eigenem Ballbesitz klare Restverteidigung sichern und Ballverluste im Zentrum vermeiden.';
  } else if (strongSide === 'links') {
    matchTip = 'Unsere rechte Seite konsequent absichern und nach Ballgewinn schnell auf die gegnerische rechte Seite verlagern.';
  } else if (strongSide === 'rechts') {
    matchTip = 'Unsere linke Defensivseite doppeln und schnelle Verlagerungen auf unsere rechte Angriffsseite suchen.';
  }

  return {
    playstyleLabel,
    overallThreatLevel,
    expectedBehavior,
    strengths: strengths.slice(0, 3),
    weaknesses: weaknesses.slice(0, 3),
    matchTip,
  };
}

export function normalizeOpponentClassificationResult(
  raw: RawAiOpponentClassification,
  transcript: string,
  currentOpponent?: Partial<OpponentProfile> | null
): NormalizedOpponentClassificationResponse {
  const patch: Partial<OpponentProfile> = {};
  const triggers: OpponentAiTrigger[] = [];
  const rawTriggers = Array.isArray(raw.triggers) ? raw.triggers : [];

  const seenFields = new Map<OpponentTriggerField, number>();
  const recordTrigger = (trigger: OpponentAiTrigger) => {
    const existingIdx = seenFields.get(trigger.field);
    if (existingIdx !== undefined) {
      triggers[existingIdx] = trigger;
    } else {
      seenFields.set(trigger.field, triggers.length);
      triggers.push(trigger);
    }
  };

  for (const item of rawTriggers) {
    if (!item || typeof item !== 'object') continue;
    const field = String(item.field ?? '').trim() as OpponentTriggerField;
    const keyword = String(item.keyword ?? '').trim().slice(0, 80);
    const valStr = String(item.value ?? '').trim();
    const reason = String(item.reason ?? '').trim().slice(0, 120) || 'Aus Trainer-Eingabe abgeleitet';
    if (!keyword || !valStr) continue;

    if (field === 'name') {
      const cleaned = valStr.slice(0, 80);
      if (cleaned && cleaned !== currentOpponent?.name) {
        patch.name = cleaned;
        recordTrigger({
          keyword,
          field,
          fieldLabel: OPPONENT_FIELD_LABELS[field],
          previousValue: currentOpponent?.name || undefined,
          newValue: cleaned,
          reason,
        });
      }
      continue;
    }

    if (field === 'leagueContext') {
      const cleaned = valStr.slice(0, 80);
      if (cleaned && cleaned !== currentOpponent?.leagueContext) {
        patch.leagueContext = cleaned;
        recordTrigger({
          keyword,
          field,
          fieldLabel: OPPONENT_FIELD_LABELS[field],
          previousValue: currentOpponent?.leagueContext || undefined,
          newValue: cleaned,
          reason,
        });
      }
      continue;
    }

    if (field === 'strongSide') {
      const normalizedSide = normalizeStrongSide(valStr);
      if (normalizedSide && normalizedSide !== currentOpponent?.strongSide) {
        patch.strongSide = normalizedSide;
        recordTrigger({
          keyword,
          field,
          fieldLabel: OPPONENT_FIELD_LABELS[field],
          previousValue: currentOpponent?.strongSide
            ? SIDE_LABELS[currentOpponent.strongSide]
            : undefined,
          newValue: SIDE_LABELS[normalizedSide],
          reason,
        });
      }
      continue;
    }

    if (
      field === 'pressingHeight' ||
      field === 'buildupStrength' ||
      field === 'wingFocus' ||
      field === 'counterThreat' ||
      field === 'setPieceThreat'
    ) {
      const num = parseSlider(valStr);
      if (num !== null && num !== currentOpponent?.[field]) {
        patch[field] = num;
        recordTrigger({
          keyword,
          field,
          fieldLabel: OPPONENT_FIELD_LABELS[field],
          previousValue:
            typeof currentOpponent?.[field] === 'number'
              ? `${currentOpponent[field]}/10`
              : undefined,
          newValue: `${num}/10`,
          reason,
        });
      }
      continue;
    }

    if (field === 'notes') {
      const snippet = valStr.slice(0, 400);
      if (snippet) {
        const prevNotes = (currentOpponent?.notes ?? '').trim();
        const combinedNotes = prevNotes && !prevNotes.includes(snippet)
          ? `${prevNotes}\n• ${snippet}`.slice(0, 600)
          : snippet.slice(0, 600);
        if (combinedNotes !== prevNotes) {
          patch.notes = combinedNotes;
          recordTrigger({
            keyword,
            field,
            fieldLabel: OPPONENT_FIELD_LABELS[field],
            previousValue: prevNotes ? 'Notizen vorhanden' : undefined,
            newValue: snippet.length > 52 ? `${snippet.slice(0, 49)}…` : snippet,
            reason,
          });
        }
      }
    }
  }

  const mergedOpponent: Partial<OpponentProfile> = {
    ...(currentOpponent ?? {}),
    ...patch,
  };

  const fallbackProfile = deriveFallbackPerformanceProfile(mergedOpponent);
  const aiProfile = raw.performanceProfile;

  const performanceProfile: OpponentAiPerformanceProfile = {
    playstyleLabel:
      typeof aiProfile?.playstyleLabel === 'string' && aiProfile.playstyleLabel.trim()
        ? aiProfile.playstyleLabel.trim().slice(0, 80)
        : fallbackProfile.playstyleLabel,
    overallThreatLevel:
      normalizeThreatLevel(aiProfile?.overallThreatLevel) ?? fallbackProfile.overallThreatLevel,
    expectedBehavior:
      typeof aiProfile?.expectedBehavior === 'string' && aiProfile.expectedBehavior.trim()
        ? aiProfile.expectedBehavior.trim().slice(0, 260)
        : fallbackProfile.expectedBehavior,
    strengths:
      cleanBulletList(aiProfile?.strengths, 3).length > 0
        ? cleanBulletList(aiProfile?.strengths, 3)
        : fallbackProfile.strengths,
    weaknesses:
      cleanBulletList(aiProfile?.weaknesses, 3).length > 0
        ? cleanBulletList(aiProfile?.weaknesses, 3)
        : fallbackProfile.weaknesses,
    matchTip:
      typeof aiProfile?.matchTip === 'string' && aiProfile.matchTip.trim()
        ? aiProfile.matchTip.trim().slice(0, 240)
        : fallbackProfile.matchTip,
  };

  const summary =
    typeof raw.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 180)
      : triggers.length > 0
        ? `${triggers.length} Gegner-Regler aus deiner Einschätzung aktualisiert.`
        : 'Gegner-Leistungsprofil abgeleitet (keine Regler-Änderung nötig).';

  return {
    transcript: transcript.trim(),
    patch,
    triggers,
    summary,
    performanceProfile,
  };
}
