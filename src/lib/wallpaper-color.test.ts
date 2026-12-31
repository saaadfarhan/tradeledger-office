import test from "node:test";
import assert from "node:assert/strict";
import { extractAccentFromPixels } from "./wallpaper-color.ts";

function pixels(colors: Array<[number, number, number, number?]>) {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach(([red, green, blue, alpha = 255], index) => {
    data[index * 4] = red;
    data[index * 4 + 1] = green;
    data[index * 4 + 2] = blue;
    data[index * 4 + 3] = alpha;
  });
  return data;
}

test("extractAccentFromPixels keeps the dominant vivid hue", () => {
  const accent = extractAccentFromPixels(
    pixels([
      [240, 240, 240],
      [30, 30, 30],
      [220, 40, 40],
      [225, 45, 40],
      [20, 120, 220],
    ]),
  );
  assert.match(accent ?? "", /^#[0-9a-f]{6}$/);
  const red = Number.parseInt((accent ?? "#000000").slice(1, 3), 16);
  const green = Number.parseInt((accent ?? "#000000").slice(3, 5), 16);
  const blue = Number.parseInt((accent ?? "#000000").slice(5, 7), 16);
  assert.ok(red > green * 2);
  assert.ok(red > blue * 2);
});

test("extractAccentFromPixels ignores transparent pixels and returns null for gray", () => {
  assert.equal(
    extractAccentFromPixels(
      pixels([
        [255, 0, 0, 0],
        [128, 128, 128],
        [250, 250, 250],
      ]),
    ),
    null,
  );
  assert.equal(extractAccentFromPixels(new Uint8ClampedArray()), null);
});

test("extractAccentFromPixels returns a blue accent for solid blue wallpaper", () => {
  const accent = extractAccentFromPixels(pixels([[0, 120, 215]]));
  assert.match(accent ?? "", /^#[0-9a-f]{6}$/);
  const red = Number.parseInt((accent ?? "#000000").slice(1, 3), 16);
  const green = Number.parseInt((accent ?? "#000000").slice(3, 5), 16);
  const blue = Number.parseInt((accent ?? "#000000").slice(5, 7), 16);
  assert.ok(blue > red * 3);
  assert.ok(blue > green * 1.5);
});
