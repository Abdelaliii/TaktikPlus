import { FormEvent, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { detectInAppBrowser } from '../engine/productionReadiness';
import { LegalPrivacyModal } from './LegalPrivacyModal';

interface AuthGateProps {
  onContinueLocal: () => void;
  unverifiedUser?: User | null;
  onVerificationRefreshed?: () => void;
}

type AuthMode = 'google' | 'email_login' | 'email_register';

export function AuthGate({
  onContinueLocal,
  unverifiedUser,
  onVerificationRefreshed,
}: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>('google');
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);

  // Email/Password form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  const inAppInfo = useMemo(
    () => detectInAppBrowser(typeof navigator !== 'undefined' ? navigator.userAgent : ''),
    []
  );

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setError('Link konnte nicht automatisch kopiert werden. Bitte oben aus der Adresszeile kopieren.');
    }
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    setInfoMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      console.error('[AuthGate] Google Sign-In error:', code, err);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Anmeldung abgebrochen. Du kannst es jederzeit erneut versuchen.');
      } else if (code === 'auth/popup-blocked') {
        setError(
          'Das Anmelde-Fenster wurde blockiert. Öffne TaktikPuls direkt in Safari oder Chrome oder nutze E-Mail & Passwort.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'diese Domain';
        setError(
          `Die Domain „${host}“ ist im Firebase-Projekt noch nicht für Google-Anmeldung freigegeben (auth/unauthorized-domain). Füge sie in der Firebase Console unter Authentication → Settings → Authorized domains hinzu oder teste lokal ohne Anmeldung.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Google-Anmeldung ist im Firebase-Projekt derzeit nicht aktiviert (auth/operation-not-allowed).'
        );
      } else {
        setError(
          `Die Google-Anmeldung ist fehlgeschlagen${code ? ` (${code})` : ''}. Alternativ kannst du dich per E-Mail & Passwort anmelden.`
        );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Bitte gib E-Mail-Adresse und Passwort ein.');
      return;
    }
    if (mode === 'email_register' && password.length < 8) {
      setError('Bitte wähle ein Passwort mit mindestens 8 Zeichen.');
      return;
    }

    setSigningIn(true);
    setError(null);
    setInfoMsg(null);
    try {
      if (mode === 'email_register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
        }
        await sendEmailVerification(cred.user);
        setInfoMsg(
          'Bestätigungs-Link wurde per E-Mail gesendet. Bitte bestätige deine Adresse und klicke anschließend auf „Status prüfen“.'
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setError('E-Mail-Adresse oder Passwort nicht korrekt.');
      } else if (code === 'auth/email-already-in-use') {
        setError('Diese E-Mail-Adresse ist bereits registriert. Bitte wechsle auf „Anmelden“.');
      } else if (code === 'auth/invalid-email') {
        setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      } else if (code === 'auth/weak-password') {
        setError('Das Passwort ist zu schwach (mindestens 8 Zeichen).');
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'E-Mail/Passwort-Anmeldung ist im Firebase-Projekt noch nicht aktiviert. Bitte nutze Google-Anmeldung oder aktiviere den Anbieter in der Firebase Console.'
        );
      } else if (code === 'auth/too-many-requests') {
        setError('Zu viele Versuche. Bitte warte kurz und versuche es erneut.');
      } else {
        setError('Anmeldung fehlgeschlagen. Bitte prüfe deine Eingaben.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordReset = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Bitte gib zuerst oben deine E-Mail-Adresse ein.');
      return;
    }
    setSigningIn(true);
    setError(null);
    setInfoMsg(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoMsg('Falls ein Konto zu dieser E-Mail existiert, wurde ein Link zum Zurücksetzen gesendet.');
    } catch {
      setError('Passwort-Reset konnte nicht gesendet werden. Bitte prüfe die E-Mail-Adresse.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!unverifiedUser) return;
    setSigningIn(true);
    setError(null);
    try {
      await unverifiedUser.reload();
      await unverifiedUser.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        onVerificationRefreshed?.();
      } else {
        setError('E-Mail ist noch nicht bestätigt. Bitte prüfe auch deinen Spam-Ordner.');
      }
    } catch {
      setError('Verifizierungsstatus konnte nicht geprüft werden.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setSigningIn(true);
    setError(null);
    try {
      await sendEmailVerification(unverifiedUser);
      setInfoMsg('Bestätigungs-E-Mail wurde erneut versendet.');
    } catch {
      setError('Bitte warte kurz, bevor du den Link erneut anforderst.');
    } finally {
      setSigningIn(false);
    }
  };

  if (unverifiedUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 text-emerald-700">
            <Mail className="w-5 h-5" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              E-Mail bestätigen
            </span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Zum Schutz deiner Kaderdaten haben wir einen Bestätigungs-Link an{' '}
            <strong className="text-slate-900">{unverifiedUser.email}</strong> gesendet. Klicke auf
            den Link in deinem Postfach und anschließend unten auf „Status prüfen“.
          </p>
          {error && (
            <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          {infoMsg && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {infoMsg}
            </p>
          )}
          <div className="space-y-2">
            <button
              type="button"
              disabled={signingIn}
              onClick={handleCheckVerification}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              Ich habe bestätigt – Status prüfen
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={handleResendVerification}
              className="w-full px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Bestätigungs-E-Mail erneut senden
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="w-full px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
            >
              Mit anderem Konto anmelden
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-emerald-700">
            <Target className="w-5 h-5" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              TaktikPuls
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Trainer-Anmeldung
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Melde dich per Google oder E-Mail an, um Kader, Spiel-Splits, Gegnerprofile und
            Co-Trainer-Teams sicher und in Echtzeit zu synchronisieren.
          </p>
        </div>

        {inAppInfo.isInApp && (
          <div
            role="note"
            data-testid="in-app-browser-notice"
            className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 space-y-2.5 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>Hinweis ({inAppInfo.appName}-Browser erkannt):</strong> Die Google-Anmeldung
                wird in App-Browsern häufig blockiert. Nutze unten <strong>E-Mail &amp; Passwort</strong>{' '}
                oder öffne den Link direkt in <strong>Safari / Chrome</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-md transition-colors"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  Link kopiert – jetzt in Safari/Chrome einfügen
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Link für Safari / Chrome kopieren
                </>
              )}
            </button>
          </div>
        )}

        {/* Auth method tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('google');
              setError(null);
              setInfoMsg(null);
            }}
            data-testid="auth-tab-google"
            className={`py-2 rounded-md transition-colors ${
              mode === 'google' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Google-Konto
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('email_login');
              setError(null);
              setInfoMsg(null);
            }}
            data-testid="auth-tab-email"
            className={`py-2 rounded-md transition-colors ${
              mode !== 'google' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            E-Mail &amp; Passwort
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        )}

        {infoMsg && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {infoMsg}
          </p>
        )}

        {mode === 'google' ? (
          <div className="space-y-4">
            <div className="space-y-3 border-y border-slate-200 py-3.5 text-xs text-slate-600">
              <div className="flex items-start gap-2.5">
                <Cloud className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Echtzeit-Sync &amp; Offline-Cache:</strong>{' '}
                  Änderungen erscheinen live auf Handy, Tablet und beim Co-Trainer.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Getrennte Trainer-Bereiche:</strong> Nur du und
                  eingeladene Co-Trainer haben Zugriff auf dein Team.
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              data-testid="google-signin-button"
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.69 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.01.77 3.7 1.43l2.52-2.44C16.78 4.1 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.15-1.48Z"
                  />
                </svg>
              )}
              Mit Google anmelden
            </button>
          </div>
        ) : (
          <form onSubmit={handleEmailSubmit} className="space-y-3" data-testid="email-auth-form">
            {mode === 'email_register' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trainername (optional)
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="z. B. Thomas Weber"
                  maxLength={80}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">E-Mail-Adresse</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="trainer@verein.de"
                autoComplete="email"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Passwort</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'email_register' ? 'Mindestens 8 Zeichen' : 'Dein Passwort'}
                autoComplete={mode === 'email_register' ? 'new-password' : 'current-password'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={signingIn}
              data-testid="email-auth-submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors"
            >
              {signingIn && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {mode === 'email_register' ? 'Trainerkonto erstellen' : 'Mit E-Mail anmelden'}
            </button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'email_login' ? 'email_register' : 'email_login');
                  setError(null);
                  setInfoMsg(null);
                }}
                className="font-medium text-emerald-700 hover:text-emerald-800"
              >
                {mode === 'email_login' ? 'Neu hier? Konto erstellen' : 'Bereits registriert? Anmelden'}
              </button>
              {mode === 'email_login' && (
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  className="text-slate-500 hover:text-slate-800"
                >
                  Passwort vergessen?
                </button>
              )}
            </div>
          </form>
        )}

        <button
          type="button"
          onClick={onContinueLocal}
          data-testid="continue-local-button"
          className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        >
          Ohne Anmeldung testen (nur lokal im Browser)
        </button>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>Export &amp; Löschung jederzeit möglich</span>
          <button
            type="button"
            onClick={() => setLegalOpen(true)}
            className="font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
          >
            Datenschutz &amp; Impressum
          </button>
        </div>
      </div>

      <LegalPrivacyModal isOpen={legalOpen} onClose={() => setLegalOpen(false)} />
    </div>
  );
}
