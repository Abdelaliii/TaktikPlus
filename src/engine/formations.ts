import {
  FieldLine,
  FieldZone,
  FormationDefinition,
  FormationId,
  FormationSlot,
  GameFormat,
  MatchDuration,
  PositionCode,
} from '../types/tactics';

export const GAME_FORMAT_INFO: Record<
  GameFormat,
  { label: string; shortLabel: string; playerCount: number; defaultDuration: MatchDuration; ageHint: string }
> = {
  '11v11': {
    label: '11 gegen 11 (Großfeld)',
    shortLabel: '11v11',
    playerCount: 11,
    defaultDuration: 90,
    ageHint: 'C- bis A-Jugend, Herren & Frauen',
  },
  '9v9': {
    label: '9 gegen 9 (Kompaktfeld)',
    shortLabel: '9v9',
    playerCount: 9,
    defaultDuration: 60,
    ageHint: 'D-Jugend (U12/U13)',
  },
  '7v7': {
    label: '7 gegen 7 (Kleinfeld)',
    shortLabel: '7v7',
    playerCount: 7,
    defaultDuration: 50,
    ageHint: 'E-Jugend (U10/U11)',
  },
};

export const ALL_POSITIONS: PositionCode[] = [
  'TW',
  'LV',
  'IV',
  'RV',
  'ZDM',
  'ZM',
  'ZOM',
  'LA',
  'RA',
  'ST',
];

export const POSITION_LABELS: Record<PositionCode, string> = {
  TW: 'Torwart',
  LV: 'Linksverteidiger',
  IV: 'Innenverteidiger',
  RV: 'Rechtsverteidiger',
  ZDM: 'Defensives Mittelfeld',
  ZM: 'Zentrales Mittelfeld',
  ZOM: 'Offensives Mittelfeld',
  LA: 'Linksaußen',
  RA: 'Rechtsaußen',
  ST: 'Mittelstürmer',
};

export const POSITION_LINE: Record<PositionCode, FieldLine> = {
  TW: 'gk',
  LV: 'def',
  IV: 'def',
  RV: 'def',
  ZDM: 'mid',
  ZM: 'mid',
  ZOM: 'mid',
  LA: 'att',
  RA: 'att',
  ST: 'att',
};

export const POSITION_ZONE: Record<PositionCode, FieldZone> = {
  TW: 'center',
  LV: 'left',
  IV: 'center',
  RV: 'right',
  ZDM: 'center',
  ZM: 'center',
  ZOM: 'center',
  LA: 'left',
  RA: 'right',
  ST: 'center',
};

