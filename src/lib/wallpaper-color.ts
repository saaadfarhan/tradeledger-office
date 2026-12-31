function rgbToHsl(r: number, g: number, b: number) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === red) hue = ((green - blue) / delta + (green < blue ? 6 : 0)) / 6;
  else if (max === green) hue = ((blue - red) / delta + 2) / 6;
  else hue = ((red - green) / delta + 4) / 6;
  return { h: hue * 360, s: saturation, l: lightness };
}

function hslToHex(h: number, s: number, l: number) {
  const hue = ((h % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const segment = hue / 60;
  const secondary = chroma * (1 - Math.abs((segment % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;
  if (segment < 1) [red, green] = [chroma, secondary];
  else if (segment < 2) [red, green] = [secondary, chroma];
  else if (segment < 3) [green, blue] = [chroma, secondary];
  else if (segment < 4) [green, blue] = [secondary, chroma];
  else if (segment < 5) [red, blue] = [secondary, chroma];
  else [red, blue] = [chroma, secondary];
  const match = l - chroma / 2;
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round((value + match) * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}

function normalizeAccent(red: number, green: number, blue: number) {
  const { h, s, l } = rgbToHsl(red, green, blue);
  const readableSaturation = Math.min(0.82, Math.max(0.48, s));
  const readableLightness = Math.min(0.5, Math.max(0.38, l));
  return hslToHex(h, readableSaturation, readableLightness);
}

/**
 * Picks a readable accent from raw RGBA pixels, biased toward colors that are
 * vivid and mid-toned so light and dark surfaces both keep good contrast.
 */
export function extractAccentFromPixels(pixels: Uint8ClampedArray): string | null {
  const pixelCount = Math.floor(pixels.length / 4);
  if (pixelCount === 0) return null;
  const binCount = 24;
  const weights = new Float64Array(binCount);
  const reds = new Float64Array(binCount);
  const greens = new Float64Array(binCount);
  const blues = new Float64Array(binCount);
  const step = Math.max(1, Math.floor(pixelCount / 16384));
  let averageRed = 0;
  let averageGreen = 0;
  let averageBlue = 0;
  let samples = 0;

  for (let index = 0; index < pixelCount; index += step) {
    const offset = index * 4;
    if (pixels[offset + 3] < 128) continue;
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    averageRed += red;
    averageGreen += green;
    averageBlue += blue;
    samples += 1;
    const { h, s, l } = rgbToHsl(red, green, blue);
    if (s < 0.12 || l < 0.1 || l > 0.9) continue;
    const weight = s * (1 - Math.abs(l - 0.5) * 1.2);
    if (weight <= 0) continue;
    const bin = Math.min(binCount - 1, Math.floor((h / 360) * binCount));
    weights[bin] += weight;
    reds[bin] += red * weight;
    greens[bin] += green * weight;
    blues[bin] += blue * weight;
  }

  let bestBin = -1;
  let bestWeight = 0;
  for (let bin = 0; bin < binCount; bin += 1) {
    if (weights[bin] > bestWeight) {
      bestBin = bin;
      bestWeight = weights[bin];
    }
  }
  if (bestBin >= 0) {
    return normalizeAccent(
      reds[bestBin] / bestWeight,
      greens[bestBin] / bestWeight,
      blues[bestBin] / bestWeight,
    );
  }
  if (samples === 0) return null;
  const red = averageRed / samples;
  const green = averageGreen / samples;
  const blue = averageBlue / samples;
  const { s, l } = rgbToHsl(red, green, blue);
  if (s < 0.12 || l < 0.1 || l > 0.9) return null;
  return normalizeAccent(red, green, blue);
}

export function extractAccentFromImageDataUrl(
  dataUrl: string,
): Promise<string | null> {
  if (typeof Image === "undefined" || typeof document === "undefined")
    return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0, size, size);
        resolve(
          extractAccentFromPixels(
            context.getImageData(0, 0, size, size).data,
          ),
        );
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}
