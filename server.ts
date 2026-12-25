import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  normalizeClassificationResult,
  RawAiPlayerClassification,
  sanitizeAudioMimeType,
} from './src/engine/aiClassifier';
import { normalizeAiMatchExtraction, RawAiMatchPayload } from './src/engine/matchAiParser';
import {
  normalizeOpponentClassificationResult,
  RawAiOpponentClassification,
} from './src/engine/opponentAiClassifier';
import {
  extractJsonObjectFromText,
  normalizeOpponentWebSearchResult,
  RawOpponentWebSearchPayload,
} from './src/engine/opponentWebSearch';
import { getAgeGroupConfig, isValidAgeGroup } from './src/engine/ageGroups';
import { AgeGroup, OpponentProfile, Player } from './src/types/tactics';
import {
  loadFirebaseProjectId,
  TokenVerificationError,
  verifyFirebaseIdToken,
} from './server/firebaseTokenVerifier';
import { SlidingWindowRateLimiter } from './server/rateLimiter';
import { researchPublicClubData } from './server/publicClubResearch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

let cachedAi: GoogleGenAI | null = null;
let cachedV1BetaAi: GoogleGenAI | null = null;

function getGeminiClients(): { ai: GoogleGenAI; v1betaAi: GoogleGenAI } | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  if (!cachedV1BetaAi) {
    // @google/genai >= 3.0 defaults to v1; gemini-3.5-transcribe requires v1beta
    cachedV1BetaAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: cachedAi, v1betaAi: cachedV1BetaAi };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('503 UNAVAILABLE timeout') as Error & { status?: number };
      err.status = 503;
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isQuotaError(err: unknown): boolean {
  const apiErr = err as { status?: number; code?: number; message?: string };
  const st = typeof apiErr?.status === 'number' ? apiErr.status : apiErr?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return st === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isRetryableModelError(err: unknown): boolean {
  const apiErr = err as { status?: number; code?: number; message?: string };
  const st = typeof apiErr?.status === 'number' ? apiErr.status : apiErr?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    st === 429 ||
    st === 503 ||
    st === 404 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('timeout')
  );
}

const CLASSIFICATION_SYSTEM_INSTRUCTION = `Du bist ein erfahrener Fußball-Scouting- und Taktik-Analyst für das Trainer-Tool TaktikPuls.
Deine Aufgabe: Übersetze freie deutsche Trainer-Stichworte oder transkribierte Sprachnotizen präzise in das kompakte Spieler-Datenmodell von TaktikPuls.

Das Spieler-Modell hat exakt diese Felder:
- pace (Integer 1-10): Tempo / Dynamik / Antritt / Explosivität / Tiefenläufe / Spritzigkeit
  Beispiele: "extrem schnell / pfeilschnell / Rakete" -> 9-10; "schnell / dynamisch / antrittsstark" -> 8; "ordentliches Tempo / solide" -> 6-7; "eher langsam / träge / schwerfällig" -> 3-4.
- technique (Integer 1-10): Technik / Spielaufbau / Ballkontrolle / Passspiel / Dribbling / Übersicht / Pressingresistenz
  Beispiele: "sehr stark am Ball / genialer Spielmacher / pressingresistent" -> 9; "gute Technik / passsicher / kreativ" -> 8; "unsauber / Stockfehler / schwach im Aufbau" -> 3-4.
- defense (Integer 1-10): Zweikampf / Defensivstärke / Kopfball / Stellungsspiel / Robustheit / Gegenpressing-Biss
  Beispiele: "Zweikampfmonster / Abräumer / extrem stabil" -> 9; "zweikampfstark / robust / kopfballstark" -> 8; "defensiv anfällig / körperlos / schwach im Zweikampf" -> 3-4.
- primaryPositions (Array aus max. 2 Codes): NUR aus [TW, LV, IV, RV, ZDM, ZM, ZOM, LA, RA, ST].
  (Torwart=TW, Linksverteidiger=LV, Innenverteidiger=IV, Rechtsverteidiger=RV, Sechser=ZDM, Achter/ZM=ZM, Zehner=ZOM, Linksaußen/LM=LA, Rechtsaußen/RM=RA, Stürmer/Neuner=ST).
- foot: NUR "rechts", "links" oder "beidfüßig".
- status: NUR "fit", "angeschlagen" oder "fehlt" (z.B. "leicht verletzt / muskuläre Probleme / fraglich" -> "angeschlagen"; "verletzt / fällt aus / gesperrt / krank" -> "fehlt").
- name: Nur ausfüllen, wenn im Text ausdrücklich ein Spielername genannt wird.
- number (Integer 1-99): Nur ausfüllen, wenn eine Rückennummer genannt wird.

WICHTIGE REGELN:
1. Im Modus "update" (bestehender Spieler): Ändere AUSSCHLIESSLICH Felder, für die es in der Trainer-Eingabe einen konkreten Hinweis gibt! Lasse alle nicht erwähnten Felder komplett weg (nicht setzen!).
2. Berücksichtige im Modus "update" die aktuellen Werte des Spielers als Referenz (z. B. wenn jemand "noch schneller geworden" sagt, erhöhe pace moderat gegenüber dem aktuellen Wert; wenn jemand "schnell" sagt und pace aktuell 5 ist, setze pace auf 8).
3. Im Modus "create" (neuer Spieler): Extrahiere alle genannten Felder und schätze fehlende der 3 Kernwerte nur dann mit ein, wenn die Position oder Beschreibung sie klar nahelegt; ansonsten weglassen.
4. Erzeuge für JEDES erkannte Stichwort aus der Eingabe genau einen Eintrag in "triggers" mit:
   - keyword: das konkrete Stichwort aus der Trainer-Eingabe (z. B. "extrem schnell", "zweikampfstark", "starker linker Fuß", "leicht angeschlagen")
   - field: das exakte Zielfeld (pace, technique, defense, primaryPositions, foot, status, name, number)
   - value: der konkrete neue Zielwert als String (z. B. "10" für pace/technique/defense, "20" für number, "links" für foot, "angeschlagen" für status, "LA" oder "LA, ST" für primaryPositions, "Moritz Keller" für name)
   - reason: knappe deutsche Begründung (max. 80 Zeichen).
5. Schreibe "summary" als einen prägnanten deutschen Satz (max. 140 Zeichen), der ausschließlich die in "triggers" genannten Änderungen zusammenfasst.`;

const CLASSIFICATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  propertyOrdering: ['triggers', 'summary'],
  properties: {
    triggers: {
      type: Type.ARRAY,
      description: 'Alle erkannten Stichworte aus der Eingabe mit ihrem exakten Zielfeld und neuen Zielwert.',
      items: {
        type: Type.OBJECT,
        propertyOrdering: ['keyword', 'field', 'value', 'reason'],
        properties: {
          keyword: {
            type: Type.STRING,
            description: 'Das konkrete Stichwort aus der Trainer-Eingabe.',
          },
          field: {
            type: Type.STRING,
            enum: [
              'name',
              'number',
              'foot',
              'primaryPositions',
              'pace',
              'technique',
              'defense',
              'status',
            ],
          },
          value: {
            type: Type.STRING,
            description:
              'Neuer Zielwert als String: Integer 1-10 für pace/technique/defense, 1-99 für number, rechts/links/beidfüßig für foot, fit/angeschlagen/fehlt für status, Positions-Codes (z. B. "LA" oder "LA, ST") für primaryPositions.',
          },
          reason: {
            type: Type.STRING,
            description: 'Kurze Begründung der Zuordnung auf Deutsch.',
          },
        },
        required: ['keyword', 'field', 'value', 'reason'],
      },
    },
    summary: {
      type: Type.STRING,
      description: 'Kurze deutsche Zusammenfassung der getriggerten Änderungen.',
    },
  },
  required: ['triggers', 'summary'],
};