export const FORMATIONS: Record<FormationId, FormationDefinition> = {
  '4-3-3': {
    id: '4-3-3',
    name: '4-3-3',
    format: '11v11',
    summary: 'Breite Flügelangriffe, klare Sechser-Absicherung und hohes Gegenpressing.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 14, y: 72, zone: 'left', line: 'def' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 37, y: 75, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 63, y: 75, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 86, y: 72, zone: 'right', line: 'def' },
      { slotId: 'zdm', position: 'ZDM', label: 'ZDM', x: 50, y: 56, zone: 'center', line: 'mid' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 30, y: 44, zone: 'left', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 70, y: 44, zone: 'right', line: 'mid' },
      { slotId: 'la', position: 'LA', label: 'LA', x: 17, y: 23, zone: 'left', line: 'att' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 15, zone: 'center', line: 'att' },
      { slotId: 'ra', position: 'RA', label: 'RA', x: 83, y: 23, zone: 'right', line: 'att' },
    ],
  },
  '4-2-3-1': {
    id: '4-2-3-1',
    name: '4-2-3-1',
    format: '11v11',
    summary: 'Doppelsechs für Zentrumsstabilität und kreativer Zehner hinter der Spitze.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 14, y: 73, zone: 'left', line: 'def' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 37, y: 76, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 63, y: 76, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 86, y: 73, zone: 'right', line: 'def' },
      { slotId: 'zdm_l', position: 'ZDM', label: 'ZDM (L)', x: 36, y: 56, zone: 'center', line: 'mid' },
      { slotId: 'zdm_r', position: 'ZDM', label: 'ZDM (R)', x: 64, y: 56, zone: 'center', line: 'mid' },
      { slotId: 'la', position: 'LA', label: 'LA', x: 17, y: 34, zone: 'left', line: 'att' },
      { slotId: 'zom', position: 'ZOM', label: 'ZOM', x: 50, y: 34, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RA', x: 83, y: 34, zone: 'right', line: 'att' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 15, zone: 'center', line: 'att' },
    ],
  },
  '4-4-2': {
    id: '4-4-2',
    name: '4-4-2',
    format: '11v11',
    summary: 'Zwei kompakte Viererketten und direkte Doppelspitze für Umschaltmomente.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 14, y: 73, zone: 'left', line: 'def' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 37, y: 76, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 63, y: 76, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 86, y: 73, zone: 'right', line: 'def' },
      { slotId: 'la', position: 'LA', label: 'LM / LA', x: 15, y: 47, zone: 'left', line: 'mid' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 38, y: 51, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 62, y: 51, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RM / RA', x: 85, y: 47, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 37, y: 20, zone: 'center', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 63, y: 20, zone: 'center', line: 'att' },
    ],
  },
  '3-5-2': {
    id: '3-5-2',
    name: '3-5-2',
    format: '11v11',
    summary: 'Dreierkette mit starker Zentrumspräsenz, Schienenspielern und Doppelspitze.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 25, y: 75, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV (Z)', x: 50, y: 77, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 75, y: 75, zone: 'right', line: 'def' },
      { slotId: 'lv', position: 'LV', label: 'Schiene L', x: 13, y: 48, zone: 'left', line: 'mid' },
      { slotId: 'zdm', position: 'ZDM', label: 'ZDM', x: 50, y: 58, zone: 'center', line: 'mid' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 34, y: 43, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 66, y: 43, zone: 'center', line: 'mid' },
      { slotId: 'rv', position: 'RV', label: 'Schiene R', x: 87, y: 48, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 37, y: 19, zone: 'center', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 63, y: 19, zone: 'center', line: 'att' },
    ],
  },
  '4-1-4-1': {
    id: '4-1-4-1',
    name: '4-1-4-1',
    format: '11v11',
    summary: 'Fünf Mann im Mittelfeldblock mit klarem Anker-Sechser für hohe Spielkontrolle.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 14, y: 74, zone: 'left', line: 'def' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 37, y: 76, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 63, y: 76, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 86, y: 74, zone: 'right', line: 'def' },
      { slotId: 'zdm', position: 'ZDM', label: 'ZDM', x: 50, y: 58, zone: 'center', line: 'mid' },
      { slotId: 'la', position: 'LA', label: 'LM / LA', x: 15, y: 39, zone: 'left', line: 'mid' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 37, y: 41, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 63, y: 41, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RM / RA', x: 85, y: 39, zone: 'right', line: 'mid' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 17, zone: 'center', line: 'att' },
    ],
  },
  '3-4-3': {
    id: '3-4-3',
    name: '3-4-3',
    format: '11v11',
    summary: 'Offensivstarke Dreierkette mit Überzahl auf den Flügeln und mutigem Angriffspressing.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 25, y: 75, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV (Z)', x: 50, y: 77, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 75, y: 75, zone: 'right', line: 'def' },
      { slotId: 'lv', position: 'LV', label: 'Schiene L', x: 14, y: 49, zone: 'left', line: 'mid' },
      { slotId: 'zm_l', position: 'ZDM', label: 'ZDM (L)', x: 38, y: 52, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 62, y: 52, zone: 'center', line: 'mid' },
      { slotId: 'rv', position: 'RV', label: 'Schiene R', x: 86, y: 49, zone: 'right', line: 'mid' },
      { slotId: 'la', position: 'LA', label: 'LA', x: 20, y: 23, zone: 'left', line: 'att' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 15, zone: 'center', line: 'att' },
      { slotId: 'ra', position: 'RA', label: 'RA', x: 80, y: 23, zone: 'right', line: 'att' },
    ],
  },
  '5-3-2': {
    id: '5-3-2',
    name: '5-3-2',
    format: '11v11',
    summary: 'Sehr stabile Fünferkette gegen flügelstarke Top-Gegner mit gefährlichem Konter-Duo.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 12, y: 69, zone: 'left', line: 'def' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 31, y: 75, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV (Z)', x: 50, y: 77, zone: 'center', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 69, y: 75, zone: 'right', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 88, y: 69, zone: 'right', line: 'def' },
      { slotId: 'zdm', position: 'ZDM', label: 'ZDM', x: 50, y: 53, zone: 'center', line: 'mid' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 30, y: 45, zone: 'left', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 70, y: 45, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 37, y: 20, zone: 'center', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 63, y: 20, zone: 'center', line: 'att' },
    ],
  },
  // 9v9 Youth / Kompaktfeld formations
  '3-3-2': {
    id: '3-3-2',
    name: '3-3-2',
    format: '9v9',
    summary: 'Klassische 9er-Grundordnung mit stabiler Dreierkette und spielstarker Doppelspitze.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 20, y: 72, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV', x: 50, y: 75, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 80, y: 72, zone: 'right', line: 'def' },
      { slotId: 'la', position: 'LA', label: 'LM / LA', x: 18, y: 46, zone: 'left', line: 'mid' },
      { slotId: 'zm_c', position: 'ZM', label: 'ZM', x: 50, y: 49, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RM / RA', x: 82, y: 46, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 36, y: 20, zone: 'center', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 64, y: 20, zone: 'center', line: 'att' },
    ],
  },
  '3-2-3': {
    id: '3-2-3',
    name: '3-2-3',
    format: '9v9',
    summary: 'Offensives 9v9-System mit Dreier-Sturmreihe und zwei zentralen Spielmachern.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 20, y: 72, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV', x: 50, y: 75, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 80, y: 72, zone: 'right', line: 'def' },
      { slotId: 'zm_l', position: 'ZDM', label: 'ZDM (L)', x: 35, y: 50, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 65, y: 50, zone: 'center', line: 'mid' },
      { slotId: 'la', position: 'LA', label: 'LA', x: 18, y: 24, zone: 'left', line: 'att' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 16, zone: 'center', line: 'att' },
      { slotId: 'ra', position: 'RA', label: 'RA', x: 82, y: 24, zone: 'right', line: 'att' },
    ],
  },
  '2-4-2': {
    id: '2-4-2',
    name: '2-4-2',
    format: '9v9',
    summary: 'Dominantes 9v9-Mittelfeld mit Viererreihe für kurze Passwege und Gegenpressing.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 34, y: 74, zone: 'left', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 66, y: 74, zone: 'right', line: 'def' },
      { slotId: 'la', position: 'LA', label: 'LM / LA', x: 15, y: 47, zone: 'left', line: 'mid' },
      { slotId: 'zm_l', position: 'ZDM', label: 'ZM (L)', x: 38, y: 51, zone: 'center', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 62, y: 51, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RM / RA', x: 85, y: 47, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 36, y: 20, zone: 'center', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 64, y: 20, zone: 'center', line: 'att' },
    ],
  },
  // 7v7 Youth / Kleinfeld formations
  '2-3-1': {
    id: '2-3-1',
    name: '2-3-1',
    format: '7v7',
    summary: 'Ausgewogenes Kleinfeld-System mit klarer Dreiecksbildung auf jeder Bahn.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'IV / LV', x: 30, y: 72, zone: 'left', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'IV / RV', x: 70, y: 72, zone: 'right', line: 'def' },
      { slotId: 'la', position: 'LA', label: 'LM / LA', x: 18, y: 45, zone: 'left', line: 'mid' },
      { slotId: 'zm_c', position: 'ZM', label: 'ZM', x: 50, y: 48, zone: 'center', line: 'mid' },
      { slotId: 'ra', position: 'RA', label: 'RM / RA', x: 82, y: 45, zone: 'right', line: 'mid' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 18, zone: 'center', line: 'att' },
    ],
  },
  '3-2-1': {
    id: '3-2-1',
    name: '3-2-1',
    format: '7v7',
    summary: 'Defensiv kompakte 7v7-Ordnung mit starker Absicherung gegen schnelle Gegner.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'lv', position: 'LV', label: 'LV', x: 20, y: 70, zone: 'left', line: 'def' },
      { slotId: 'iv_c', position: 'IV', label: 'IV', x: 50, y: 74, zone: 'center', line: 'def' },
      { slotId: 'rv', position: 'RV', label: 'RV', x: 80, y: 70, zone: 'right', line: 'def' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 34, y: 44, zone: 'left', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 66, y: 44, zone: 'right', line: 'mid' },
      { slotId: 'st', position: 'ST', label: 'ST', x: 50, y: 18, zone: 'center', line: 'att' },
    ],
  },
  '2-2-2': {
    id: '2-2-2',
    name: '2-2-2',
    format: '7v7',
    summary: 'Direktes Kleinfeld-System mit Doppelspitze für mutige Offensivaktionen.',
    slots: [
      { slotId: 'tw', position: 'TW', label: 'TW', x: 50, y: 90, zone: 'center', line: 'gk' },
      { slotId: 'iv_l', position: 'IV', label: 'IV (L)', x: 32, y: 72, zone: 'left', line: 'def' },
      { slotId: 'iv_r', position: 'IV', label: 'IV (R)', x: 68, y: 72, zone: 'right', line: 'def' },
      { slotId: 'zm_l', position: 'ZM', label: 'ZM (L)', x: 30, y: 46, zone: 'left', line: 'mid' },
      { slotId: 'zm_r', position: 'ZM', label: 'ZM (R)', x: 70, y: 46, zone: 'right', line: 'mid' },
      { slotId: 'st_l', position: 'ST', label: 'ST (L)', x: 35, y: 19, zone: 'left', line: 'att' },
      { slotId: 'st_r', position: 'ST', label: 'ST (R)', x: 65, y: 19, zone: 'right', line: 'att' },
    ],
  },
};

