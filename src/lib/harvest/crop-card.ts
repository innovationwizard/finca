import sharp from "sharp";

/**
 * Trim a speckled countertop around a pale ID card so the card fills the frame.
 * Card paper is a long smooth run. Granite speckles are short. Falls back to
 * the original buffer when no card-sized region is found.
 */
export async function cropToCard(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input).rotate().metadata();
  const sourceWidth = meta.width ?? 0;
  const sourceHeight = meta.height ?? 0;
  if (sourceWidth < 40 || sourceHeight < 40) return input;

  const analysisWidth = Math.min(640, sourceWidth);
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: analysisWidth })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  const channels = info.channels;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const offset = i * channels;
    lum[i] = 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
  }

  const radius = 2;
  const smooth = new Uint8Array(width * height);
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      let sum = 0;
      let sumSq = 0;
      const count = (radius * 2 + 1) ** 2;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const value = lum[(y + dy) * width + (x + dx)];
          sum += value;
          sumSq += value * value;
        }
      }
      const mean = sum / count;
      const variance = sumSq / count - mean * mean;
      if (variance < 80 && mean > 110) smooth[y * width + x] = 1;
    }
  }

  const kept = new Uint8Array(width * height);
  const minRun = Math.max(12, Math.round(width * 0.06));
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && smooth[y * width + x] === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= minRun) {
          for (let i = start; i < x; i++) kept[y * width + i] = 1;
        }
        start = -1;
      }
    }
  }

  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!kept[y * width + x]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left || bottom < top) return input;

  const rowScore = documentRowScore(data, width, height, channels, left, right);
  [top, bottom] = longestRun(rowScore, 0, height - 1, 0.18);

  const boxWidth = right - left + 1;
  const boxHeight = bottom - top + 1;
  if (boxWidth < width * 0.35 || boxHeight < height * 0.18) return input;

  const scaleX = sourceWidth / width;
  const scaleY = sourceHeight / height;
  const padX = Math.round(boxWidth * scaleX * 0.02);
  const padY = Math.round(boxHeight * scaleY * 0.02);
  const extractLeft = clamp(Math.round(left * scaleX) - padX, 0, sourceWidth - 1);
  const extractTop = clamp(Math.round(top * scaleY) - padY, 0, sourceHeight - 1);
  const extractWidth = clamp(Math.round(boxWidth * scaleX) + padX * 2, 1, sourceWidth - extractLeft);
  const extractHeight = clamp(Math.round(boxHeight * scaleY) + padY * 2, 1, sourceHeight - extractTop);
  if (extractWidth > sourceWidth * 0.98 && extractHeight > sourceHeight * 0.98) return input;

  return sharp(input)
    .rotate()
    .extract({ left: extractLeft, top: extractTop, width: extractWidth, height: extractHeight })
    .jpeg({ quality: 92 })
    .toBuffer();
}

function documentRowScore(
  data: Buffer,
  width: number,
  height: number,
  channels: number,
  left: number,
  right: number,
): Float64Array {
  const scores = new Float64Array(height);
  const x0 = Math.max(0, left);
  const x1 = Math.min(width - 1, right);
  const span = x1 - x0 + 1;
  for (let y = 0; y < height; y++) {
    let card = 0;
    for (let x = x0; x <= x1; x++) {
      const offset = (y * width + x) * channels;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      const pale = r > 165 && g > 170 && b > 160;
      const blue = b > r + 15 && b > 80 && b >= g;
      if (pale || blue) card++;
    }
    scores[y] = span > 0 ? card / span : 0;
  }
  return scores;
}

function longestRun(scores: Float64Array, from: number, to: number, minimum: number): [number, number] {
  let bestStart = from;
  let bestEnd = to;
  let bestLength = 0;
  let start = -1;
  for (let i = from; i <= to + 1; i++) {
    const on = i <= to && scores[i] >= minimum;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const length = i - start;
      if (length > bestLength) {
        bestStart = start;
        bestEnd = i - 1;
        bestLength = length;
      }
      start = -1;
    }
  }
  return bestLength > 0 ? [bestStart, bestEnd] : [from, to];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
