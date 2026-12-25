import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createSharedTeam,
  createTeamInviteCode,
  joinTeamWithInviteCode,
  listTeamMembers,
  removeTeamMember,
} from '../data/firestoreWorkspace';
import { GAME_FORMAT_INFO } from '../engine/formations';
import { AGE_GROUPS, AGE_GROUP_IDS, DEFAULT_AGE_GROUP } from '../engine/ageGroups';
import {
  FussballDeTeamEntry,
  parseFussballDeTeamUrl,
  searchKnownFussballDeTeams,
} from '../engine/fussballDe';
import { AgeGroup, GameFormat, MatchDuration, TeamMember, TeamSummary } from '../types/tactics';

export interface LinkedTeamInput {
  name: string;
  leagueName?: string;
  externalTeamUrl?: string;
  ageGroup?: AgeGroup;
  gameFormat?: GameFormat;
  matchDuration?: MatchDuration;
  season?: string;
}

interface TeamManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  teams: TeamSummary[];
  activeTeamId: string;
  activeLeagueName?: string;
  activeExternalTeamUrl?: string;
  onSelectTeam: (teamId: string) => void;
  onLinkActiveTeam?: (input: LinkedTeamInput) => void;
  onCreateLocalTeam: (input: {
    name: string;
    ageGroup: AgeGroup;
    gameFormat: GameFormat;
    matchDuration: MatchDuration;
    season: string;
    leagueName?: string;
    externalTeamUrl?: string;
  }) => void;
  onCloudTeamCreatedOrJoined: (team: TeamSummary) => void;
}

