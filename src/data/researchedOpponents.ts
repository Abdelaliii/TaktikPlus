import { OpponentProfile } from '../types/tactics';

/**
 * Web-researched tactical profiles of 10 real German Regionalliga & Oberliga traditional clubs
 * (2025/26 scouting synthesis) so coaches can test Matchup evaluation, AI Scouting, and Strategy
 * Reports against authentic, distinct tactical styles.
 */
export const RESEARCHED_OPPONENTS: OpponentProfile[] = [
  {
    id: 'opp_res_stuttgarter_kickers',
    name: 'SV Stuttgarter Kickers',
    leagueContext: 'Regionalliga Südwest · Ballbesitz & Aufstiegskurs',
    pressingHeight: 8,
    buildupStrength: 9,
    wingFocus: 7,
    strongSide: 'rechts',
    counterThreat: 6,
    setPieceThreat: 7,
    notes:
      'Recherchiertes Profil (Waldau): Sehr dominanter, gepflegter Spielaufbau aus der Viererkette mit spielstarken Achtern und dynamischem Gegenpressing. Überlädt häufig die rechte Halbspur; anfällig bei schnellen Diagonalverlagerungen nach Ballgewinn.',
  },
  {
    id: 'opp_res_kickers_offenbach',
    name: 'Kickers Offenbach',
    leagueContext: 'Regionalliga Südwest · Physis & Wucht',
    pressingHeight: 8,
    buildupStrength: 6,
    wingFocus: 8,
    strongSide: 'links',
    counterThreat: 7,
    setPieceThreat: 9,
    notes:
      'Recherchiertes Profil (Bieberer Berg): Sehr physisch, direkt und vertikal mit frühem Anlaufen und wuchtigem Flügelspiel samt vielen Flanken in den Strafraum. Extrem gefährlich bei Ecken und Freistößen, bietet bei hohem Aufrücken aber Konterräume.',
  },
  {
    id: 'opp_res_fortuna_koeln',
    name: 'SC Fortuna Köln',
    leagueContext: 'Regionalliga West · Disziplin & Kontrolle',
    pressingHeight: 6,
    buildupStrength: 8,
    wingFocus: 5,
    strongSide: 'ausgeglichen',
    counterThreat: 5,
    setPieceThreat: 7,
    notes:
      'Recherchiertes Profil (Südstadt): Taktisch sehr reif und kompakt mit sauberem, geduldigem Spielaufbau aus stabiler Grundordnung. Vermeidet wilde Umschaltphasen und bestraft ungeduldiges Herausstechen aus der Kette sofort.',
  },
  {
    id: 'opp_res_chemie_leipzig',
    name: 'BSG Chemie Leipzig',
    leagueContext: 'Regionalliga Nordost · Kampf & Umschaltspiel',
    pressingHeight: 4,
    buildupStrength: 4,
    wingFocus: 6,
    strongSide: 'links',
    counterThreat: 9,
    setPieceThreat: 8,
    notes:
      'Recherchiertes Profil (Leutzsch): Bedingungsloser Einsatz, extrem kompakte und tiefe Defensivblockade mit blitzschnellem Umschalten nach Ballgewinn im Mittelfeld. Sehr effizient bei Standardsituationen und gefährlich in der Schlussphase.',
  },
  {
    id: 'opp_res_altona_93',
    name: 'Altona 93',
    leagueContext: 'Oberliga Hamburg · Offensives Ballbesitzteam',
    pressingHeight: 7,
    buildupStrength: 8,
    wingFocus: 7,
    strongSide: 'rechts',
    counterThreat: 6,
    setPieceThreat: 6,
    notes:
      'Recherchiertes Profil (Adolf-Jäger-Kampfbahn): Offensivfreudige, ballbesitzstarke Mannschaft, die gegen tiefstehende Gegner spielerische Lösungen über Halbräume und Flügel sucht. Hohes Risiko im letzten Drittel öffnet Räume hinter den Außenverteidigern.',
  },
  {
    id: 'opp_res_rw_oberhausen',
    name: 'Rot-Weiß Oberhausen',
    leagueContext: 'Regionalliga West · Zweikampf & Außenbahnen',
    pressingHeight: 7,
    buildupStrength: 6,
    wingFocus: 8,
    strongSide: 'rechts',
    counterThreat: 7,
    setPieceThreat: 8,
    notes:
      'Recherchiertes Profil (Niederrheinstadion): Mentalitätsstarker, physisch robuster Revierklub mit hoher Zweikampf-Intensität und zielstrebigem Offensivspiel über die Außenbahnen. Stark bei zweiten Bällen und ruhenden Bällen.',
  },
  {
    id: 'opp_res_wuppertaler_sv',
    name: 'Wuppertaler SV',
    leagueContext: 'Regionalliga West · Flexibel & Umschaltstark',
    pressingHeight: 6,
    buildupStrength: 7,
    wingFocus: 6,
    strongSide: 'links',
    counterThreat: 8,
    setPieceThreat: 6,
    notes:
      'Recherchiertes Profil (Stadion am Zoo): Wechselt situativ zwischen kontrolliertem Ballbesitzanspruch und schnellen Umschaltmomenten über individuelle Offensivklasse auf links. Lässt phasenweise Räume zwischen Abwehr und Sechser.',
  },
  {
    id: 'opp_res_hessen_kassel',
    name: 'KSV Hessen Kassel',
    leagueContext: 'Regionalliga Südwest · Kompakt & Laufstark',
    pressingHeight: 4,
    buildupStrength: 5,
    wingFocus: 7,
    strongSide: 'rechts',
    counterThreat: 8,
    setPieceThreat: 7,
    notes:
      'Recherchiertes Profil (Auestadion): Sehr disziplinierte Defensivordnung im kompakten Mittelfeldblock mit enormer Laufbereitschaft. Verengt das Zentrum konsequent und startet direkte Konter über den rechten Flügel.',
  },
  {
    id: 'opp_res_lok_leipzig',
    name: '1. FC Lokomotive Leipzig',
    leagueContext: 'Regionalliga Nordost · Intensives Pressing',
    pressingHeight: 9,
    buildupStrength: 6,
    wingFocus: 6,
    strongSide: 'ausgeglichen',
    counterThreat: 7,
    setPieceThreat: 9,
    notes:
      'Recherchiertes Profil (Probstheida): Sehr intensive, wuchtige Spielweise mit frühem Angriffspressing, hoher Zweikampf-Aggressivität und massiver Strafraumpräsenz bei Standards. Erzwingt Fehler im gegnerischen Spielaufbau.',
  },
  {
    id: 'opp_res_eintracht_trier',
    name: 'SV Eintracht Trier',
    leagueContext: 'Regionalliga Südwest · Geschlossener Block',
    pressingHeight: 5,
    buildupStrength: 5,
    wingFocus: 6,
    strongSide: 'links',
    counterThreat: 8,
    setPieceThreat: 7,
    notes:
      'Recherchiertes Profil (Moselstadion): Lebt von mannschaftlicher Geschlossenheit, leidenschaftlicher Defensivarbeit im kompakten Block und zielstrebigem Umschaltspiel in die Tiefe, besonders über die linke Außenbahn.',
  },
];

/**
 * Returns copies of all researched real German opponents not yet present in the workspace
 * (deduplicated case-insensitively by club name and ID).
 */
export function getMissingResearchedOpponents(existing: OpponentProfile[]): OpponentProfile[] {
  const existingNames = new Set(existing.map((o) => o.name.trim().toLowerCase()));
  const existingIds = new Set(existing.map((o) => o.id));
  return RESEARCHED_OPPONENTS.filter(
    (opp) => !existingNames.has(opp.name.trim().toLowerCase()) && !existingIds.has(opp.id)
  ).map((opp) => ({ ...opp }));
}