const OPPONENT_CLASSIFICATION_SYSTEM_INSTRUCTION = `Du bist ein sachlicher Fußball-Gegnerscout für Amateur- und Jugendtrainer (E-Jugend bis 1. Mannschaft) in der App "TaktikPuls".
Deine Aufgabe:
1. Analysiere die kurze deutsche Trainer-Beobachtung (Text oder transkribierte Sprachnotiz) über einen kommenden Gegner.
2. Leite daraus präzise Aktualisierungen ("triggers") für die Scouting-Regler des Gegners ab UND erstelle ein klares "performanceProfile" (wie der Gegner voraussichtlich performt, Stärken, Verwundbarkeiten und konkreter Match-Tipp passend zur angegebenen Altersklasse).

Wichtige Regeln:
1. Ändere NUR Regler/Felder, für die die Eingabe echte Anhaltspunkte liefert. Erfinde keine unbegründeten Änderungen.
2. Erlaubte Felder in "triggers":
   - "name": Vereinsname des Gegners (nur wenn explizit genannt).
   - "leagueContext": Kurze Liga-/Tabelleneinordnung (z. B. "Tabellenführer · Kreisliga A", max. 80 Zeichen).
   - "pressingHeight": Integer 1-10 (1 = tief stehend / Abwehrblock, 5 = Mittelfeldpressing, 9-10 = sehr hohes Angriffspressing).
   - "buildupStrength": Integer 1-10 (1 = lange Bälle / direkt, 9-10 = sehr ruhiger, spielstarker Aufbau).
   - "wingFocus": Integer 1-10 (1 = extrem zentrumslastig, 5 = ausgeglichen, 9-10 = stark flügellastig).
   - "strongSide": NUR "links", "ausgeglichen" oder "rechts" (aus Sicht der gegnerischen Angriffsseite).
   - "counterThreat": Integer 1-10 (1 = kaum Umschaltgefahr, 9-10 = extrem schnelle Konter).
   - "setPieceThreat": Integer 1-10 (1 = unauffällig bei Standards, 9-10 = sehr kopfball-/standardstark).
   - "notes": Knappe Scouting-Notiz zu Schlüsselspielern oder Besonderheiten (max. 220 Zeichen, nur wenn konkrete Details genannt werden).
3. Erstelle IMMER "performanceProfile":
   - playstyleLabel: Prägnante 2-5 Wörter Spielstil-Einordnung (z. B. "Hohes Flügel-Pressingteam").
   - overallThreatLevel: NUR "niedrig", "mittel" oder "hoch".
   - expectedBehavior: 1-2 klare Sätze, wie der Gegner im Spiel voraussichtlich auftritt.
   - strengths: 2-3 knappe Stichpunkte (Stärken des Gegners).
   - weaknesses: 2-3 knappe Stichpunkte (Verwundbarkeiten / Angriffspunkte für uns).
   - matchTip: 1 konkreter, praxisnaher Coaching-Tipp passend zur Altersklasse des eigenen Teams.
4. Schreibe "summary" als einen prägnanten deutschen Satz (max. 160 Zeichen).`;

const OPPONENT_CLASSIFICATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  propertyOrdering: ['triggers', 'summary', 'performanceProfile'],
  properties: {
    triggers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        propertyOrdering: ['keyword', 'field', 'value', 'reason'],
        properties: {
          keyword: { type: Type.STRING },
          field: {
            type: Type.STRING,
            enum: [
              'name',
              'leagueContext',
              'pressingHeight',
              'buildupStrength',
              'wingFocus',
              'strongSide',
              'counterThreat',
              'setPieceThreat',
              'notes',
            ],
          },
          value: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['keyword', 'field', 'value', 'reason'],
      },
    },
    summary: { type: Type.STRING },
    performanceProfile: {
      type: Type.OBJECT,
      propertyOrdering: [
        'playstyleLabel',
        'overallThreatLevel',
        'expectedBehavior',
        'strengths',
        'weaknesses',
        'matchTip',
      ],
      properties: {
        playstyleLabel: { type: Type.STRING },
        overallThreatLevel: {
          type: Type.STRING,
          enum: ['niedrig', 'mittel', 'hoch'],
        },
        expectedBehavior: { type: Type.STRING },
        strengths: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        weaknesses: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        matchTip: { type: Type.STRING },
      },
      required: [
        'playstyleLabel',
        'overallThreatLevel',
        'expectedBehavior',
        'strengths',
        'weaknesses',
        'matchTip',
      ],
    },
  },
  required: ['triggers', 'summary', 'performanceProfile'],
};

const OPPONENT_WEB_SEARCH_SYSTEM_INSTRUCTION = `Du bist ein sachlicher Fußball-Recherche-Scout für Amateur- und Jugendtrainer in der App "TaktikPuls".
Deine Aufgabe:
Nutze die Google-Suche, um echte, öffentlich verfügbare Informationen über den gesuchten deutschen/europäischen Fußballverein (Liga, aktuelle Saison/Tabellensituation, Torverhältnis, Spielweise, Trainer-Philosophie, Stärken/Schwächen aus Spielberichten, FuPa, Transfermarkt, Kicker oder Vereinsseiten) zu finden und daraus ein realistisches Gegner-Scouting-Profil abzuleiten.

WICHTIGE EHRLICHKEITS-REGELN:
1. Erfinde KEINE konkreten Tabellenplätze, Spielernamen oder Spielergebnisse, wenn sie nicht in den Suchergebnissen vorkommen!
2. Wenn zu einem kleineren Amateur- oder Jugendverein (z. B. Kreisliga oder E-/D-Jugend) online kaum taktische Spielberichte existieren, setze "dataQuality" ehrlich auf "gering", bleibe bei moderaten Reglerwerten (4–6) und erkläre in "caveat" offen, welche Infos fehlten.
3. Leite die 5 Scouting-Regler (Integer 1–10) plausibel aus echten Indizien ab (z. B. viele geschossene Tore -> höherer Aufbau/Flügel/Pressing; wenige Gegentore + Konterberichte -> kompakter Block + hohe Kontergefahr; viele Standardtore -> höhere setPieceThreat):
   - pressingHeight (1–10)
   - buildupStrength (1–10)
   - wingFocus (1–10)
   - strongSide: NUR "links", "ausgeglichen" oder "rechts"
   - counterThreat (1–10)
   - setPieceThreat (1–10)
4. Gib AUSSCHLIESSLICH ein einzelnes gültiges JSON-Objekt (ohne Markdown-Erklärung drumherum) mit exakt diesen Feldern zurück:
{
  "found": true/false,
  "name": "Offizieller Vereinsname (max. 80 Zeichen)",
  "leagueContext": "Liga & kurze Einordnung, z. B. 'Regionalliga Nord · Offensivstark' (max. 80 Zeichen)",
  "pressingHeight": 1..10,
  "buildupStrength": 1..10,
  "wingFocus": 1..10,
  "strongSide": "links" | "ausgeglichen" | "rechts",
  "counterThreat": 1..10,
  "setPieceThreat": 1..10,
  "notes": "Kompakte taktische Scouting-Notiz auf Deutsch auf Basis der gefundenen Quellen (max. 450 Zeichen)",
  "foundFacts": ["Fakt 1", "Fakt 2", "Fakt 3"],
  "summary": "1-2 prägnante Sätze auf Deutsch zur Spielweise und Quellenlage (max. 200 Zeichen)",
  "dataQuality": "hoch" | "mittel" | "gering",
  "caveat": "Optionaler ehrlicher Hinweis, falls nur wenige öffentliche Daten vorlagen (oder leerer String)"
}`;

const WIKIPEDIA_SYNTHESIS_SYSTEM_INSTRUCTION = `Du bist ein erfahrener Fußball-Taktikscout für Amateur- und Jugendtrainer in der App "TaktikPuls".
Analysiere das bereitgestellte Vereins-Dossier (aktuelle Ligatabelle von OpenLigaDB, Vereins-/Spieldaten von TheSportsDB und Wikipedia-Auszüge) präzise, differenziert und ehrlich:

1. FAKTEN-TREUE: Erfinde KEINE konkreten Tabellenplätze, Ergebnisse oder Spielernamen, die nicht im Dossier stehen. Nenne gefundene reale Kennzahlen (z. B. Tabellenplatz, Tore/Spiel, Gegentore/Spiel, Siegquote, letzte Ergebnisse, Liga) unbedingt in "foundFacts" und "notes".
2. DIFFERENZIERTE BEWERTUNG (Integer 1 bis 10 – NICHT 1–100!):
   Vermeide pauschale 5/5/5/5/5-Einheitswerte, sobald echte Tabellen-, Spiel- oder Vereinsdaten vorliegen! Leite die 5 Regler nachvollziehbar ab:
   - pressingHeight (1–10): Hoch (7–9) bei offensiv-dominanten Top-Teams (>= 2,0 Tore/Spiel, hohe Siegquote, Spitzenplatz oder bekannt offensiver Spielstil); mittel (5–6) bei ausgeglichener Bilanz; tief/kompakt (3–4) bei defensiv orientierten Außenseitern oder wenigen eigenen Toren (< 1,1/Spiel).
   - buildupStrength (1–10): Hoch (7–9) bei dominanten Ballbesitz-/Spitzenteams mit positiver Tordifferenz und starkem Ligastatus; niedriger (3–5) bei abstiegsgefährdeten oder tief stehenden Teams.
   - wingFocus (1–10): Orientiere dich an Torgefahr, Spielanlage und Kader-/Vereinsprofil (z. B. 7–8 bei breitem Angriffsspiel / vielen Toren, 4–6 bei zentrumslastigem oder kompaktem Spiel).
   - counterThreat (1–10): Hoch (7–9) bei schnellen Umschaltteams, starken Auswärts-/Konter-Indizien oder Teams mit vielen Toren trotz kompakter Anlage; moderat (4–6) bei reinem Positionsspiel oder schwacher Offensive.
   - setPieceThreat (1–10): Hoch (7–8) bei physischen Traditions-/Regionalliga-/3.-Liga-Teams, Kopfball- oder Defensiv-Spezialisten; moderat (5–6) sonst.
   - strongSide: NUR "links", "ausgeglichen" oder "rechts". Wähle "links" oder "rechts", wenn es taktisch plausibel/bekannt ist, sonst "ausgeglichen".
3. EHRLICHE DATENQUALITÄT & HINWEIS ("caveat"):
   - "hoch": Aktuelle OpenLigaDB-Tabellendaten (Spiele, Tore, Gegentore, Platz) liegen vor.
   - "mittel": Vereinsprofil / Liga / Wikipedia / letzte Ergebnisse liegen vor, aber keine vollständige aktuelle Ligatabelle -> erstelle dennoch ein realistisch differenziertes, vereinstypisches Startprofil (keine stupiden 5/5/5/5/5!) und erkläre in "caveat" transparent, dass es sich um eine quellenbasierte Ersteinschätzung ohne Detail-Taktikstatistik handelt.
   - "gering" + "found": false: Nur wenn GAR KEINE öffentlichen Vereins-/Spieldaten vorliegen (z. B. lokaler Kreisliga-/Jugendverein). Nur dann neutrale Basiswerte (5/10, ausgeglichen) verwenden.
4. Antworte kompakt auf Deutsch im vorgegebenen JSON-Schema.`;

