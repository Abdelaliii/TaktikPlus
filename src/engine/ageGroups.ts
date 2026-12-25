import { AgeGroup, FormationId, GameFormat, MatchDuration } from '../types/tactics';

export interface AgeGroupConfig {
  id: AgeGroup;
  label: string;
  shortLabel: string;
  uRange: string;
  category: 'jugend' | 'aktive';
  defaultFormat: GameFormat;
  defaultDuration: MatchDuration;
  halfDuration: number;
  defaultFormation: FormationId;
  coachingFocus: string;
  aiTacticalContext: string;
}

export const DEFAULT_AGE_GROUP: AgeGroup = 'Herren';

export const AGE_GROUP_IDS: AgeGroup[] = [
  'E-Jugend',
  'D-Jugend',
  'C-Jugend',
  'B-Jugend',
  'A-Jugend',
  'Herren',
  'Frauen',
  'Alte Herren',
];

export const AGE_GROUPS: Record<AgeGroup, AgeGroupConfig> = {
  'E-Jugend': {
    id: 'E-Jugend',
    label: 'E-Jugend (U10/U11)',
    shortLabel: 'E-Jugend',
    uRange: 'U10 / U11',
    category: 'jugend',
    defaultFormat: '7v7',
    defaultDuration: 50,
    halfDuration: 25,
    defaultFormation: '2-3-1',
    coachingFocus: 'Ballmut, 1-gegen-1, einfache Dreiecke & faire Einsatzzeiten im 7v7',
    aiTacticalContext:
      'E-Jugend (U10/U11, 7v7, 2×25 Min.): Altersgerechte, einfache Hinweise (Abstände, 1-gegen-1, schneller Torabschluss, Rotation statt starrer Manndeckung).',
  },
  'D-Jugend': {
    id: 'D-Jugend',
    label: 'D-Jugend (U12/U13)',
    shortLabel: 'D-Jugend',
    uRange: 'U12 / U13',
    category: 'jugend',
    defaultFormat: '9v9',
    defaultDuration: 60,
    halfDuration: 30,
    defaultFormation: '3-3-2',
    coachingFocus: 'Gruppentaktik, Freilaufen, kompaktes Verschieben & Spielaufbau im 9v9',
    aiTacticalContext:
      'D-Jugend (U12/U13, 9v9, 2×30 Min.): Fokus auf Gruppentaktik, Breite nutzen, mutiges Herausspielen und gemeinsames Verteidigen.',
  },
  'C-Jugend': {
    id: 'C-Jugend',
    label: 'C-Jugend (U14/U15)',
    shortLabel: 'C-Jugend',
    uRange: 'U14 / U15',
    category: 'jugend',
    defaultFormat: '11v11',
    defaultDuration: 70,
    halfDuration: 35,
    defaultFormation: '4-3-3',
    coachingFocus: 'Übergang aufs Großfeld (11v11), Ketten-Abstimmung & Raumaufteilung',
    aiTacticalContext:
      'C-Jugend (U14/U15, 11v11, 2×35 Min.): Großfeld-Abstände, Viererkette/Dreierkette abstimmen, klare Aufgaben im Umschaltspiel.',
  },
  'B-Jugend': {
    id: 'B-Jugend',
    label: 'B-Jugend (U16/U17)',
    shortLabel: 'B-Jugend',
    uRange: 'U16 / U17',
    category: 'jugend',
    defaultFormat: '11v11',
    defaultDuration: 80,
    halfDuration: 40,
    defaultFormation: '4-2-3-1',
    coachingFocus: 'Mannschaftstaktik, Pressing-Auslöser, Halbräume & Tempo-Umschalten',
    aiTacticalContext:
      'B-Jugend (U16/U17, 11v11, 2×40 Min.): Strukturierte Pressing-Auslöser, Tiefenläufe und kompakte Restverteidigung.',
  },
  'A-Jugend': {
    id: 'A-Jugend',
    label: 'A-Jugend (U18/U19)',
    shortLabel: 'A-Jugend',
    uRange: 'U18 / U19',
    category: 'jugend',
    defaultFormat: '11v11',
    defaultDuration: 90,
    halfDuration: 45,
    defaultFormation: '4-3-3',
    coachingFocus: 'Wettkampfhärte, taktische Flexibilität & Vorbereitung auf den Aktivenbereich',
    aiTacticalContext:
      'A-Jugend (U18/U19, 11v11, 2×45 Min.): Hohe Intensität, gegnerspezifischer Matchplan, Standard-Zuteilung und Spielphasen-Steuerung.',
  },
  Herren: {
    id: 'Herren',
    label: 'Herren (1./2./3. Mannschaft)',
    shortLabel: 'Herren',
    uRange: 'Aktive',
    category: 'aktive',
    defaultFormat: '11v11',
    defaultDuration: 90,
    halfDuration: 45,
    defaultFormation: '4-3-3',
    coachingFocus: 'Ergebnisorientierter Matchplan, Gegner-Matchups, Standards & Wechsel-Timing',
    aiTacticalContext:
      'Herren-Amateurfußball (1./2./3. Mannschaft, 11v11, 2×45 Min.): Konkrete taktische Matchup-Hebel, Pressing-Fallen, Restverteidigung und Standards.',
  },
  Frauen: {
    id: 'Frauen',
    label: 'Frauen / Damen',
    shortLabel: 'Frauen',
    uRange: 'Aktive',
    category: 'aktive',
    defaultFormat: '11v11',
    defaultDuration: 90,
    halfDuration: 45,
    defaultFormation: '4-3-3',
    coachingFocus: 'Kompakte Staffelung, geordneter Spielaufbau & gezielte Flügel-/Zentrumshebel',
    aiTacticalContext:
      'Frauen-Amateurfußball (11v11, 2×45 Min.): Strukturierter Aufbau, klare Defensivstaffelung, Umschaltmomente und Standards.',
  },
  'Alte Herren': {
    id: 'Alte Herren',
    label: 'Alte Herren (Ü32 / Ü40)',
    shortLabel: 'Alte Herren',
    uRange: 'Ü32 / Ü40',
    category: 'aktive',
    defaultFormat: '11v11',
    defaultDuration: 90,
    halfDuration: 45,
    defaultFormation: '4-4-2',
    coachingFocus: 'Clevere Raumökonomie, kompakte Wege, Passspiel & Belastungssteuerung',
    aiTacticalContext:
      'Alte Herren (Ü32/Ü40, 11v11): Laufökonomische Staffelung, kluges Stellungsspiel statt Dauer-Hochpressing, Standards und rechtzeitige Wechsel.',
  },
};

const VALID_AGE_GROUP_SET = new Set<string>(AGE_GROUP_IDS);

export function isValidAgeGroup(value: unknown): value is AgeGroup {
  return typeof value === 'string' && VALID_AGE_GROUP_SET.has(value);
}

export function getAgeGroupConfig(ageGroup?: AgeGroup | null): AgeGroupConfig {
  if (ageGroup && isValidAgeGroup(ageGroup)) {
    return AGE_GROUPS[ageGroup];
  }
  return AGE_GROUPS[DEFAULT_AGE_GROUP];
}

export function inferAgeGroupFromFormat(
  format?: GameFormat,
  duration?: MatchDuration
): AgeGroup {
  if (format === '7v7') return 'E-Jugend';
  if (format === '9v9') return 'D-Jugend';
  if (duration === 70) return 'C-Jugend';
  if (duration === 80) return 'B-Jugend';
  return 'Herren';
}
