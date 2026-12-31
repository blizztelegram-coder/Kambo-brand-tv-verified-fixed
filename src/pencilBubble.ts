export type BubblePlacement = 'above' | 'below' | 'kb-side';

export interface PencilBubblePaths {
  viewBox: string;
  svgWidth: number;
  svgHeight: number;
  padX: number;
  padY: number;
  fillPath: string;
  stroke1Path: string;
  stroke2Path: string;
  approxLength: number;
}

function clampVal(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function buildOrganicContour(
  x0: number,
  y0: number,
  w: number,
  h: number,
  tailX: number,
  placement: BubblePlacement,
  variant: 0 | 1 | 2
): string {
  const r = Math.min(16, Math.max(8, Math.min(w, h) * 0.16));
  const j = variant === 0 ? 0 : variant === 1 ? 1.0 : -1.1;
  const k = variant === 2 ? 1.3 : variant === 1 ? -0.9 : 0;

  const left = x0 + (variant === 1 ? 0.8 : variant === 2 ? -0.9 : 0);
  const right = x0 + w + (variant === 1 ? -0.7 : variant === 2 ? 1.1 : 0);
  const top = y0 + (variant === 1 ? -0.8 : variant === 2 ? 0.7 : 0);
  const bottom = y0 + h + (variant === 1 ? 0.9 : variant === 2 ? -0.6 : 0);

  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const tx = clampVal(x0 + tailX, left + r + 10, right - r - 18);
  const tailTipX = tx + 2 + (variant === 1 ? 1.1 : variant === 2 ? -1.0 : 0);
  const tailTipY =
    placement === 'above'
      ? bottom + 13 + (variant === 2 ? 1.2 : 0)
      : top - 13 - (variant === 1 ? 1.1 : 0);

  const parts: string[] = [];

  // Start top-left after corner radius
  parts.push(`M ${(left + r).toFixed(1)} ${top.toFixed(1)}`);

  // Top edge (with optional upward tail when below bot)
  if (placement === 'below') {
    parts.push(`Q ${((left + r + tx) / 2).toFixed(1)} ${(top + j * 1.1).toFixed(1)} ${tx.toFixed(1)} ${top.toFixed(1)}`);
    parts.push(`Q ${(tx + 1).toFixed(1)} ${((top + tailTipY) / 2).toFixed(1)} ${tailTipX.toFixed(1)} ${tailTipY.toFixed(1)}`);
    parts.push(`Q ${(tx + 10).toFixed(1)} ${((top + tailTipY) / 2 + 1).toFixed(1)} ${(tx + 14).toFixed(1)} ${top.toFixed(1)}`);
    parts.push(`Q ${((tx + 14 + right - r) / 2).toFixed(1)} ${(top + k * 1.2).toFixed(1)} ${(right - r).toFixed(1)} ${top.toFixed(1)}`);
  } else {
    parts.push(`Q ${midX.toFixed(1)} ${(top + j * 1.5).toFixed(1)} ${(right - r).toFixed(1)} ${top.toFixed(1)}`);
  }

  // Top-right corner
  parts.push(`Q ${(right + k * 0.8).toFixed(1)} ${(top + j * 0.6).toFixed(1)} ${right.toFixed(1)} ${(top + r).toFixed(1)}`);

  // Right edge
  parts.push(`Q ${(right + k * 1.4).toFixed(1)} ${midY.toFixed(1)} ${right.toFixed(1)} ${(bottom - r).toFixed(1)}`);

  // Bottom-right corner
  parts.push(`Q ${(right + j * 0.7).toFixed(1)} ${(bottom + k * 0.7).toFixed(1)} ${(right - r).toFixed(1)} ${bottom.toFixed(1)}`);

  // Bottom edge (with downward tail when above bot)
  if (placement === 'above') {
    const tRight = tx + 14;
    parts.push(`Q ${((right - r + tRight) / 2).toFixed(1)} ${(bottom + j * 1.3).toFixed(1)} ${tRight.toFixed(1)} ${bottom.toFixed(1)}`);
    parts.push(`Q ${(tx + 10).toFixed(1)} ${((bottom + tailTipY) / 2).toFixed(1)} ${tailTipX.toFixed(1)} ${tailTipY.toFixed(1)}`);
    parts.push(`Q ${(tx + 1).toFixed(1)} ${((bottom + tailTipY) / 2 + 1).toFixed(1)} ${tx.toFixed(1)} ${bottom.toFixed(1)}`);
    parts.push(`Q ${((tx + left + r) / 2).toFixed(1)} ${(bottom + k * 1.2).toFixed(1)} ${(left + r).toFixed(1)} ${bottom.toFixed(1)}`);
  } else {
    parts.push(`Q ${midX.toFixed(1)} ${(bottom + j * 1.4).toFixed(1)} ${(left + r).toFixed(1)} ${bottom.toFixed(1)}`);
  }

  // Bottom-left corner
  parts.push(`Q ${(left + k * 0.8).toFixed(1)} ${(bottom + j * 0.7).toFixed(1)} ${left.toFixed(1)} ${(bottom - r).toFixed(1)}`);

  // Left edge
  parts.push(`Q ${(left + j * 1.4).toFixed(1)} ${midY.toFixed(1)} ${left.toFixed(1)} ${(top + r).toFixed(1)}`);

  // Top-left corner
  parts.push(`Q ${(left + j * 0.7).toFixed(1)} ${(top + k * 0.7).toFixed(1)} ${(left + r).toFixed(1)} ${top.toFixed(1)}`);
  parts.push('Z');

  return parts.join(' ');
}

export function buildPencilBubblePaths(
  width: number,
  height: number,
  tailX: number,
  placement: BubblePlacement = 'above'
): PencilBubblePaths {
  const w = Math.max(80, Math.round(Number(width) || 240));
  const h = Math.max(44, Math.round(Number(height) || 100));
  const padX = 12;
  const padY = 16;
  const svgWidth = w + padX * 2;
  const svgHeight = h + padY * 2;

  const fillPath = buildOrganicContour(padX, padY, w, h, tailX, placement, 0);
  const stroke1Path = buildOrganicContour(padX, padY, w, h, tailX, placement, 1);
  const stroke2Path = buildOrganicContour(padX, padY, w, h, tailX, placement, 2);
  const approxLength = Math.round(2 * (w + h) + 56);

  return {
    viewBox: `0 0 ${svgWidth} ${svgHeight}`,
    svgWidth,
    svgHeight,
    padX,
    padY,
    fillPath,
    stroke1Path,
    stroke2Path,
    approxLength,
  };
}
