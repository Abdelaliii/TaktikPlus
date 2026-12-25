import { FormationId, LineupMap, Player } from '../types/tactics';
import { FORMATIONS } from '../engine/formations';

export interface NeutralLineupExportOptions {
  clubName: string;
  opponentName: string;
  formation: FormationId;
  lineup: LineupMap;
  players: Player[];
  matchDate?: string;
}

/**
 * Renders a clean, cabin- & WhatsApp-safe tactical lineup PNG on an offscreen HTML5 canvas.
 * Intentionally omits ALL internal ratings, scores, warnings, and coach notes so players
 * and parents only see the neutral Starting XI & bench.
 */
export function exportNeutralLineupPng(options: NeutralLineupExportOptions): void {
  const { clubName, opponentName, formation, lineup, players, matchDate } = options;
  const formationDef = FORMATIONS[formation];
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const onPitchIds = new Set(Object.values(lineup));
  const bench = players
    .filter((p) => !p.archived && !onPitchIds.has(p.id) && p.status !== 'fehlt')
    .sort((a, b) => a.number - b.number);

  const width = 1080;
  const height = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Background (deep tactical slate)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent stripe
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, width, 10);

  // 2. Header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 40px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(clubName || 'Startaufstellung', 64, 78);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  const subtitle = opponentName
    ? `vs. ${opponentName}${matchDate ? ` · ${matchDate}` : ''}`
    : `Spieltag-Aufstellung`;
  ctx.fillText(subtitle, 64, 118);

  // Formation badge on top right
  const badgeText = `${formationDef.name} · ${formationDef.format}`;
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  const badgeWidth = ctx.measureText(badgeText).width + 40;
  const badgeX = width - 64 - badgeWidth;
  ctx.fillStyle = '#1E293B';
  roundRect(ctx, badgeX, 54, badgeWidth, 48, 12);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#34D399';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, badgeX + badgeWidth / 2, 86);

  // 3. Pitch Area
  const pitchX = 64;
  const pitchY = 154;
  const pitchW = width - 128;
  const pitchH = 1040;

  ctx.save();
  roundRect(ctx, pitchX, pitchY, pitchW, pitchH, 24);
  ctx.clip();

  // Alternating mowing stripes
  const stripeCount = 10;
  const stripeH = pitchH / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#166534' : '#14532D';
    ctx.fillRect(pitchX, pitchY + i * stripeH, pitchW, stripeH + 1);
  }

  // Pitch markings
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 3;
  const pad = 28;
  const fx = pitchX + pad;
  const fy = pitchY + pad;
  const fw = pitchW - pad * 2;
  const fh = pitchH - pad * 2;

  ctx.strokeRect(fx, fy, fw, fh);

  // Halfway line + center circle
  ctx.beginPath();
  ctx.moveTo(fx, fy + fh / 2);
  ctx.lineTo(fx + fw, fy + fh / 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(fx + fw / 2, fy + fh / 2, 92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(fx + fw / 2, fy + fh / 2, 5, 0, Math.PI * 2);
  ctx.fill();

  // Top penalty box (opponent goal)
  const boxW = fw * 0.56;
  const boxH = fh * 0.16;
  ctx.strokeRect(fx + (fw - boxW) / 2, fy, boxW, boxH);
  const sixW = fw * 0.28;
  const sixH = fh * 0.06;
  ctx.strokeRect(fx + (fw - sixW) / 2, fy, sixW, sixH);

  // Bottom penalty box (own goal)
  ctx.strokeRect(fx + (fw - boxW) / 2, fy + fh - boxH, boxW, boxH);
  ctx.strokeRect(fx + (fw - sixW) / 2, fy + fh - sixH, sixW, sixH);

  // 4. Neutral Player Tokens (Number + Last Name + Position ONLY — zero ratings/warnings)
  for (const slot of formationDef.slots) {
    const pid = lineup[slot.slotId];
    const player = pid ? playerMap.get(pid) : null;
    const cx = fx + (slot.x / 100) * fw;
    const cy = fy + (slot.y / 100) * fh;

    // Drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.arc(cx, cy + 5, 34, 0, Math.PI * 2);
    ctx.fill();

    // Jersey circle
    ctx.fillStyle = slot.position === 'TW' ? '#F59E0B' : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = slot.position === 'TW' ? '#FEF3C7' : '#0F172A';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Jersey number
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 28px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player ? String(player.number) : '–', cx, cy + 1);

    // Name pill below token
    const shortName = player ? formatShortPlayerName(player.name) : slot.label;
    ctx.font = '700 21px system-ui, -apple-system, sans-serif';
    const textW = Math.max(96, ctx.measureText(shortName).width + 26);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    roundRect(ctx, cx - textW / 2, cy + 40, textW, 34, 8);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName, cx, cy + 58);

    // Position tag above token
    ctx.font = '700 15px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(slot.label, cx, cy - 46);
  }
  ctx.restore();

  // Pitch border
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  roundRect(ctx, pitchX, pitchY, pitchW, pitchH, 24);
  ctx.stroke();

  // 5. Bench strip at bottom (neutral names & numbers only)
  const benchY = pitchY + pitchH + 34;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('ERSATZBANK', 64, benchY + 14);

  const benchText =
    bench.length > 0
      ? bench.map((p) => `#${p.number} ${formatShortPlayerName(p.name)}`).join('   ·   ')
      : 'Keine Bankspieler eingetragen';
  ctx.fillStyle = '#F1F5F9';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  wrapText(ctx, benchText, 64, benchY + 50, width - 128, 32, 3);

  // Subtle footer watermark
  ctx.fillStyle = '#64748B';
  ctx.font = '500 16px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Neutrale Kabinen-Aufstellung · TaktikPuls', width - 64, height - 30);

  // Trigger download
  const safeClub = (clubName || 'aufstellung')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const link = document.createElement('a');
  link.download = `${safeClub || 'aufstellung'}-${formation}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function formatShortPlayerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName.slice(0, 14);
  const last = parts[parts.length - 1];
  const firstInitial = parts[0][0];
  return `${firstInitial}. ${last}`.slice(0, 16);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const words = text.split(' ');
  let line = '';
  let lineCount = 0;

  for (let n = 0; n < words.length; n++) {
    const testLine = line ? `${line} ${words[n]}` : words[n];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, y + lineCount * lineHeight);
      line = words[n];
      lineCount += 1;
      if (lineCount >= maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  if (line && lineCount < maxLines) {
    ctx.fillText(line, x, y + lineCount * lineHeight);
  }
}