export const FORMATION_LIST: FormationId[] = [
  '4-3-3',
  '4-2-3-1',
  '4-4-2',
  '3-5-2',
  '4-1-4-1',
  '3-4-3',
  '5-3-2',
];

export const ALL_FORMATION_IDS: FormationId[] = Object.keys(FORMATIONS) as FormationId[];

export function getFormationsForFormat(format: GameFormat = '11v11'): FormationId[] {
  return ALL_FORMATION_IDS.filter((id) => FORMATIONS[id].format === format);
}

export function getDefaultFormationForFormat(format: GameFormat = '11v11'): FormationId {
  if (format === '9v9') return '3-3-2';
  if (format === '7v7') return '2-3-1';
  return '4-3-3';
}

/**
 * Given normalized pitch coordinates (x: 0..100, y: 0..100), finds the closest slot
 * in the active formation. Used when dragging a player freely onto the field.
 */
export function findNearestSlot(
  formationId: FormationId,
  x: number,
  y: number
): FormationSlot {
  const slots = FORMATIONS[formationId].slots;
  let best = slots[0];
  let bestDist = Infinity;
  for (const slot of slots) {
    const dx = slot.x - x;
    const dy = slot.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = slot;
    }
  }
  return best;
}

/**
 * Remaps an existing lineup when switching formations so players stay as close
 * to their current roles as possible without losing anyone on the field.
 */
