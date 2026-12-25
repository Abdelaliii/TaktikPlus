import { FORMATIONS } from '../engine/formations';
import {
  FitnessStatus,
  FormationId,
  LineupMap,
  Player,
  PositionCode,
  PreferredFoot,
} from '../types/tactics';

interface RoleBlueprint {
  primary: PositionCode;
  secondaryPool: PositionCode[];
  preferredNumbers: number[];
  paceRange: [number, number];
  techniqueRange: [number, number];
  defenseRange: [number, number];
  footWeights: Array<[PreferredFoot, number]>;
}

const FIRST_NAMES = [
  'Lukas',
  'Jonas',
  'Leon',
  'Noah',
  'Paul',
  'Elias',
  'Ben',
  'Finn',
  'Tim',
  'Moritz',
  'Niklas',
  'Julian',
  'Jan',
  'Felix',
  'Maximilian',
  'David',
  'Tom',
  'Fabian',
  'Tobias',
  'Yusuf',
  'Emre',
  'Samir',
  'Mateo',
  'Luka',
  'Kilian',
  'Hendrik',
  'Simon',
  'Philipp',
  'Timo',
  'Nico',
  'Karim',
  'Amir',
  'Denis',
  'Bastian',
  'Florian',
  'Robin',
];

const LAST_NAMES = [
  'Müller',
  'Schneider',
  'Fischer',
  'Weber',
  'Meyer',
  'Wagner',
  'Becker',
  'Hoffmann',
  'Schäfer',
  'Koch',
  'Bauer',
  'Richter',
  'Klein',
  'Wolf',
  'Schröder',
  'Neumann',
  'Schwarz',
  'Zimmermann',
  'Braun',
  'Krüger',
  'Hofmann',
  'Hartmann',
  'Lange',
  'Schmitt',
  'Werner',
  'Krause',
  'Meier',
  'Lehmann',
  'Schmid',
  'Schulze',
  'Yilmaz',
  'Kovac',
  'Demir',
  'Albrecht',
  'Keller',
  'Vogt',
];

/**
 * Balanced 15-player squad template covering every tactical zone across 11v11, 9v9 and 7v7:
 * 2 GK, 5 Defenders, 4 Midfielders, 4 Attackers/Wingers.
 */
