import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export class TokenVerificationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'TokenVerificationError';
  }
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export function loadFirebaseProjectId(): string | null {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && typeof parsed.projectId === 'string') {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchGooglePublicCerts(nowMs: number): Promise<Record<string, string>> {
  if (certCache && nowMs < certCache.expiresAtMs) {
    return certCache.certs;
  }

  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new TokenVerificationError(
      'certs_unavailable',
      'Öffentliche Signaturschlüssel konnten nicht geladen werden.'
    );
  }

  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') ?? '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.min(86_400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;

  certCache = {
    certs,
    expiresAtMs: nowMs + maxAgeSec * 1000,
  };
  return certs;
}

export interface VerifyTokenOptions {
  projectId: string;
  nowSec?: number;
  getPublicKeyByKid?: (kid: string) => Promise<string | undefined>;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 JWT) using Google's
 * official public x509 certificates without requiring IAM / firebase-admin credentials.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyTokenOptions
): Promise<VerifiedFirebaseToken> {
  if (!token || typeof token !== 'string') {
    throw new TokenVerificationError('missing_token', 'Anmelde-Token fehlt.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new TokenVerificationError('malformed_token', 'Ungültiges Token-Format.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new TokenVerificationError('malformed_token', 'Token konnte nicht dekodiert werden.');
  }

  if (header.alg !== 'RS256' || !header.kid || typeof header.kid !== 'string') {
    throw new TokenVerificationError('invalid_header', 'Ungültiger Signatur-Algorithmus.');
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;
  const expectedIss = `https://securetoken.google.com/${options.projectId}`;

  if (payload.aud !== options.projectId) {
    throw new TokenVerificationError('invalid_aud', 'Token gehört nicht zu diesem Projekt.');
  }
  if (payload.iss !== expectedIss) {
    throw new TokenVerificationError('invalid_iss', 'Ungültiger Token-Aussteller.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new TokenVerificationError('invalid_sub', 'Ungültige Nutzer-ID im Token.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - clockSkewSec) {
    throw new TokenVerificationError('token_expired', 'Anmelde-Sitzung ist abgelaufen. Bitte neu laden.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + clockSkewSec) {
    throw new TokenVerificationError('invalid_iat', 'Token-Zeitstempel ist ungültig.');
  }
  if (payload.email_verified !== true) {
    throw new TokenVerificationError(
      'email_unverified',
      'Bitte verwende ein verifiziertes Google-Konto.'
    );
  }

  let publicKeyPem: string | undefined;
  if (options.getPublicKeyByKid) {
    publicKeyPem = await options.getPublicKeyByKid(header.kid);
  } else {
    const certs = await fetchGooglePublicCerts(nowSec * 1000);
    publicKeyPem = certs[header.kid];
  }

  if (!publicKeyPem) {
    throw new TokenVerificationError('unknown_kid', 'Unbekannter Signaturschlüssel.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(signatureB64);
  const valid = verifier.verify(publicKeyPem, signature);
  if (!valid) {
    throw new TokenVerificationError('invalid_signature', 'Token-Signatur ist ungültig.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: true,
  };
}
