export type PositionCode =
  | 'TW'
  | 'LV'
  | 'IV'
  | 'RV'
  | 'ZDM'
  | 'ZM'
  | 'ZOM'
  | 'LA'
  | 'RA'
  | 'ST';

export type PreferredFoot = 'rechts' | 'links' | 'beidfüßig';

export type FitnessStatus = 'fit' | 'angeschlagen' | 'fehlt';

export type GameFormat = '11v11' | '9v9' | '7v7';

export type AgeGroup =
  | 'E-Jugend'
  | 'D-Jugend'
  | 'C-Jugend'
  | 'B-Jugend'
  | 'A-Jugend'
  | 'Herren'
  | 'Frauen'
  | 'Alte Herren';

export type MatchDuration = 50 | 60 | 70 | 80 | 90;

export type TeamRole = 'head_coach' | 'assistant_coach';

export type FormationId =
  | '4-3-3'
  | '4-2-3-1'
  | '4-4-2'
  | '3-5-2'
  | '4-1-4-1'
  | '3-4-3'
  | '5-3-2'
  | '3-3-2'
  | '3-2-3'
  | '2-4-2'
  | '2-3-1'
  | '3-2-1'
  | '2-2-2';

export type FieldZone = 'left' | 'center' | 'right';

export type FieldLine = 'gk' | 'def' | 'mid' | 'att';

export type ConfidenceLevel = 'niedrig' | 'mittel' | 'hoch';

export type OpponentStrength = 'schwach' | 'mittel' | 'stark';

export type OpponentStyle = 'Ballbesitz' | 'Pressing' | 'Konter' | 'Kompakt';

export interface RatingHistoryEntry {
  date: string; // YYYY-MM-DD
  pace: number;
  technique: number;
  defense: number;
}

export interface Player {
  id: string;
  name: string;
  number: number;
  foot: PreferredFoot;
  primaryPositions: PositionCode[];
  pace: number; // 1–10: Tempo / Dynamik
  technique: number; // 1–10: Technik / Spielaufbau
  defense: number; // 1–10: Zweikampf / Defensivstärke
  status: FitnessStatus;
  archived?: boolean;
  ratingHistory?: RatingHistoryEntry[];
}

export interface MatchStint {
  playerId: string;
  position: PositionCode;
  minuteStart: number; // 0..duration-1
  minuteEnd: number; // 1..duration
}

export interface GoalEvent {
  minute: number; // 1..duration
  type: 'for' | 'against';
  scorerId?: string;
  zone?: FieldZone | 'standard';
}

export interface MatchRecord {
  id: string;
  date: string;
  season?: string;
  durationMinutes?: number;
  opponentId?: string;
  opponentName: string;
  opponentStrength: OpponentStrength;
  opponentStyle: OpponentStyle;
  isHome?: boolean;
  formationPlayed?: FormationId;
  fixtureId?: string;
  goalsFor: number;
  goalsAgainst: number;
  stints: MatchStint[];
  goalEvents: GoalEvent[];
  notes?: string;
}

export type FixtureStatus = 'scheduled' | 'played' | 'postponed';

export type FixtureCompetition = 'Liga' | 'Pokal' | 'Testspiel';

export interface LeagueFixture {
  id: string;
  season: string;
  matchday?: number;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  competition: FixtureCompetition;
  homeTeam: string;
  awayTeam: string;
  homeGoals?: number;
  awayGoals?: number;
  status: FixtureStatus;
  homeOpponentId?: string;
  awayOpponentId?: string;
  linkedMatchId?: string;
  notes?: string;
}

export type LeagueFormChar = 'S' | 'U' | 'N';

export interface LeagueStandingRow {
  teamKey: string;
  teamName: string;
  isOwnTeam: boolean;
  opponentId?: string;
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  ppg: number;
  homePlayed: number;
  homePoints: number;
  homeGoalsFor: number;
  homeGoalsAgainst: number;
  awayPlayed: number;
  awayPoints: number;
  awayGoalsFor: number;
  awayGoalsAgainst: number;
  form: LeagueFormChar[]; // newest last, up to 5
  eloRating: number; // centered around 1500
  attackIndex: number; // SOS-adjusted goals scored per match vs league average
  defenseIndex: number; // SOS-adjusted goals conceded per match vs league average (lower = better)
  sosRating: number; // average Elo of opponents faced so far
}