const SQUAD_TEMPLATE_15: RoleBlueprint[] = [
  {
    primary: 'TW',
    secondaryPool: [],
    preferredNumbers: [1, 22, 30],
    paceRange: [4, 6],
    techniqueRange: [5, 8],
    defenseRange: [7, 9],
    footWeights: [['rechts', 0.78], ['links', 0.14], ['beidfüßig', 0.08]],
  },
  {
    primary: 'LV',
    secondaryPool: ['LA', 'IV'],
    preferredNumbers: [3, 13, 23],
    paceRange: [7, 9],
    techniqueRange: [6, 8],
    defenseRange: [6, 8],
    footWeights: [['links', 0.8], ['beidfüßig', 0.15], ['rechts', 0.05]],
  },
  {
    primary: 'IV',
    secondaryPool: ['ZDM', 'LV'],
    preferredNumbers: [4, 15, 24],
    paceRange: [5, 7],
    techniqueRange: [5, 8],
    defenseRange: [7, 9],
    footWeights: [['rechts', 0.65], ['links', 0.25], ['beidfüßig', 0.1]],
  },
  {
    primary: 'IV',
    secondaryPool: ['RV', 'ZDM'],
    preferredNumbers: [5, 14, 25],
    paceRange: [5, 8],
    techniqueRange: [6, 8],
    defenseRange: [7, 9],
    footWeights: [['links', 0.45], ['rechts', 0.45], ['beidfüßig', 0.1]],
  },
  {
    primary: 'RV',
    secondaryPool: ['RA', 'IV'],
    preferredNumbers: [2, 12, 21],
    paceRange: [7, 9],
    techniqueRange: [6, 8],
    defenseRange: [6, 9],
    footWeights: [['rechts', 0.85], ['beidfüßig', 0.15]],
  },
  {
    primary: 'ZDM',
    secondaryPool: ['ZM', 'IV'],
    preferredNumbers: [6, 16, 26],
    paceRange: [5, 7],
    techniqueRange: [6, 8],
    defenseRange: [7, 9],
    footWeights: [['rechts', 0.65], ['links', 0.2], ['beidfüßig', 0.15]],
  },
  {
    primary: 'ZM',
    secondaryPool: ['ZDM', 'ZOM'],
    preferredNumbers: [8, 18, 28],
    paceRange: [6, 8],
    techniqueRange: [7, 9],
    defenseRange: [6, 8],
    footWeights: [['rechts', 0.55], ['links', 0.2], ['beidfüßig', 0.25]],
  },
  {
    primary: 'ZM',
    secondaryPool: ['ZOM', 'LA'],
    preferredNumbers: [14, 17, 27],
    paceRange: [6, 8],
    techniqueRange: [6, 9],
    defenseRange: [5, 8],
    footWeights: [['rechts', 0.5], ['links', 0.3], ['beidfüßig', 0.2]],
  },
  {
    primary: 'ZOM',
    secondaryPool: ['ZM', 'ST', 'RA'],
    preferredNumbers: [10, 20, 29],
    paceRange: [6, 9],
    techniqueRange: [7, 10],
    defenseRange: [4, 6],
    footWeights: [['rechts', 0.45], ['links', 0.25], ['beidfüßig', 0.3]],
  },
  {
    primary: 'LA',
    secondaryPool: ['ST', 'RA'],
    preferredNumbers: [11, 19, 31],
    paceRange: [7, 10],
    techniqueRange: [6, 9],
    defenseRange: [4, 6],
    footWeights: [['rechts', 0.55], ['links', 0.25], ['beidfüßig', 0.2]],
  },
  {
    primary: 'ST',
    secondaryPool: ['LA', 'RA'],
    preferredNumbers: [9, 19, 33],
    paceRange: [7, 9],
    techniqueRange: [6, 9],
    defenseRange: [4, 6],
    footWeights: [['rechts', 0.6], ['links', 0.2], ['beidfüßig', 0.2]],
  },
  {
    primary: 'RA',
    secondaryPool: ['LA', 'ST'],
    preferredNumbers: [7, 17, 32],
    paceRange: [7, 10],
    techniqueRange: [6, 9],
    defenseRange: [4, 6],
    footWeights: [['links', 0.5], ['rechts', 0.3], ['beidfüßig', 0.2]],
  },
  {
    primary: 'TW',
    secondaryPool: [],
    preferredNumbers: [12, 22, 34],
    paceRange: [4, 6],
    techniqueRange: [5, 7],
    defenseRange: [6, 8],
    footWeights: [['rechts', 0.75], ['links', 0.2], ['beidfüßig', 0.05]],
  },
  {
    primary: 'IV',
    secondaryPool: ['LV', 'RV', 'ZDM'],
    preferredNumbers: [15, 24, 35],
    paceRange: [6, 8],
    techniqueRange: [5, 7],
    defenseRange: [6, 8],
    footWeights: [['rechts', 0.6], ['links', 0.3], ['beidfüßig', 0.1]],
  },
  {
    primary: 'ST',
    secondaryPool: ['ZOM', 'LA', 'RA'],
    preferredNumbers: [18, 21, 36],
    paceRange: [7, 9],
    techniqueRange: [6, 8],
    defenseRange: [4, 6],
    footWeights: [['rechts', 0.5], ['links', 0.25], ['beidfüßig', 0.25]],
  },
];