export function TeamManagementModal({
  isOpen,
  onClose,
  user,
  teams,
  activeTeamId,
  activeLeagueName,
  activeExternalTeamUrl,
  onSelectTeam,
  onLinkActiveTeam,
  onCreateLocalTeam,
  onCloudTeamCreatedOrJoined,
}: TeamManagementModalProps) {
  const [tab, setTab] = useState<'teams' | 'staff'>('teams');
  const [newTeamName, setNewTeamName] = useState('');
  const [newAgeGroup, setNewAgeGroup] = useState<AgeGroup>(DEFAULT_AGE_GROUP);
  const [newFormat, setNewFormat] = useState<GameFormat>('11v11');
  const [newDuration, setNewDuration] = useState<MatchDuration>(90);
  const [newSeason, setNewSeason] = useState('2026/27');
  const [newLeagueName, setNewLeagueName] = useState('');
  const [newExternalUrl, setNewExternalUrl] = useState('');

  // fussball.de lookup / link state
  const [lookupQuery, setLookupQuery] = useState('');
  const [parsedLookupUrl, setParsedLookupUrl] = useState<ReturnType<typeof parseFussballDeTeamUrl>>(null);

  const [inviteInput, setInviteInput] = useState('');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeTeam = teams.find((t) => t.id === activeTeamId) ?? teams[0];
  const isSharedCloudTeam = Boolean(user && activeTeam && !activeTeam.isPersonalWorkspace);
  const isHeadCoach = activeTeam?.role === 'head_coach';

  const lookupMatches = useMemo(
    () => searchKnownFussballDeTeams(parsedLookupUrl ? '' : lookupQuery).slice(0, 6),
    [lookupQuery, parsedLookupUrl]
  );

  useEffect(() => {
    setParsedLookupUrl(parseFussballDeTeamUrl(lookupQuery));
  }, [lookupQuery]);

  const handleLinkFromDirectory = (entry: FussballDeTeamEntry) => {
    setError(null);
    if (onLinkActiveTeam) {
      onLinkActiveTeam({
        name: entry.name,
        leagueName: entry.leagueName,
        externalTeamUrl: entry.url,
        ageGroup: entry.ageGroup,
        gameFormat: entry.gameFormat,
        matchDuration: entry.matchDuration,
        season: entry.season,
      });
      setSuccessMsg(
        `Aktives Team wurde mit „${entry.name}“ (${entry.ageGroup} · fussball.de) verknüpft.`
      );
      setLookupQuery('');
    }
    // Also populate create form in case user wants to create a separate shared team
    setNewTeamName(entry.name);
    setNewAgeGroup(entry.ageGroup);
    setNewFormat(entry.gameFormat);
    setNewDuration(entry.matchDuration);
    setNewSeason(entry.season);
    setNewLeagueName(entry.leagueName);
    setNewExternalUrl(entry.url);
  };

  const handlePrefillFromDirectory = (entry: FussballDeTeamEntry) => {
    setNewTeamName(entry.name);
    setNewAgeGroup(entry.ageGroup);
    setNewFormat(entry.gameFormat);
    setNewDuration(entry.matchDuration);
    setNewSeason(entry.season);
    setNewLeagueName(entry.leagueName);
    setNewExternalUrl(entry.url);
    setSuccessMsg(`Daten von „${entry.name}“ unten ins Formular übernommen.`);
  };

  const handleLinkFromParsedUrl = () => {
    if (!parsedLookupUrl) return;
    setError(null);
    if (onLinkActiveTeam) {
      onLinkActiveTeam({
        name: parsedLookupUrl.suggestedName,
        leagueName: parsedLookupUrl.region ? `Region ${parsedLookupUrl.region}` : activeLeagueName,
        externalTeamUrl: parsedLookupUrl.canonicalUrl,
        season: parsedLookupUrl.season,
      });
      setSuccessMsg(
        `Aktives Team mit „${parsedLookupUrl.suggestedName}“ (Team-ID ${parsedLookupUrl.teamId.slice(0, 10)}…) verknüpft.`
      );
      setLookupQuery('');
    }
    setNewTeamName(parsedLookupUrl.suggestedName);
    if (parsedLookupUrl.season) setNewSeason(parsedLookupUrl.season);
    setNewExternalUrl(parsedLookupUrl.canonicalUrl);
  };

  useEffect(() => {
    if (!isOpen || !isSharedCloudTeam || !activeTeam) {
      setMembers([]);
      setGeneratedCode(null);
      return;
    }
    let cancelled = false;
    setLoadingMembers(true);
    listTeamMembers(activeTeam.id)
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isSharedCloudTeam, activeTeam?.id]);

  if (!isOpen) return null;

  const handleAgeGroupPick = (ag: AgeGroup) => {
    setNewAgeGroup(ag);
    const cfg = AGE_GROUPS[ag];
    setNewFormat(cfg.defaultFormat);
    setNewDuration(cfg.defaultDuration);
  };

  const handleFormatPick = (fmt: GameFormat) => {
    setNewFormat(fmt);
    setNewDuration(GAME_FORMAT_INFO[fmt].defaultDuration);
  };

  const handleCreateTeam = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTeamName.trim();
    if (!trimmed) {
      setError('Bitte gib einen Teamnamen ein (z. B. „E-Jugend“, „U17 Junioren“ oder „1. Mannschaft“).');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      if (user) {
        const created = await createSharedTeam(user, {
          name: trimmed,
          ageGroup: newAgeGroup,
          gameFormat: newFormat,
          matchDuration: newDuration,
          season: newSeason.trim() || '2026/27',
        });
        onCloudTeamCreatedOrJoined(created);
        setSuccessMsg(`Team „${created.name}“ (${newAgeGroup}) erstellt. Du kannst jetzt Co-Trainer einladen.`);
      } else {
        onCreateLocalTeam({
          name: trimmed,
          ageGroup: newAgeGroup,
          gameFormat: newFormat,
          matchDuration: newDuration,
          season: newSeason.trim() || '2026/27',
          leagueName: newLeagueName.trim() || undefined,
          externalTeamUrl: newExternalUrl.trim() || undefined,
        });
        setSuccessMsg(`Lokales Team „${trimmed}“ (${newAgeGroup}) erstellt.`);
      }
      setNewTeamName('');
      setNewLeagueName('');
      setNewExternalUrl('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Team konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!user || !activeTeam || activeTeam.isPersonalWorkspace) return;
    setBusy(true);
    setError(null);
    try {
      const code = await createTeamInviteCode(user, activeTeam.id, activeTeam.name);
      setGeneratedCode(code);
    } catch {
      setError('Einladungs-Code konnte nicht erzeugt werden. Nur Cheftrainer können Codes erstellen.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleJoinWithCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('Bitte melde dich an, um einem geteilten Team beizutreten.');
      return;
    }
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const joined = await joinTeamWithInviteCode(user, inviteInput);
      onCloudTeamCreatedOrJoined(joined);
      setInviteInput('');
      setSuccessMsg(`Du bist „${joined.name}“ als Co-Trainer beigetreten.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Beitritt fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (memberUid: string) => {
    if (!activeTeam || activeTeam.isPersonalWorkspace) return;
    setBusy(true);
    setError(null);
    try {
      await removeTeamMember(activeTeam.id, memberUid);
      setMembers((prev) => prev.filter((m) => m.uid !== memberUid));
    } catch {
      setError('Mitglied konnte nicht entfernt werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-mgmt-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <h2 id="team-mgmt-title" className="text-base font-bold text-slate-900">
              Teams &amp; Trainerteam (Co-Trainer)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex gap-4 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setTab('teams')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'teams'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Meine Teams ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('staff')}
            data-testid="team-tab-staff"
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'staff'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Co-Trainer &amp; Einladungen
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {error && (
            <p role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          {successMsg && (
            <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {successMsg}
            </p>
          )}

          {tab === 'teams' ? (
            <>
              {/* Active Teams list */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Team wechseln
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {teams.map((t) => {
                    const isActive = t.id === activeTeamId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onSelectTeam(t.id);
                          onClose();
                        }}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left transition-colors ${
                          isActive ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                            {t.name}
                            {isActive && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                                Aktiv
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t.ageGroup ? `${t.ageGroup} · ` : ''}
                            {t.gameFormat} · {t.matchDuration} Min. ·{' '}
                            {t.isPersonalWorkspace
                              ? 'Persönlicher Arbeitsbereich'
                              : t.role === 'head_coach'
                                ? 'Cheftrainer (Geteiltes Team)'
                                : 'Co-Trainer'}
                          </div>
                          {isActive && activeExternalTeamUrl && (
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
                              <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Mit fussball.de verknüpft</span>
                              {activeLeagueName && (
                                <span className="text-slate-500 font-normal truncate">
                                  · {activeLeagueName}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        {isActive && <Check className="w-4 h-4 text-emerald-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Link active team to an existing fussball.de team */}
              <div className="space-y-3 bg-emerald-50/70 border border-emerald-200 rounded-lg p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      Bestehendes fussball.de-Team zuordnen
                    </h3>
                    <p className="text-[11px] text-slate-700 mt-0.5">
                      Suche dein Team aus dem Verzeichnis oder füge direkt deinen{' '}
                      <strong>fussball.de-Team-Link</strong> ein — dein aktives Team{' '}
                      <strong>„{activeTeam?.name}“</strong> wird sofort verknüpft.
                    </p>
                  </div>
                  {activeExternalTeamUrl && (
                    <a
                      href={activeExternalTeamUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      Öffnen
                    </a>
                  )}
                </div>

                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    data-testid="fussballde-team-search-input"
                    placeholder="Team suchen (z. B. Königstädten) oder fussball.de-URL einfügen..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-emerald-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>

                {parsedLookupUrl ? (
                  <div className="bg-white border border-emerald-300 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900">
                        {parsedLookupUrl.suggestedName}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        ID: {parsedLookupUrl.teamId}
                        {parsedLookupUrl.season ? ` · Saison ${parsedLookupUrl.season}` : ''}
                        {parsedLookupUrl.region ? ` · ${parsedLookupUrl.region}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="link-parsed-fussballde-btn"
                        onClick={handleLinkFromParsedUrl}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                      >
                        Aktives Team verknüpfen
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-emerald-100 bg-white border border-emerald-200/80 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                    {lookupMatches.length === 0 ? (
                      <div className="px-3 py-2.5 text-[11px] text-slate-500">
                        Kein Eintrag im lokalen Topf gefunden — füge einfach oben die komplette{' '}
                        <strong>fussball.de-Team-URL</strong> ein, um dein Team direkt zu
                        verknüpfen.
                      </div>
                    ) : (
                      lookupMatches.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-emerald-50/40"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-slate-900">{entry.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {entry.ageGroup} · {entry.gameFormat} · {entry.matchDuration}&apos; ·{' '}
                              {entry.region} · {entry.season}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePrefillFromDirectory(entry)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            >
                              Neu anlegen
                            </button>
                            <button
                              type="button"
                              data-testid={`link-team-${entry.teamId}`}
                              onClick={() => handleLinkFromDirectory(entry)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                            >
                              Zuordnen
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Create new team form */}
              <form
                onSubmit={handleCreateTeam}
                className="space-y-3 bg-slate-50 border border-slate-200 rounded-lg p-4"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-700" />
                  Neues Team anlegen (E-Jugend bis 1. Mannschaft)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Teamname
                    </label>
                    <input
                      type="text"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="z. B. SV Nordstadt E1 oder 1. Herren"
                      maxLength={80}
                      data-testid="new-team-name-input"
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Saison
                    </label>
                    <input
                      type="text"
                      value={newSeason}
                      onChange={(e) => setNewSeason(e.target.value)}
                      placeholder="2026/27"
                      maxLength={16}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                </div>

                {/* Age Group / Youth Level Picker */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-700">
                      Altersklasse / Jugendstufe (setzt DFB-Format &amp; Spielzeit)
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {AGE_GROUPS[newAgeGroup].uRange}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {AGE_GROUP_IDS.map((ag) => {
                      const cfg = AGE_GROUPS[ag];
                      const active = newAgeGroup === ag;
                      return (
                        <button
                          key={ag}
                          type="button"
                          data-testid={`team-agegroup-${ag}`}
                          onClick={() => handleAgeGroupPick(ag)}
                          className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                            active
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <div className="font-semibold text-[11px] leading-tight">{cfg.shortLabel}</div>
                          <div
                            className={`text-[10px] font-mono ${
                              active ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            {cfg.defaultFormat} · {cfg.defaultDuration}&apos;
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(['11v11', '9v9', '7v7'] as GameFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => handleFormatPick(fmt)}
                      className={`p-2 rounded-lg border text-left transition-colors ${
                        newFormat === fmt
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className="font-bold text-xs">{fmt}</div>
                      <div
                        className={`text-[10px] ${
                          newFormat === fmt ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {GAME_FORMAT_INFO[fmt].ageHint}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-700">Spielzeit:</span>
                    {([50, 60, 70, 80, 90] as MatchDuration[]).map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        onClick={() => setNewDuration(dur)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded border ${
                          newDuration === dur
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {dur}&apos;
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="create-team-submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
                  >
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Team anlegen
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="space-y-5">
              {!user ? (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-amber-950">
                  Für das gemeinsame Arbeiten mit Co-Trainern in Echtzeit melde dich bitte mit
                  Google oder E-Mail an.
                </div>
              ) : (
                <>
                  {/* Join an existing team via Invite Code */}
                  <form
                    onSubmit={handleJoinWithCode}
                    className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-lg p-4"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-700" />
                      Team als Co-Trainer beitreten
                    </h3>
                    <p className="text-slate-600">
                      Hast du vom Cheftrainer einen Einladungs-Code (z. B. <code>TP-8K4M2P</code>)
                      erhalten? Gib ihn hier ein, um sofort auf Kader &amp; Taktikboard zuzugreifen.
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={inviteInput}
                        onChange={(e) => setInviteInput(e.target.value)}
                        placeholder="TP-XXXXXX"
                        className="flex-1 px-3 py-1.5 text-sm uppercase font-mono bg-white border border-slate-300 rounded-md"
                      />
                      <button
                        type="submit"
                        disabled={busy || !inviteInput.trim()}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md"
                      >
                        Beitreten
                      </button>
                    </div>
                  </form>

                  {/* Invite Co-Trainer to currently selected shared team */}
                  <div className="space-y-3 border border-slate-200 rounded-lg p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-emerald-700" />
                      Co-Trainer zu „{activeTeam?.name}“ einladen
                    </h3>

                    {activeTeam?.isPersonalWorkspace ? (
                      <p className="text-slate-600 leading-relaxed">
                        Dein persönlicher Start-Arbeitsbereich ist privat. Lege im Reiter{' '}
                        <strong>„Meine Teams“</strong> einfach ein geteiltes Team an (z. B.{' '}
                        <em>1. Mannschaft</em>), um Co-Trainer per Einladungs-Code mit Live-Sync
                        hinzuzufügen.
                      </p>
                    ) : (
                      <>
                        {isHeadCoach ? (
                          <div className="space-y-2.5">
                            <p className="text-slate-600">
                              Erstelle einen Einladungs-Code und sende ihn per WhatsApp oder E-Mail
                              an deinen Co-Trainer. Änderungen synchronisieren sich live zwischen
                              allen Geräten.
                            </p>
                            {generatedCode ? (
                              <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                                <span className="font-mono font-bold text-sm text-emerald-950 tracking-wider">
                                  {generatedCode}
                                </span>
                                <button
                                  type="button"
                                  onClick={handleCopyInvite}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100"
                                >
                                  {copiedCode ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" /> Kopiert
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" /> Code kopieren
                                    </>
                                  )}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={handleGenerateInvite}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                Einladungs-Code erzeugen
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="text-slate-600">
                            Du bist als <strong>Co-Trainer</strong> Mitglied dieses Teams. Nur der
                            Cheftrainer kann weitere Einladungs-Codes erzeugen.
                          </p>
                        )}

                        {/* Current Staff Members */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Aktuelles Trainerteam
                          </div>
                          {loadingMembers ? (
                            <div className="text-slate-400 flex items-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Lade Mitglieder...
                            </div>
                          ) : (
                            <ul className="divide-y divide-slate-100">
                              {members.map((m) => (
                                <li
                                  key={m.uid}
                                  className="py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2">
                                    <Shield className="w-3.5 h-3.5 text-slate-400" />
                                    <span className="font-medium text-slate-900">
                                      {m.displayName}
                                    </span>
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                      {m.role === 'head_coach' ? 'Cheftrainer' : 'Co-Trainer'}
                                    </span>
                                  </div>
                                  {isHeadCoach && m.uid !== user.uid && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveMember(m.uid)}
                                      className="text-slate-400 hover:text-rose-600 p-1"
                                      title="Co-Trainer entfernen"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