export function remapLineupToFormation(
  oldFormation: FormationId,
  newFormation: FormationId,
  oldLineup: Record<string, string>
): Record<string, string> {
  const oldSlots = FORMATIONS[oldFormation].slots;
  const newSlots = FORMATIONS[newFormation].slots;
  const assignedPlayers = new Set<string>();
  const nextLineup: Record<string, string> = {};

  // Pass 1: exact slotId match
  for (const ns of newSlots) {
    const existing = oldLineup[ns.slotId];
    if (existing && !assignedPlayers.has(existing)) {
      nextLineup[ns.slotId] = existing;
      assignedPlayers.add(existing);
    }
  }

  // Remaining players from old lineup with their old positions
  const remaining: { playerId: string; position: PositionCode; x: number; y: number }[] = [];
  for (const os of oldSlots) {
    const pid = oldLineup[os.slotId];
    if (pid && !assignedPlayers.has(pid)) {
      remaining.push({ playerId: pid, position: os.position, x: os.x, y: os.y });
    }
  }

  // Pass 2: same canonical position match
  for (const ns of newSlots) {
    if (nextLineup[ns.slotId]) continue;
    const idx = remaining.findIndex((r) => r.position === ns.position);
    if (idx !== -1) {
      nextLineup[ns.slotId] = remaining[idx].playerId;
      assignedPlayers.add(remaining[idx].playerId);
      remaining.splice(idx, 1);
    }
  }

  // Pass 3: nearest spatial coordinates
  for (const ns of newSlots) {
    if (nextLineup[ns.slotId]) continue;
    if (remaining.length === 0) break;
    let bestIdx = 0;
    let bestDist = Infinity;
    remaining.forEach((r, i) => {
      const dist = (r.x - ns.x) ** 2 + (r.y - ns.y) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    });
    nextLineup[ns.slotId] = remaining[bestIdx].playerId;
    assignedPlayers.add(remaining[bestIdx].playerId);
    remaining.splice(bestIdx, 1);
  }

  return nextLineup;
}