function randInt(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickWeightedFoot(
  weights: Array<[PreferredFoot, number]>,
  rng: () => number
): PreferredFoot {
  const r = rng();
  let acc = 0;
  for (const [foot, weight] of weights) {
    acc += weight;
    if (r <= acc) return foot;
  }
  return weights[0][0];
}

function clampRating(val: number): number {
  return Math.max(1, Math.min(10, Math.round(val)));
}

function buildInitialHistory(pace: number, technique: number, defense: number, rng: () => number) {
  const now = new Date();
  const fmt = (daysAgo: number) => {
    const d = new Date(now.getTime() - daysAgo * 86_400_000);
    return d.toISOString().slice(0, 10);
  };
  const delta1 = rng() < 0.5 ? -1 : 0;
  const delta2 = rng() < 0.45 ? -1 : 0;
  return [
    {
      date: fmt(56),
      pace: clampRating(pace + delta1),
      technique: clampRating(technique + delta2),
      defense: clampRating(defense + (rng() < 0.4 ? -1 : 0)),
    },
    {
      date: fmt(28),
      pace: clampRating(pace + (rng() < 0.3 ? -1 : 0)),
      technique: clampRating(technique + delta2),
      defense,
    },
    {
      date: fmt(0),
      pace,
      technique,
      defense,
    },
  ];
}

/**
 * Generates `count` (default 15) realistic, position-balanced random players ready for immediate
 * tactical simulation without colliding with existing squad names or jersey numbers.
 */
export function generateRandomPlayers(
  count = 15,
  existingPlayers: Player[] = [],
  rng: () => number = Math.random
): Player[] {
  const usedNames = new Set(existingPlayers.map((p) => p.name.trim().toLowerCase()));
  const usedNumbers = new Set(existingPlayers.map((p) => p.number));

  const allocateNumber = (preferred: number[]): number => {
    for (const num of preferred) {
      if (num >= 1 && num <= 99 && !usedNumbers.has(num)) {
        usedNumbers.add(num);
        return num;
      }
    }
    for (let n = 1; n <= 99; n += 1) {
      if (!usedNumbers.has(n)) {
        usedNumbers.add(n);
        return n;
      }
    }
    return randInt(1, 99, rng);
  };

  const allocateName = (): string => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
      const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
      const candidate = `${first} ${last}`;
      if (!usedNames.has(candidate.toLowerCase())) {
        usedNames.add(candidate.toLowerCase());
        return candidate;
      }
    }
    const fallback = `Spieler ${usedNames.size + 1}`;
    usedNames.add(fallback.toLowerCase());
    return fallback;
  };

  const batchStamp = Date.now().toString(36);
  const created: Player[] = [];

  for (let i = 0; i < count; i += 1) {
    const blueprint = SQUAD_TEMPLATE_15[i % SQUAD_TEMPLATE_15.length];
    const pace = randInt(blueprint.paceRange[0], blueprint.paceRange[1], rng);
    const technique = randInt(blueprint.techniqueRange[0], blueprint.techniqueRange[1], rng);
    const defense = randInt(blueprint.defenseRange[0], blueprint.defenseRange[1], rng);

    const primaryPositions: PositionCode[] = [blueprint.primary];
    if (blueprint.secondaryPool.length > 0 && rng() < 0.72) {
      const sec = blueprint.secondaryPool[Math.floor(rng() * blueprint.secondaryPool.length)];
      if (sec !== blueprint.primary) {
        primaryPositions.push(sec);
      }
    }

    // Keep the starting core fit; mark at most 1 rotation player as 'angeschlagen' for realism
    const status: FitnessStatus = i === 13 && rng() < 0.65 ? 'angeschlagen' : 'fit';

    created.push({
      id: `p_sim_${batchStamp}_${i + 1}_${Math.floor(rng() * 9000 + 1000)}`,
      name: allocateName(),
      number: allocateNumber(blueprint.preferredNumbers),
      foot: pickWeightedFoot(blueprint.footWeights, rng),
      primaryPositions,
      pace,
      technique,
      defense,
      status,
      archived: false,
      ratingHistory: buildInitialHistory(pace, technique, defense, rng),
    });
  }

  return created.sort((a, b) => a.number - b.number);
}

/**
 * Fills any vacant slots in `currentLineup` for `formation` with the best-fitting available
 * non-archived players so newly generated squads are immediately playable on the Tactical Pitch.
 */
export function fillVacantLineupSlots(
  formation: FormationId,
  currentLineup: LineupMap,
  allPlayers: Player[]
): LineupMap {
  const def = FORMATIONS[formation];
  const validIds = new Set(allPlayers.filter((p) => !p.archived).map((p) => p.id));

  const next: LineupMap = {};
  const assigned = new Set<string>();

  for (const slot of def.slots) {
    const pid = currentLineup[slot.slotId];
    if (pid && validIds.has(pid) && !assigned.has(pid)) {
      next[slot.slotId] = pid;
      assigned.add(pid);
    }
  }

  const pool = allPlayers.filter((p) => !p.archived && p.status !== 'fehlt' && !assigned.has(p.id));

  const scoreForSlot = (p: Player, pos: PositionCode): number => {
    let score = p.pace + p.technique + p.defense;
    if (p.primaryPositions[0] === pos) score += 40;
    else if (p.primaryPositions.includes(pos)) score += 26;
    else if (pos === 'TW') score -= 40;
    else if (p.primaryPositions[0] === 'TW') score -= 35;
    if (p.status === 'angeschlagen') score -= 8;
    return score;
  };

  for (const slot of def.slots) {
    if (next[slot.slotId]) continue;
    const candidates = pool
      .filter((p) => !assigned.has(p.id))
      .sort((a, b) => scoreForSlot(b, slot.position) - scoreForSlot(a, slot.position));
    const pick = candidates[0];
    if (pick) {
      next[slot.slotId] = pick.id;
      assigned.add(pick.id);
    }
  }

  return next;
}
