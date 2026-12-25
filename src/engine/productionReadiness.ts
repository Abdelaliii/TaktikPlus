export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
}

/**
 * Detects restricted mobile in-app WebViews (WhatsApp, Instagram, Facebook, etc.)
 * where Google OAuth pop-ups are frequently blocked or rejected.
 */
export function detectInAppBrowser(userAgent: string): InAppBrowserInfo {
  const ua = userAgent || '';
  if (/WhatsApp/i.test(ua)) return { isInApp: true, appName: 'WhatsApp' };
  if (/Instagram/i.test(ua)) return { isInApp: true, appName: 'Instagram' };
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return { isInApp: true, appName: 'Facebook' };
  if (/LinkedInApp/i.test(ua)) return { isInApp: true, appName: 'LinkedIn' };
  if (/BytedanceWebview|TikTok|musical_ly/i.test(ua)) return { isInApp: true, appName: 'TikTok' };
  if (/Snapchat/i.test(ua)) return { isInApp: true, appName: 'Snapchat' };
  if (/Line\//i.test(ua)) return { isInApp: true, appName: 'LINE' };
  return { isInApp: false, appName: null };
}

export type DataMaturityTier = 'cold' | 'early' | 'empirical';

export interface DataMaturityStatus {
  tier: DataMaturityTier;
  matchCount: number;
  badgeLabel: string;
  headline: string;
  guidance: string;
}

/**
 * Classifies how empirically reliable match predictions are based on recorded match history,
 * preventing false precision during cold start (0–2 recorded matches).
 */
export function getDataMaturityStatus(matchCount: number): DataMaturityStatus {
  const safeCount = Number.isFinite(matchCount) ? Math.max(0, Math.floor(matchCount)) : 0;

  if (safeCount === 0) {
    return {
      tier: 'cold',
      matchCount: 0,
      badgeLabel: 'Vorläufig (0 Spiele)',
      headline: 'Vorläufige Basis-Schätzung ohne Spielhistorie',
      guidance:
        'Die Prognose basiert aktuell nur auf den 3 Spieler-Basiswerten und der Gegner-Einschätzung. Protokolliere mindestens 3 Spiele unter „Spiele“, damit echte Positions-Splits und Synergien einfließen.',
    };
  }

  if (safeCount < 3) {
    return {
      tier: 'early',
      matchCount: safeCount,
      badgeLabel: `Frühe Tendenz (${safeCount}/3 Spiele)`,
      headline: `Frühe Tendenz auf Basis von ${safeCount} ${safeCount === 1 ? 'Spiel' : 'Spielen'}`,
      guidance:
        'Die ersten Spiel-Splits fließen bereits leicht gewichtet ein. Ab 3 protokollierten Spielen werden Positions-Impact und Wahrscheinlichkeiten deutlich belastbarer.',
    };
  }

  return {
    tier: 'empirical',
    matchCount: safeCount,
    badgeLabel: `${safeCount} Spiele ausgewertet`,
    headline: `Empirische Auswertung aus ${safeCount} protokollierten Spielen`,
    guidance: '',
  };
}