export interface CommonOpponentComparison {
  commonTeamName: string;
  commonTeamRank: number | null;
  commonTeamElo: number | null;
  ownMatches: Array<{
    date: string;
    isHome: boolean;
    goalsFor: number;
    goalsAgainst: number;
    result: LeagueFormChar;
  }>;
  targetOpponentMatches: Array<{
    date: string;
    isHome: boolean;
    goalsFor: number;
    goalsAgainst: number;
    result: LeagueFormChar;
  }>;
  ownPpg: number;
  targetOpponentPpg: number;
  edge: 'vorteil' | 'ausgeglichen' | 'nachteil';
}

export interface HeadToHeadSummary {
  matches: Array<{
    date: string;
    isHome: boolean;
    goalsFor: number;
    goalsAgainst: number;
    result: LeagueFormChar;
    formationPlayed?: FormationId;
    source: 'match_record' | 'league_fixture';
  }>;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface OpponentLeagueBriefing {
  opponentName: string;
  standing: LeagueStandingRow | null;
  ownStanding: LeagueStandingRow | null;
  leagueAvgGoalsPerTeam: number;
  nextFixture: LeagueFixture | null;
  isNextMatchHome: boolean | null;
  recentFixtures: LeagueFixture[];
  commonOpponents: CommonOpponentComparison[];
  headToHead: HeadToHeadSummary;
  eloDelta: number; // ownElo - oppElo (positive = we are stronger)
  xgfAdjustment: number; // bounded delta for matchupEngine
  xgaAdjustment: number; // bounded delta for matchupEngine
  confidence: ConfidenceLevel;
  tacticalSignals: string[];
}

export interface OpponentProfile {
  id: string;
  name: string;
  leagueContext: string;
  pressingHeight: number; // 1–10
  buildupStrength: number; // 1–10
  wingFocus: number; // 1–10 (1 = Zentrumsfokus, 10 = Flügelfokus)
  strongSide: 'links' | 'ausgeglichen' | 'rechts';
  counterThreat: number; // 1–10
  setPieceThreat: number; // 1–10
  notes: string;
}

export interface FormationSlot {
  slotId: string;
  position: PositionCode;
  label: string;
  x: number; // 0..100 (left to right)
  y: number; // 0..100 (0 = opponent goal, 100 = own goal)
  zone: FieldZone;
  line: FieldLine;
}

export interface FormationDefinition {
  id: FormationId;
  name: string;
  format: GameFormat;
  summary: string;
  slots: FormationSlot[];
}

export type LineupMap = Record<string, string>; // slotId -> playerId

export interface TeamBaseline {
  totalMatches: number;
  totalMinutes: number;
  matchDuration: number;
  goalsForPer90: number;
  goalsAgainstPer90: number;
  positionBaselines: Record<
    PositionCode,
    {
      minutes: number;
      gfPer90: number;
      gaPer90: number;
    }
  >;
}

export interface PositionSplitStat {
  playerId: string;
  position: PositionCode;
  minutes: number;
  matches: number;
  goalsForOn: number;
  goalsAgainstOn: number;
  rawGF90: number;
  rawGA90: number;
  offMinutes: number;
  offGF90: number;
  offGA90: number;
  shrunkGF90: number;
  shrunkGA90: number;
  offImpact: number; // shrunkGF90 - baselineGF90 (positive = more goals scored)
  defImpact: number; // baselineGA90 - shrunkGA90 (positive = fewer goals conceded)
  rawOffDelta: number; // rawGF90 - offGF90
  rawDefPctDelta: number; // percentage change in GA90 vs baseline (negative = fewer conceded)
  empiricalWeight: number; // 0..1 weight of empirical data vs prior
  confidence: ConfidenceLevel;
}

export interface CombinedPositionEvaluation {
  playerId: string;
  position: PositionCode;
  baseFitScore: number; // 0..100
  empiricalScore: number; // 0..100
  combinedScore: number; // 0..100
  empiricalWeight: number; // 0..1
  split: PositionSplitStat | null;
  confidence: ConfidenceLevel;
  explanation: string;
}

export interface SynergyPair {
  playerAId: string;
  playerBId: string;
  playerAName: string;
  playerBName: string;
  sharedMinutes: number;
  sharedMatches: number;
  gfPer90: number;
  gaPer90: number;
  netDeltaPer90: number; // (gf90 - ga90) - (teamGF90 - teamGA90)
  shrunkNetDelta: number;
  confidence: ConfidenceLevel;
  label: string; // e.g. "Flügel-Tandem" or "Innenverteidiger-Duo"
}

export interface SlotEvaluation {
  slot: FormationSlot;
  player: Player | null;
  evaluation: CombinedPositionEvaluation | null;
  opponentAdjustedScore: number;
  matchupWarning: string | null;
  matchupAdvantage: string | null;
}

export interface ZoneMetrics {
  zone: FieldZone;
  label: string;
  offenseRating: number; // 0..100
  defenseRating: number; // 0..100
  overallRating: number; // 0..100
  opponentThreat: number; // 0..100
  warning: string | null;
}

export interface LineupEvaluation {
  formation: FormationId;
  expectedGoalsFor: number;
  expectedGoalsAgainst: number;
  winProb: number; // 0..100
  drawProb: number; // 0..100
  lossProb: number; // 0..100
  matchupFitScore: number; // 0..100
  dominanceIndex: number; // -100..+100
  riskRewardProfile: 'Kontrolliert' | 'Ausgewogen' | 'Offensiv-Risiko' | 'Defensiv-Stabil';
  slotEvaluations: SlotEvaluation[];
  activeSynergies: SynergyPair[];
  zoneMetrics: Record<FieldZone, ZoneMetrics>;
  warnings: string[];
  advantages: string[];
}

export interface LineupDiffSummary {
  headline: string;
  detail: string;
  deltaXG: number;
  deltaXGA: number;
  deltaMatchupFit: number;
}

export interface SubstitutionScenario {
  trigger: string;
  situation: 'Rückstand' | 'Führung' | 'Belastung';
  playerOutId: string;
  playerOutName: string;
  playerInId: string;
  playerInName: string;
  targetPosition: PositionCode;
  deltaXG: number;
  deltaXGA: number;
  rationale: string;
}

export interface StrategyLever {
  title: string;
  metric: string;
  detail: string;
  confidence: ConfidenceLevel;
  category: 'offense' | 'defense' | 'synergy';
}

export interface MatchStrategyReport {
  generatedAt: string;
  clubName: string;
  ageGroup?: AgeGroup;
  opponent: OpponentProfile;
  formation: FormationId;
  evaluation: LineupEvaluation;
  formationRationale: string;
  offensiveFocus: {
    primaryCorridor: FieldZone;
    headline: string;
    bullets: string[];
  };
  defensiveFocus: {
    criticalCorridor: FieldZone;
    headline: string;
    bullets: string[];
  };
  topLevers: StrategyLever[];
  substitutions: SubstitutionScenario[];
  leagueBriefing?: OpponentLeagueBriefing | null;
}

export interface TeamSummary {
  id: string;
  name: string;
  role: TeamRole;
  ageGroup?: AgeGroup;
  gameFormat: GameFormat;
  matchDuration: MatchDuration;
  season: string;
  isPersonalWorkspace?: boolean;
}

export interface TeamMember {
  uid: string;
  displayName: string;
  role: TeamRole;
  joinedAt?: string;
}

export interface ImprintInfo {
  operatorName: string;
  streetAddress: string;
  cityPostal: string;
  contactEmail: string;
  clubOrOrg?: string;
}

export interface AppDataState {
  clubName: string;
  leagueName?: string;
  externalTeamUrl?: string;
  ageGroup?: AgeGroup;
  players: Player[];
  matches: MatchRecord[];
  opponents: OpponentProfile[];
  leagueFixtures?: LeagueFixture[];
  activeOpponentId: string;
  activeFormation: FormationId;
  lineup: LineupMap;
  gameFormat?: GameFormat;
  matchDuration?: MatchDuration;
  activeSeason?: string;
  recencyWeighting?: boolean;
}