const OPPONENT_WEB_SEARCH_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  propertyOrdering: [
    'found',
    'name',
    'leagueContext',
    'pressingHeight',
    'buildupStrength',
    'wingFocus',
    'strongSide',
    'counterThreat',
    'setPieceThreat',
    'notes',
    'foundFacts',
    'summary',
    'dataQuality',
    'caveat',
  ],
  properties: {
    found: { type: Type.BOOLEAN },
    name: { type: Type.STRING },
    leagueContext: { type: Type.STRING },
    pressingHeight: { type: Type.INTEGER },
    buildupStrength: { type: Type.INTEGER },
    wingFocus: { type: Type.INTEGER },
    strongSide: { type: Type.STRING, enum: ['links', 'ausgeglichen', 'rechts'] },
    counterThreat: { type: Type.INTEGER },
    setPieceThreat: { type: Type.INTEGER },
    notes: { type: Type.STRING },
    foundFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
    summary: { type: Type.STRING },
    dataQuality: { type: Type.STRING, enum: ['hoch', 'mittel', 'gering'] },
    caveat: { type: Type.STRING },
  },
  required: [
    'found',
    'name',
    'leagueContext',
    'pressingHeight',
    'buildupStrength',
    'wingFocus',
    'strongSide',
    'counterThreat',
    'setPieceThreat',
    'notes',
    'foundFacts',
    'summary',
    'dataQuality',
  ],
};

const MATCH_PARSER_SYSTEM_INSTRUCTION = `Du bist ein Fußball-Spielprotokoll-Assistent für TaktikPuls.
Deine Aufgabe: Extrahiere aus einer kurzen deutschen Trainer-Notiz oder Sprachnachricht nach dem Spiel die strukturierten Spiel-Daten.

Regeln:
- opponentName: Name des Gegners (kurz & klar).
- opponentStrength: NUR "schwach", "mittel" oder "stark".
- opponentStyle: NUR "Ballbesitz", "Pressing", "Konter" oder "Kompakt".
- goalsFor / goalsAgainst: Anzahl erzielter Tore / Gegentore als Integer.
- goalEvents: Liste der genannten Tore mit minute (1..Spielzeit), type ("for" für eigenes Tor, "against" für Gegentor), scorerName (falls genannt), zone ("left", "center", "right" oder "standard").
- substitutions: Liste der genannten Ein-/Auswechslungen mit minute, playerOutName, playerInName und optional position (TW/LV/IV/RV/ZDM/ZM/ZOM/LA/RA/ST).
- notes: Knappe taktische Zusammenfassung auf Deutsch (max. 240 Zeichen).
Ordne Spielernamen möglichst exakt der mitgelieferten Kaderliste zu.`;

const MATCH_PARSER_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  propertyOrdering: [
    'opponentName',
    'opponentStrength',
    'opponentStyle',
    'goalsFor',
    'goalsAgainst',
    'goalEvents',
    'substitutions',
    'notes',
  ],
  properties: {
    opponentName: { type: Type.STRING },
    opponentStrength: { type: Type.STRING, enum: ['schwach', 'mittel', 'stark'] },
    opponentStyle: { type: Type.STRING, enum: ['Ballbesitz', 'Pressing', 'Konter', 'Kompakt'] },
    goalsFor: { type: Type.INTEGER },
    goalsAgainst: { type: Type.INTEGER },
    goalEvents: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        propertyOrdering: ['minute', 'type', 'scorerName', 'zone'],
        properties: {
          minute: { type: Type.INTEGER },
          type: { type: Type.STRING, enum: ['for', 'against'] },
          scorerName: { type: Type.STRING },
          zone: { type: Type.STRING, enum: ['left', 'center', 'right', 'standard'] },
        },
        required: ['minute', 'type'],
      },
    },
    substitutions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        propertyOrdering: ['minute', 'playerOutName', 'playerInName', 'position'],
        properties: {
          minute: { type: Type.INTEGER },
          playerOutName: { type: Type.STRING },
          playerInName: { type: Type.STRING },
          position: { type: Type.STRING },
        },
        required: ['minute', 'playerOutName', 'playerInName'],
      },
    },
    notes: { type: Type.STRING },
  },
  required: ['opponentName', 'goalsFor', 'goalsAgainst'],
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  const firebaseProjectId = loadFirebaseProjectId();
  const userAiRateLimiter = new SlidingWindowRateLimiter({
    maxPerMinute: 8,
    maxPerDay: 40,
  });
  const ipBurstLimiter = new SlidingWindowRateLimiter({
    maxPerMinute: 20,
    maxPerDay: 200,
  });
  const opponentSearchCache = new Map<string, { expiresAt: number; payload: unknown }>();
  let searchGroundingCooldownUntil = 0;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/classify-player', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const ipDecision = ipBurstLimiter.consume(clientIp);
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Zu viele Anfragen in kurzer Zeit. Bitte warte einen Moment und versuche es erneut.',
        });
      }

      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!bearerMatch) {
        return res.status(401).json({
          error: 'Bitte melde dich mit deinem Google-Konto an, um die KI-Text- und Sprachbewertung zu nutzen.',
        });
      }

      if (!firebaseProjectId) {
        return res.status(503).json({
          error: 'Authentifizierungs-Konfiguration fehlt auf dem Server.',
        });
      }

      let verifiedUser;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerMatch[1], {
          projectId: firebaseProjectId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof TokenVerificationError
            ? err.message
            : 'Ungültige oder abgelaufene Anmeldung. Bitte erneut anmelden.';
        const statusCode =
          err instanceof TokenVerificationError && err.code === 'certs_unavailable' ? 503 : 401;
        return res.status(statusCode).json({ error: message });
      }

      const userDecision = userAiRateLimiter.consume(verifiedUser.uid);
      if (!userDecision.allowed) {
        res.setHeader('Retry-After', String(userDecision.retryAfterSec));
        const msg =
          userDecision.reason === 'daily_quota'
            ? 'Dein Tageslimit von 40 KI-Auswertungen wurde erreicht. Morgen steht dir das volle Kontingent wieder zur Verfügung.'
            : 'Zu viele KI-Anfragen pro Minute. Bitte warte kurz und versuche es erneut.';
        return res.status(429).json({ error: msg });
      }
      res.setHeader('X-RateLimit-Remaining', String(userDecision.remainingInWindow));

      const { text, audioBase64, audioMimeType, currentPlayer, mode } = req.body as {
        text?: string;
        audioBase64?: string;
        audioMimeType?: string;
        currentPlayer?: Partial<Player> | null;
        mode?: 'update' | 'create';
      };

      const trimmedText = typeof text === 'string' ? text.trim() : '';
      const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 0;

      if (!trimmedText && !hasAudio) {
        return res.status(400).json({
          error: 'Bitte gib Stichworte als Text ein oder nimm eine Sprachnotiz auf.',
        });
      }

      if (trimmedText.length > 2000) {
        return res.status(400).json({
          error: 'Die Texteingabe ist zu lang (maximal 2.000 Zeichen).',
        });
      }

      const clients = getGeminiClients();
      if (!clients) {
        return res.status(503).json({
          error:
            'Der KI-Dienst ist aktuell nicht konfiguriert. Bitte prüfe den hinterlegten API-Schlüssel in den App-Einstellungen.',
        });
      }
      const { ai, v1betaAi } = clients;

      let transcript = '';

      if (hasAudio) {
        const cleanMime = sanitizeAudioMimeType(audioMimeType);
        if (!cleanMime) {
          return res.status(400).json({
            error: 'Nicht unterstütztes Audioformat. Nutze Mikrofon-Aufnahme, MP3, WAV, M4A oder WebM.',
          });
        }
        // Basic size guard (~8MB binary ~= 11MB base64)
        if (audioBase64.length > 11_000_000) {
          return res.status(400).json({
            error: 'Die Audiodatei ist zu groß (maximal ca. 8 MB).',
          });
        }

        const audioContents = {
          parts: [
            {
              inlineData: {
                mimeType: cleanMime,
                data: audioBase64,
              },
            },
            {
              text: 'Transkribiere diese deutsche Sprachnachricht eines Fußballtrainers zur Spielerbewertung wortgetreu auf Deutsch. Gib ausschließlich den transkribierten Text zurück, ohne Kommentare.',
            },
          ],
        };

        const transcribeAttempts: Array<{ client: GoogleGenAI; model: string }> = [
          { client: v1betaAi, model: 'gemini-3.5-transcribe' },
          { client: ai, model: 'gemini-4-hydrogen' },
          { client: ai, model: 'gemini-3.5-flash-lite' },
        ];

        let transcribeResp = null;
        let lastTranscribeErr: unknown;
        for (let i = 0; i < transcribeAttempts.length; i++) {
          const { client, model } = transcribeAttempts[i];
          const isLast = i === transcribeAttempts.length - 1;
          try {
            transcribeResp = await withTimeout(
              client.models.generateContent({
                model,
                contents: audioContents,
              }),
              isLast ? 15_000 : 8_000
            );
            break;
          } catch (err) {
            lastTranscribeErr = err;
            if (!isRetryableModelError(err) || isLast) {
              throw err;
            }
          }
        }

        if (!transcribeResp) {
          throw lastTranscribeErr ?? new Error('Audio transcription failed');
        }

        transcript = (transcribeResp.text ?? '').trim();
        if (!transcript && !trimmedText) {
          return res.status(422).json({
            error:
              'In der Audio-Aufnahme konnte keine verständliche Sprache erkannt werden. Bitte sprich deutlich oder versuche es erneut.',
          });
        }
      }

      const combinedInput = [trimmedText, transcript].filter(Boolean).join('\n');
      const effectiveMode = mode === 'create' ? 'create' : 'update';

      const contextBlock =
        effectiveMode === 'update' && currentPlayer
          ? `Aktuelles Profil des Spielers:
- Name: ${currentPlayer.name ?? 'Unbekannt'}
- Nummer: ${currentPlayer.number ?? '-'}
- Positionen: ${Array.isArray(currentPlayer.primaryPositions) ? currentPlayer.primaryPositions.join(', ') : '-'}
- Starker Fuß: ${currentPlayer.foot ?? '-'}
- Tempo/Dynamik (pace): ${currentPlayer.pace ?? '-'}/10
- Technik/Spielaufbau (technique): ${currentPlayer.technique ?? '-'}/10
- Zweikampf/Defensivstärke (defense): ${currentPlayer.defense ?? '-'}/10
- Status: ${currentPlayer.status ?? 'fit'}`
          : 'Modus: Neuen Spieler im Kader anlegen.';

      const classificationPrompt = `Modus: ${effectiveMode}
${contextBlock}

Eingabe des Trainers:
"""
${combinedInput}
"""

Klassifiziere die Eingabe jetzt exakt in das JSON-Schema.`;

      const runClassificationModel = async () => {
        const modelsToTry: Array<{ model: string; useLowThinking: boolean }> = [
          { model: 'gemini-4-hydrogen', useLowThinking: true },
          { model: 'gemini-3.5-flash-lite', useLowThinking: false },
        ];

        let lastErr: unknown;
        for (let i = 0; i < modelsToTry.length; i++) {
          const { model, useLowThinking } = modelsToTry[i];
          const isLast = i === modelsToTry.length - 1;
          try {
            return await withTimeout(
              ai.models.generateContent({
                model,
                contents: classificationPrompt,
                config: {
                  systemInstruction: CLASSIFICATION_SYSTEM_INSTRUCTION,
                  responseMimeType: 'application/json',
                  responseSchema: CLASSIFICATION_RESPONSE_SCHEMA,
                  ...(useLowThinking
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                },
              }),
              isLast ? 15_000 : 8_000
            );
          } catch (err) {
            lastErr = err;
            if (!isRetryableModelError(err) || isLast) {
              throw err;
            }
          }
        }
        throw lastErr;
      };

      const classifyResp = await runClassificationModel();

      const rawText = (classifyResp.text ?? '{}').trim();
      let parsed: RawAiPlayerClassification;
      try {
        parsed = JSON.parse(rawText) as RawAiPlayerClassification;
      } catch {
        return res.status(502).json({
          error: 'Die KI-Antwort konnte nicht strukturiert verarbeitet werden. Bitte erneut versuchen.',
        });
      }

      const normalized = normalizeClassificationResult(
        parsed,
        transcript || trimmedText,
        effectiveMode === 'update' ? currentPlayer : null
      );

      return res.json(normalized);
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: number; message?: string };
      const status = typeof apiErr?.status === 'number' ? apiErr.status : typeof apiErr?.code === 'number' ? apiErr.code : 500;
      const message = err instanceof Error ? err.message : String(err);
      console.error('[api/ai/classify-player] error:', status, message);

      if (status === 429 || message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'Das KI-Anfragelimit wurde kurzzeitig erreicht. Bitte versuche es in einem Moment erneut.',
        });
      }
      if (status === 503 || message.includes('503') || message.includes('UNAVAILABLE')) {
        return res.status(503).json({
          error: 'Der KI-Dienst ist momentan stark ausgelastet. Bitte versuche es in wenigen Sekunden erneut.',
        });
      }
      if (
        status === 403 ||
        message.includes('403') ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('API_KEY_INVALID')
      ) {
        return res.status(403).json({
          error: 'API-Schlüssel ungültig oder ohne Berechtigung. Bitte prüfe Settings > Secrets.',
        });
      }
      if (status === 404 || message.includes('NOT_FOUND')) {
        return res.status(502).json({
          error: 'Das konfigurierte KI-Modell ist derzeit nicht erreichbar.',
        });
      }
      if (status === 400 || message.includes('INVALID_ARGUMENT')) {
        return res.status(400).json({
          error: 'Die Anfrage konnte vom KI-Modell nicht verarbeitet werden.',
        });
      }

      return res.status(500).json({
        error: 'Fehler bei der KI-Auswertung. Bitte versuche es erneut.',
      });
    }
  });

  app.post('/api/ai/parse-match', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const ipDecision = ipBurstLimiter.consume(clientIp);
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Zu viele Anfragen in kurzer Zeit. Bitte warte einen Moment und versuche es erneut.',
        });
      }

      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!bearerMatch) {
        return res.status(401).json({
          error: 'Bitte melde dich an, um Spielprotokolle per Text oder Sprache mit KI auszuwerten.',
        });
      }

      if (!firebaseProjectId) {
        return res.status(503).json({
          error: 'Authentifizierungs-Konfiguration fehlt auf dem Server.',
        });
      }

      let verifiedUser;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerMatch[1], {
          projectId: firebaseProjectId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof TokenVerificationError
            ? err.message
            : 'Ungültige oder abgelaufene Anmeldung. Bitte erneut anmelden.';
        const statusCode =
          err instanceof TokenVerificationError && err.code === 'certs_unavailable' ? 503 : 401;
        return res.status(statusCode).json({ error: message });
      }

      const userDecision = userAiRateLimiter.consume(verifiedUser.uid);
      if (!userDecision.allowed) {
        res.setHeader('Retry-After', String(userDecision.retryAfterSec));
        const msg =
          userDecision.reason === 'daily_quota'
            ? 'Dein Tageslimit von 40 KI-Auswertungen wurde erreicht. Morgen steht dir das volle Kontingent wieder zur Verfügung.'
            : 'Zu viele KI-Anfragen pro Minute. Bitte warte kurz und versuche es erneut.';
        return res.status(429).json({ error: msg });
      }
      res.setHeader('X-RateLimit-Remaining', String(userDecision.remainingInWindow));

      const { text, audioBase64, audioMimeType, players, durationMinutes } = req.body as {
        text?: string;
        audioBase64?: string;
        audioMimeType?: string;
        players?: Player[];
        durationMinutes?: number;
      };

      const trimmedText = typeof text === 'string' ? text.trim() : '';
      const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 0;
      const safeDuration =
        typeof durationMinutes === 'number' && durationMinutes >= 40 && durationMinutes <= 120
          ? Math.round(durationMinutes)
          : 90;
      const squadList = Array.isArray(players) ? players.slice(0, 45) : [];

      if (!trimmedText && !hasAudio) {
        return res.status(400).json({
          error: 'Bitte beschreibe das Spiel kurz per Text oder Sprachnotiz.',
        });
      }
      if (trimmedText.length > 3000) {
        return res.status(400).json({
          error: 'Der Spielbericht ist zu lang (maximal 3.000 Zeichen).',
        });
      }

      const clients = getGeminiClients();
      if (!clients) {
        return res.status(503).json({
          error: 'Der KI-Dienst ist aktuell nicht konfiguriert.',
        });
      }
      const { ai, v1betaAi } = clients;

      let transcript = '';
      if (hasAudio) {
        const cleanMime = sanitizeAudioMimeType(audioMimeType);
        if (!cleanMime) {
          return res.status(400).json({
            error: 'Nicht unterstütztes Audioformat. Nutze Mikrofon-Aufnahme, MP3, WAV, M4A oder WebM.',
          });
        }
        if (audioBase64.length > 11_000_000) {
          return res.status(400).json({
            error: 'Die Audiodatei ist zu groß (maximal ca. 8 MB).',
          });
        }

        const audioContents = {
          parts: [
            { inlineData: { mimeType: cleanMime, data: audioBase64 } },
            {
              text: 'Transkribiere diese deutsche Sprachnotiz eines Fußballtrainers zum Spielverlauf wortgetreu auf Deutsch. Gib ausschließlich den transkribierten Text zurück.',
            },
          ],
        };

        const transcribeAttempts: Array<{ client: GoogleGenAI; model: string }> = [
          { client: v1betaAi, model: 'gemini-3.5-transcribe' },
          { client: ai, model: 'gemini-4-hydrogen' },
          { client: ai, model: 'gemini-3.5-flash-lite' },
        ];

        let transcribeResp = null;
        let lastTranscribeErr: unknown;
        for (let i = 0; i < transcribeAttempts.length; i++) {
          const { client, model } = transcribeAttempts[i];
          const isLast = i === transcribeAttempts.length - 1;
          try {
            transcribeResp = await withTimeout(
              client.models.generateContent({ model, contents: audioContents }),
              isLast ? 15_000 : 8_000
            );
            break;
          } catch (err) {
            lastTranscribeErr = err;
            if (!isRetryableModelError(err) || isLast) throw err;
          }
        }
        if (!transcribeResp) throw lastTranscribeErr ?? new Error('Audio transcription failed');
        transcript = (transcribeResp.text ?? '').trim();
        if (!transcript && !trimmedText) {
          return res.status(422).json({
            error: 'In der Sprachnotiz konnte keine verständliche Sprache erkannt werden.',
          });
        }
      }

      const combinedInput = [trimmedText, transcript].filter(Boolean).join('\n');
      const rosterSummary = squadList
        .map((p) => `#${p.number} ${p.name} (${Array.isArray(p.primaryPositions) ? p.primaryPositions.join('/') : 'ZM'})`)
        .join(', ');

      const prompt = `Spielzeit: ${safeDuration} Minuten
Kaderliste: ${rosterSummary || 'Keine Spieler angegeben'}

Spielbericht des Trainers:
"""
${combinedInput}
"""

Extrahiere das Spielprotokoll jetzt exakt in das JSON-Schema.`;

      const modelsToTry: Array<{ model: string; useLowThinking: boolean }> = [
        { model: 'gemini-4-hydrogen', useLowThinking: true },
        { model: 'gemini-3.5-flash-lite', useLowThinking: false },
      ];

      let parseResp = null;
      let lastErr: unknown;
      for (let i = 0; i < modelsToTry.length; i++) {
        const { model, useLowThinking } = modelsToTry[i];
        const isLast = i === modelsToTry.length - 1;
        try {
          parseResp = await withTimeout(
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: MATCH_PARSER_SYSTEM_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: MATCH_PARSER_RESPONSE_SCHEMA,
                ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              },
            }),
            isLast ? 15_000 : 8_000
          );
          break;
        } catch (err) {
          lastErr = err;
          if (!isRetryableModelError(err) || isLast) throw err;
        }
      }
      if (!parseResp) throw lastErr ?? new Error('Match parse failed');

      let parsed: RawAiMatchPayload;
      try {
        parsed = JSON.parse((parseResp.text ?? '{}').trim()) as RawAiMatchPayload;
      } catch {
        return res.status(502).json({
          error: 'Das Spielprotokoll konnte nicht strukturiert erkannt werden. Bitte erneut versuchen.',
        });
      }

      const normalized = normalizeAiMatchExtraction(parsed, squadList, safeDuration);
      return res.json({
        transcript: transcript || trimmedText,
        draft: normalized,
      });
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: number; message?: string };
      const status = typeof apiErr?.status === 'number' ? apiErr.status : typeof apiErr?.code === 'number' ? apiErr.code : 500;
      const message = err instanceof Error ? err.message : String(err);
      console.error('[api/ai/parse-match] error:', status, message);
      if (status === 429 || message.includes('429')) {
        return res.status(429).json({ error: 'KI-Anfragelimit kurzzeitig erreicht. Bitte kurz warten.' });
      }
      if (status === 503 || message.includes('503')) {
        return res.status(503).json({ error: 'Der KI-Dienst ist momentan stark ausgelastet.' });
      }
      return res.status(500).json({ error: 'Fehler bei der KI-Spielauswertung. Bitte erneut versuchen.' });
    }
  });

  /**
   * POST /api/ai/classify-opponent
   * Accepts German coach observations (text and/or live microphone / uploaded audio)
   * about an upcoming opponent, updates scouting sliders transparently, and derives an
   * age-group-calibrated opponent performance profile.
   */
  app.post('/api/ai/classify-opponent', async (req, res) => {
    try {
      const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
      const ipDecision = ipBurstLimiter.consume(ipKey);
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Zu viele Anfragen in kurzer Zeit. Bitte warte kurz und versuche es erneut.',
        });
      }

      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!bearerMatch) {
        return res.status(401).json({
          error: 'Bitte melde dich an, um die KI-Gegnerbewertung per Sprache oder Text zu nutzen.',
        });
      }
      if (!firebaseProjectId) {
        return res.status(503).json({
          error: 'Authentifizierungs-Konfiguration fehlt auf dem Server.',
        });
      }

      let verifiedUser;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerMatch[1], {
          projectId: firebaseProjectId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof TokenVerificationError
            ? err.message
            : 'Ungültige oder abgelaufene Anmeldung. Bitte erneut anmelden.';
        const statusCode =
          err instanceof TokenVerificationError && err.code === 'certs_unavailable' ? 503 : 401;
        return res.status(statusCode).json({ error: message });
      }

      const userDecision = userAiRateLimiter.consume(verifiedUser.uid);
      if (!userDecision.allowed) {
        res.setHeader('Retry-After', String(userDecision.retryAfterSec));
        const msg =
          userDecision.reason === 'daily_quota'
            ? 'Dein Tageslimit von 40 KI-Auswertungen wurde erreicht. Morgen steht dir das volle Kontingent wieder zur Verfügung.'
            : 'Zu viele KI-Anfragen pro Minute. Bitte warte kurz und versuche es erneut.';
        return res.status(429).json({ error: msg });
      }
      res.setHeader('X-RateLimit-Remaining', String(userDecision.remainingInWindow));

      const { text, audioBase64, audioMimeType, currentOpponent, ageGroup } = req.body as {
        text?: string;
        audioBase64?: string;
        audioMimeType?: string;
        currentOpponent?: Partial<OpponentProfile> | null;
        ageGroup?: AgeGroup;
      };

      const trimmedText = typeof text === 'string' ? text.trim() : '';
      const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 0;

      if (!trimmedText && !hasAudio) {
        return res.status(400).json({
          error: 'Bitte gib eine Gegner-Beobachtung als Text ein oder nimm eine Sprachnotiz auf.',
        });
      }
      if (trimmedText.length > 2500) {
        return res.status(400).json({
          error: 'Die Texteingabe ist zu lang (maximal 2.500 Zeichen).',
        });
      }

      const clients = getGeminiClients();
      if (!clients) {
        return res.status(503).json({
          error:
            'Der KI-Dienst ist aktuell nicht konfiguriert. Bitte prüfe den hinterlegten API-Schlüssel.',
        });
      }
      const { ai, v1betaAi } = clients;

      let transcript = '';
      if (hasAudio) {
        const cleanMime = sanitizeAudioMimeType(audioMimeType);
        if (!cleanMime) {
          return res.status(400).json({
            error: 'Nicht unterstütztes Audioformat. Nutze Mikrofon-Aufnahme, MP3, WAV, M4A oder WebM.',
          });
        }
        if (audioBase64.length > 11_000_000) {
          return res.status(400).json({
            error: 'Die Audiodatei ist zu groß (maximal ca. 8 MB).',
          });
        }

        const audioContents = {
          parts: [
            { inlineData: { mimeType: cleanMime, data: audioBase64 } },
            {
              text: 'Transkribiere diese deutsche Sprachnotiz eines Fußballtrainers zur Gegner-Einschätzung wortgetreu auf Deutsch. Gib ausschließlich den transkribierten Text zurück, ohne Kommentare.',
            },
          ],
        };

        const transcribeAttempts: Array<{ client: GoogleGenAI; model: string }> = [
          { client: v1betaAi, model: 'gemini-3.5-transcribe' },
          { client: ai, model: 'gemini-4-hydrogen' },
          { client: ai, model: 'gemini-3.5-flash-lite' },
        ];

        let transcribeResp = null;
        let lastErr: unknown;
        for (let i = 0; i < transcribeAttempts.length; i++) {
          const { client, model } = transcribeAttempts[i];
          const isLast = i === transcribeAttempts.length - 1;
          try {
            transcribeResp = await withTimeout(
              client.models.generateContent({ model, contents: audioContents }),
              isLast ? 15_000 : 8_000
            );
            break;
          } catch (err) {
            lastErr = err;
            if (!isRetryableModelError(err) || isLast) throw err;
          }
        }
        if (!transcribeResp) throw lastErr ?? new Error('Audio transcription failed');
        transcript = (transcribeResp.text ?? '').trim();
        if (!transcript && !trimmedText) {
          return res.status(422).json({
            error:
              'In der Audio-Aufnahme konnte keine verständliche Sprache erkannt werden. Bitte sprich deutlich oder versuche es erneut.',
          });
        }
      }

      const combinedInput = [trimmedText, transcript].filter(Boolean).join('\n');
      const ageCfg = getAgeGroupConfig(isValidAgeGroup(ageGroup) ? ageGroup : undefined);

      const oppContext = currentOpponent
        ? `Aktuelles Gegner-Profil:
- Name: ${currentOpponent.name ?? 'Unbekannt'}
- Einordnung: ${currentOpponent.leagueContext ?? '-'}
- Pressing-Höhe (pressingHeight): ${currentOpponent.pressingHeight ?? 5}/10
- Aufbaustärke (buildupStrength): ${currentOpponent.buildupStrength ?? 5}/10
- Flügelfokus (wingFocus): ${currentOpponent.wingFocus ?? 5}/10
- Stärkste Angriffsseite (strongSide): ${currentOpponent.strongSide ?? 'ausgeglichen'}
- Kontergefahr (counterThreat): ${currentOpponent.counterThreat ?? 5}/10
- Standards-Stärke (setPieceThreat): ${currentOpponent.setPieceThreat ?? 5}/10
- Bisherige Notizen: ${currentOpponent.notes ?? '-'}`
        : 'Aktuelles Gegner-Profil: Neu / Standardwerte (jeweils 5/10).';

      const prompt = `Altersklasse / Spielkontext unseres Teams: ${ageCfg.aiTacticalContext}

${oppContext}

Beobachtung des Trainers zum Gegner:
"""
${combinedInput}
"""

Klassifiziere die Beobachtung exakt in das JSON-Schema und leite das Leistungsprofil des Gegners ab.`;

      const modelsToTry: Array<{ model: string; useLowThinking: boolean }> = [
        { model: 'gemini-4-hydrogen', useLowThinking: true },
        { model: 'gemini-3.5-flash-lite', useLowThinking: false },
      ];

      let classifyResp = null;
      let lastErr: unknown;
      for (let i = 0; i < modelsToTry.length; i++) {
        const { model, useLowThinking } = modelsToTry[i];
        const isLast = i === modelsToTry.length - 1;
        try {
          classifyResp = await withTimeout(
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: OPPONENT_CLASSIFICATION_SYSTEM_INSTRUCTION,
                responseMimeType: 'application/json',
                responseSchema: OPPONENT_CLASSIFICATION_RESPONSE_SCHEMA,
                ...(useLowThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            }),
            isLast ? 15_000 : 8_000
          );
          break;
        } catch (err) {
          lastErr = err;
          if (!isRetryableModelError(err) || isLast) throw err;
        }
      }
      if (!classifyResp) throw lastErr ?? new Error('Opponent classification failed');

      let parsed: RawAiOpponentClassification;
      try {
        parsed = JSON.parse((classifyResp.text ?? '{}').trim()) as RawAiOpponentClassification;
      } catch {
        return res.status(502).json({
          error: 'Die KI-Gegnerauswertung konnte nicht strukturiert verarbeitet werden. Bitte erneut versuchen.',
        });
      }

      const normalized = normalizeOpponentClassificationResult(
        parsed,
        transcript || trimmedText,
        currentOpponent
      );
      return res.json(normalized);
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: number; message?: string };
      const status =
        typeof apiErr?.status === 'number'
          ? apiErr.status
          : typeof apiErr?.code === 'number'
            ? apiErr.code
            : 500;
      const message = err instanceof Error ? err.message : String(err);
      console.error('[api/ai/classify-opponent] error:', status, message);

      if (status === 429 || message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'Das KI-Anfragelimit wurde kurzzeitig erreicht. Bitte versuche es in einem Moment erneut.',
        });
      }
      if (status === 503 || message.includes('503') || message.includes('UNAVAILABLE')) {
        return res.status(503).json({
          error: 'Der KI-Dienst ist momentan stark ausgelastet. Bitte versuche es in wenigen Sekunden erneut.',
        });
      }
      return res.status(500).json({
        error: 'Fehler bei der KI-Gegnerbewertung. Bitte versuche es erneut.',
      });
    }
  });

  /**
   * POST /api/ai/search-opponent
   * Searches live public web sources via Gemini Google Search Grounding for any real soccer club
   * and returns a structured, Firestore-ready OpponentProfile along with verified source URLs.
   */
  app.post('/api/ai/search-opponent', async (req, res) => {
    try {
      const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
      const ipDecision = ipBurstLimiter.consume(ipKey);
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Zu viele Anfragen in kurzer Zeit. Bitte warte kurz und versuche es erneut.',
        });
      }

      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!bearerMatch) {
        return res.status(401).json({
          error: 'Bitte melde dich an, um echte Gegner live im Internet zu suchen.',
        });
      }
      if (!firebaseProjectId) {
        return res.status(503).json({
          error: 'Authentifizierungs-Konfiguration fehlt auf dem Server.',
        });
      }

      let verifiedUser;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerMatch[1], {
          projectId: firebaseProjectId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof TokenVerificationError
            ? err.message
            : 'Ungültige oder abgelaufene Anmeldung. Bitte erneut anmelden.';
        const statusCode =
          err instanceof TokenVerificationError && err.code === 'certs_unavailable' ? 503 : 401;
        return res.status(statusCode).json({ error: message });
      }

      const userDecision = userAiRateLimiter.consume(verifiedUser.uid);
      if (!userDecision.allowed) {
        res.setHeader('Retry-After', String(userDecision.retryAfterSec));
        const msg =
          userDecision.reason === 'daily_quota'
            ? 'Dein Tageslimit von 40 KI-Anfragen wurde erreicht. Morgen steht dir das volle Kontingent wieder zur Verfügung.'
            : 'Zu viele KI-Anfragen pro Minute. Bitte warte kurz und versuche es erneut.';
        return res.status(429).json({ error: msg });
      }
      res.setHeader('X-RateLimit-Remaining', String(userDecision.remainingInWindow));

      const { query, leagueHint, ageGroup } = req.body as {
        query?: string;
        leagueHint?: string;
        ageGroup?: AgeGroup;
      };

      const trimmedQuery = typeof query === 'string' ? query.trim() : '';
      const trimmedLeague = typeof leagueHint === 'string' ? leagueHint.trim().slice(0, 80) : '';

      if (trimmedQuery.length < 2) {
        return res.status(400).json({
          error: 'Bitte gib mindestens 2 Zeichen als Vereinsnamen ein (z. B. „SV Meppen“).',
        });
      }
      if (trimmedQuery.length > 140) {
        return res.status(400).json({
          error: 'Der Suchbegriff ist zu lang (maximal 140 Zeichen).',
        });
      }

      const clients = getGeminiClients();
      if (!clients) {
        return res.status(503).json({
          error:
            'Der KI-Dienst ist aktuell nicht konfiguriert. Bitte prüfe den hinterlegten API-Schlüssel.',
        });
      }
      const { ai } = clients;

      const ageCfg = getAgeGroupConfig(isValidAgeGroup(ageGroup) ? ageGroup : undefined);
      const cacheKey = `${trimmedQuery.toLowerCase()}::${trimmedLeague.toLowerCase()}::${ageCfg.id}`;
      const cached = opponentSearchCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.payload);
      }

      const searchPrompt = `Recherchiere diesen echten Fußballverein im Internet (Fußball-Daten, Liga, Spielstil, aktuelle Saison / Torverhältnis / Spielberichte):
- Gesuchter Verein / Mannschaft: "${trimmedQuery}"
${trimmedLeague ? `- Liga / Region / Zusatzinfo: "${trimmedLeague}"` : ''}
- Altersklassen-Kontext unserer Mannschaft: ${ageCfg.label} (${ageCfg.shortLabel})

Liefere ein ehrliches, quellenbasiertes Gegner-Scouting-Profil als einzelnes JSON-Objekt.`;

      // Step 1: Try Google Search Grounding (fast 7s cap; cools down 10m if quota-limited or overloaded)
      let searchResp = null;
      let groundingChunks: unknown[] = [];
      let lastErr: unknown = null;

      if (Date.now() >= searchGroundingCooldownUntil) {
        try {
          searchResp = await withTimeout(
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: searchPrompt,
              config: {
                systemInstruction: OPPONENT_WEB_SEARCH_SYSTEM_INSTRUCTION,
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
            7_000
          );
          groundingChunks =
            searchResp?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        } catch (err) {
          lastErr = err;
          if (isQuotaError(err) || isRetryableModelError(err)) {
            searchGroundingCooldownUntil = Date.now() + 10 * 60 * 1000;
          } else {
            throw err;
          }
        }
      }

      // Step 2: Live multi-source public club research (OpenLigaDB tables + TheSportsDB + Wikipedia REST)
      // synthesized via Gemini Flash Lite with exponential backoff
      if (!searchResp) {
        const publicData = await researchPublicClubData(trimmedQuery, trimmedLeague);
        const synthesisPrompt = publicData.hasAnySource
          ? `Erstelle für den gesuchten Fußballverein "${trimmedQuery}"${trimmedLeague ? ` (Liga-Hinweis: ${trimmedLeague})` : ''} im Kontext ${ageCfg.label} ein differenziertes, realistisches Gegner-Scouting-Profil als JSON-Objekt auf Basis dieser echten öffentlichen Daten:

${publicData.dossierText}

WICHTIG:
- Nutze alle echten Zahlen aus dem Dossier (Tabellenplatz, Tore/Spiel, Gegentore/Spiel, Siegquote, letzte Ergebnisse, Liga) aktiv zur Differenzierung der 5 Regler (1 bis 10)!
- Vergib KEINE identischen 5/5/5/5/5-Standardwerte, sondern bilde das reale Stärken-/Schwächenprofil dieses Vereins glaubwürdig ab.
- Setze "found": true und "dataQuality": ${publicData.hasQuantitativeStats ? '"hoch"' : '"mittel"'}.
- Wenn nur allgemeine Vereinsinfos ohne Detail-Taktikstatistik vorliegen, benenne in "caveat" ehrlich, dass Detailwerte (z. B. starke Seite / Standards) nach eigener Beobachtung feinjustiert werden sollten.`
          : `Zu dem gesuchten Verein "${trimmedQuery}"${trimmedLeague ? ` (${trimmedLeague})` : ''} im Kontext ${ageCfg.label} lagen in den öffentlichen Datenbanken (OpenLigaDB, TheSportsDB, Wikipedia) keine Treffer vor.
Erstelle ein ehrliches, neutrales Start-Scouting-Profil als JSON-Objekt:
- Setze "found": false und "dataQuality": "gering"
- Nutze neutrale Basiswerte (5/10 und "ausgeglichen"), erfinde keine Spielberichte oder Tabellenplätze
- Erkläre in "caveat" offen auf Deutsch, dass für diesen lokalen Amateur- oder Jugendverein online keine öffentlichen Spieldaten abrufbar waren und der Trainer das Profil per Sprachnotiz oder Regler individuell anpassen kann.`;

        const synthesisPlan: Array<{
          model: string;
          useLowThinking: boolean;
          delayBeforeMs: number;
          timeoutMs: number;
        }> = [
          { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayBeforeMs: 0, timeoutMs: 8_000 },
          { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayBeforeMs: 700, timeoutMs: 9_000 },
          { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayBeforeMs: 1_600, timeoutMs: 10_000 },
          { model: 'gemini-4-hydrogen', useLowThinking: true, delayBeforeMs: 400, timeoutMs: 10_000 },
        ];

        for (let i = 0; i < synthesisPlan.length; i++) {
          const step = synthesisPlan[i];
          const isLast = i === synthesisPlan.length - 1;
          if (step.delayBeforeMs > 0) {
            await sleep(step.delayBeforeMs);
          }
          try {
            searchResp = await withTimeout(
              ai.models.generateContent({
                model: step.model,
                contents: synthesisPrompt,
                config: {
                  systemInstruction: WIKIPEDIA_SYNTHESIS_SYSTEM_INSTRUCTION,
                  responseMimeType: 'application/json',
                  responseSchema: OPPONENT_WEB_SEARCH_RESPONSE_SCHEMA,
                  ...(step.useLowThinking
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                },
              }),
              step.timeoutMs
            );
            groundingChunks = publicData.sources;
            break;
          } catch (synthErr) {
            lastErr = synthErr;
            if (!isRetryableModelError(synthErr) || isLast) {
              throw synthErr;
            }
          }
        }
      }

      if (!searchResp) {
        throw lastErr ?? new Error('Opponent web search failed');
      }

      const rawText = (searchResp?.text ?? '').trim();
      const parsed = extractJsonObjectFromText(rawText) as RawOpponentWebSearchPayload | null;
      if (!parsed) {
        return res.status(502).json({
          error:
            'Die Web-Recherche konnte nicht strukturiert ausgewertet werden. Bitte verfeinere den Vereinsnamen (z. B. mit Ort oder Liga) und versuche es erneut.',
        });
      }

      const normalized = normalizeOpponentWebSearchResult(parsed, trimmedQuery, groundingChunks);

      // Cache successful search results for 30 minutes to save API quota
      if (opponentSearchCache.size >= 100) {
        const oldestKey = opponentSearchCache.keys().next().value;
        if (oldestKey) opponentSearchCache.delete(oldestKey);
      }
      opponentSearchCache.set(cacheKey, {
        expiresAt: Date.now() + 30 * 60 * 1000,
        payload: normalized,
      });

      return res.json(normalized);
    } catch (err: unknown) {
      const apiErr = err as { status?: number; code?: number; message?: string };
      const status =
        typeof apiErr?.status === 'number'
          ? apiErr.status
          : typeof apiErr?.code === 'number'
            ? apiErr.code
            : 500;
      const message = err instanceof Error ? err.message : String(err);

      if (status === 429 || message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
        console.warn('[api/ai/search-opponent] quota limit (429)');
        return res.status(429).json({
          error:
            'Das kostenlose KI-Kontingent (Gemini API / Websuche) ist derzeit erschöpft. Bitte warte kurz oder hinterlege unter Settings > Secrets einen API-Schlüssel mit aktiviertem Billing für höhere Limits.',
        });
      }
      if (status === 503 || message.includes('503') || message.includes('UNAVAILABLE')) {
        console.warn('[api/ai/search-opponent] upstream busy (503)');
        return res.status(503).json({
          error: 'Die Live-Websuche ist momentan stark ausgelastet. Bitte versuche es in wenigen Sekunden erneut.',
        });
      }
      if (
        status === 403 ||
        message.includes('403') ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('API_KEY_INVALID')
      ) {
        console.warn('[api/ai/search-opponent] key/permission issue (403)');
        return res.status(403).json({
          error: 'API-Schlüssel ungültig oder ohne Berechtigung. Bitte prüfe Settings > Secrets.',
        });
      }
      console.error('[api/ai/search-opponent] error:', status, message);
      return res.status(500).json({
        error: 'Fehler bei der Live-Gegnersuche im Internet. Bitte versuche es erneut.',
      });
    }
  });

  /**
   * POST /api/ai/parse-league-fixtures
   * Extracts league schedule & match results from a screenshot/photo (e.g. fussball.de)
   * and/or pasted text using Gemini Vision / structured output.
   */
  app.post('/api/ai/parse-league-fixtures', async (req, res) => {
    try {
      const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
      const ipDecision = ipBurstLimiter.consume(ipKey);
      if (!ipDecision.allowed) {
        res.setHeader('Retry-After', String(ipDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Zu viele Anfragen in kurzer Zeit. Bitte warte kurz und versuche es erneut.',
        });
      }

      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!bearerMatch) {
        return res.status(401).json({
          error:
            'Bitte melde dich an, um den KI-Screenshot- & Spielplan-Import zu nutzen. (CSV- und Text-Import funktionieren auch offline ohne Anmeldung.)',
        });
      }
      if (!firebaseProjectId) {
        return res.status(503).json({
          error: 'Authentifizierungs-Konfiguration fehlt auf dem Server.',
        });
      }

      let verifiedUser;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerMatch[1], {
          projectId: firebaseProjectId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof TokenVerificationError
            ? err.message
            : 'Ungültige oder abgelaufene Anmeldung. Bitte erneut anmelden.';
        const statusCode =
          err instanceof TokenVerificationError && err.code === 'certs_unavailable' ? 503 : 401;
        return res.status(statusCode).json({ error: message });
      }

      const userDecision = userAiRateLimiter.consume(verifiedUser.uid);
      if (!userDecision.allowed) {
        res.setHeader('Retry-After', String(userDecision.retryAfterSec));
        return res.status(429).json({
          error:
            userDecision.reason === 'daily_quota'
              ? 'Dein Tageslimit von 40 KI-Auswertungen wurde erreicht.'
              : 'Zu viele KI-Anfragen pro Minute. Bitte warte kurz.',
        });
      }

      const { text, imageBase64, imageMimeType, ownClubName, defaultSeason } = req.body as {
        text?: string;
        imageBase64?: string;
        imageMimeType?: string;
        ownClubName?: string;
        defaultSeason?: string;
      };

      const trimmedText = typeof text === 'string' ? text.trim() : '';
      const hasImage = typeof imageBase64 === 'string' && imageBase64.trim().length > 0;
      if (!trimmedText && !hasImage) {
        return res.status(400).json({
          error: 'Bitte lade einen Screenshot hoch oder füge Spielplan-Text ein.',
        });
      }
      if (trimmedText.length > 15_000) {
        return res.status(400).json({
          error: 'Der eingefügte Text ist zu lang (maximal 15.000 Zeichen).',
        });
      }

      const allowedImageMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
      const safeMime =
        typeof imageMimeType === 'string' && allowedImageMimes.has(imageMimeType.toLowerCase())
          ? imageMimeType.toLowerCase()
          : 'image/png';
      if (hasImage && imageBase64!.length > 11_000_000) {
        return res.status(400).json({
          error: 'Das Bild ist zu groß (maximal 8 MB).',
        });
      }

      const clients = getGeminiClients();
      if (!clients) {
        return res.status(503).json({
          error:
            'KI-Screenshot-Import benötigt einen konfigurierten GEMINI_API_KEY auf dem Server. Nutze alternativ den Offline-CSV/Text-Import.',
        });
      }
      const { ai } = clients;

      const seasonFallback =
        typeof defaultSeason === 'string' && defaultSeason.trim()
          ? defaultSeason.trim().slice(0, 16)
          : '2026/27';
      const clubHint =
        typeof ownClubName === 'string' && ownClubName.trim()
          ? ownClubName.trim().slice(0, 80)
          : '';

      const systemInstruction = `Du bist ein präziser Daten-Extraktor für deutsche Amateur- und Jugendfußball-Spielpläne (z. B. Screenshots von fussball.de, DFBnet oder Vereins-PDFs).
Extrahiere JEDE sichtbare Partie exakt so, wie sie im Bild oder Text steht:
- homeTeam / awayTeam: exakter Mannschaftsname (inkl. "1", "II", "JSG", "SG", "SV" etc.).
- date: ISO-Format YYYY-MM-DD (leite das Jahr aus der Saison ${seasonFallback} ab, falls nur Tag/Monat sichtbar sind).
- time: optional HH:mm.
- matchday: optional Spieltag als Ganzzahl (1..60).
- competition: "Liga", "Pokal" oder "Testspiel" (Standard: "Liga").
- status: "played" wenn ein Endergebnis (z. B. 3:1, 17:0, 3:0 W) erkennbar ist, "postponed" bei Abgesagt/Absetzung/Verlegt/Ausfall, sonst "scheduled".
- homeGoals / awayGoals: nur setzen, wenn status == "played" und das Ergebnis klar lesbar ist (Suffixe wie "W" für Wertung ignorieren). NIEMALS Ergebnisse erfinden!
- leagueName: optional erkannter Staffel-/Liganame (z. B. "1. Kreisklasse" oder "C-Junioren Kreisliga Groß-Gerau").`;

      const fixtureSchema = {
        type: Type.OBJECT,
        properties: {
          leagueName: { type: Type.STRING },
          fixtures: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                matchday: { type: Type.INTEGER },
                date: { type: Type.STRING },
                time: { type: Type.STRING },
                competition: { type: Type.STRING, enum: ['Liga', 'Pokal', 'Testspiel'] },
                homeTeam: { type: Type.STRING },
                awayTeam: { type: Type.STRING },
                homeGoals: { type: Type.INTEGER },
                awayGoals: { type: Type.INTEGER },
                status: { type: Type.STRING, enum: ['scheduled', 'played', 'postponed'] },
              },
              required: ['homeTeam', 'awayTeam', 'date', 'status'],
            },
          },
        },
        required: ['fixtures'],
      };

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (hasImage) {
        parts.push({
          inlineData: {
            mimeType: safeMime,
            data: imageBase64!.trim(),
          },
        });
      }
      parts.push({
        text: `Saison: ${seasonFallback}${clubHint ? `\nEigene Mannschaft (zur Orientierung): ${clubHint}` : ''}\n${
          trimmedText
            ? `Zusätzlicher Spielplan-Text:\n"""\n${trimmedText}\n"""`
            : 'Extrahiere alle sichtbaren Spiele und Ergebnisse aus dem Screenshot.'
        }`,
      });

      const modelsToTry = [
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
        'gemini-3.5-flash-lite',
        'gemini-4-hydrogen',
      ];
      let resp = null;
      let lastErr: unknown;

      for (let i = 0; i < modelsToTry.length; i += 1) {
        const model = modelsToTry[i];
        const isLast = i === modelsToTry.length - 1;
        try {
          resp = await withTimeout(
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts }],
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                responseSchema: fixtureSchema,
              },
            }),
            isLast ? 25_000 : 18_000
          );
          break;
        } catch (err) {
          lastErr = err;
          console.warn(
            `[api/ai/parse-league-fixtures] model ${model} failed:`,
            err instanceof Error ? err.message : String(err)
          );
          if (!isRetryableModelError(err) || isLast) throw err;
          await sleep(600);
        }
      }

      if (!resp) throw lastErr ?? new Error('Fixture extraction failed');

      const rawParsed = JSON.parse((resp.text ?? '{}').trim()) as {
        leagueName?: string;
        fixtures?: Array<{
          matchday?: number;
          date?: string;
          time?: string;
          competition?: 'Liga' | 'Pokal' | 'Testspiel';
          homeTeam?: string;
          awayTeam?: string;
          homeGoals?: number;
          awayGoals?: number;
          status?: 'scheduled' | 'played' | 'postponed';
        }>;
      };

      const sanitizedFixtures = (Array.isArray(rawParsed.fixtures) ? rawParsed.fixtures : [])
        .slice(0, 120)
        .filter((f) => typeof f.homeTeam === 'string' && f.homeTeam.trim() && typeof f.awayTeam === 'string' && f.awayTeam.trim())
        .map((f, idx) => {
          const hasScores =
            f.status === 'played' &&
            typeof f.homeGoals === 'number' &&
            Number.isFinite(f.homeGoals) &&
            typeof f.awayGoals === 'number' &&
            Number.isFinite(f.awayGoals);
          return {
            id: `fix_ai_${idx}_${Date.now().toString(36)}`,
            season: seasonFallback,
            matchday:
              typeof f.matchday === 'number' && f.matchday > 0 && f.matchday <= 60
                ? Math.round(f.matchday)
                : undefined,
            date:
              typeof f.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.date.trim())
                ? f.date.trim()
                : new Date().toISOString().slice(0, 10),
            time:
              typeof f.time === 'string' && /^\d{1,2}:\d{2}$/.test(f.time.trim())
                ? f.time.trim()
                : undefined,
            competition:
              f.competition === 'Pokal' || f.competition === 'Testspiel' ? f.competition : 'Liga',
            homeTeam: f.homeTeam!.trim().slice(0, 80),
            awayTeam: f.awayTeam!.trim().slice(0, 80),
            homeGoals: hasScores ? Math.max(0, Math.min(30, Math.round(f.homeGoals!))) : undefined,
            awayGoals: hasScores ? Math.max(0, Math.min(30, Math.round(f.awayGoals!))) : undefined,
            status: hasScores ? 'played' : f.status === 'postponed' ? 'postponed' : 'scheduled',
          };
        });

      return res.json({
        leagueName:
          typeof rawParsed.leagueName === 'string' && rawParsed.leagueName.trim()
            ? rawParsed.leagueName.trim().slice(0, 80)
            : undefined,
        fixtures: sanitizedFixtures,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[api/ai/parse-league-fixtures] error:', msg);
      if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
        return res.status(503).json({
          error:
            'Der Gemini-KI-Dienst ist momentan kurzzeitig überlastet (503). Bitte in wenigen Sekunden erneut versuchen oder den Offline-CSV/Text-Import nutzen.',
        });
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error:
            'Das kostenlose KI-Kontingent (429) ist kurzzeitig erreicht. Bitte kurz warten oder den Offline-CSV/Text-Import nutzen.',
        });
      }
      return res.status(500).json({
        error: 'Fehler beim KI-Spielplan-Import. Bitte versuche einen klareren Screenshot oder den CSV/Text-Import.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TaktikPuls server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
