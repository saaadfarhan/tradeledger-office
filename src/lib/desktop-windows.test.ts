import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_DESKTOP_WINDOW_HEIGHT,
  MIN_DESKTOP_WINDOW_WIDTH,
  clampWindowBounds,
  computeCascadeBounds,
  computeSnapBounds,
  computeTileLayout,
  iconGridToPixel,
  moveIconInGrid,
  pixelToIconGrid,
  resolveIconGridPositions,
  sanitizeDesktopSnapshot,
} from "./desktop-windows.ts";
import {
  createDefaultDesktopWidgets,
  moveWidgetInGrid,
  pixelToWidgetGrid,
  resolveWidgetGridPositions,
  widgetGridToPixel,
} from "./desktop-widgets.ts";

test("clampWindowBounds enforces minimums and keeps title bar reachable", () => {
  const stage = { width: 1200, height: 720 };
  const clamped = clampWindowBounds(
    { x: 5000, y: -40, width: 120, height: 80 },
    stage,
  );
  assert.equal(clamped.width, MIN_DESKTOP_WINDOW_WIDTH);
  assert.equal(clamped.height, MIN_DESKTOP_WINDOW_HEIGHT);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.x, stage.width - 160);
});

test("computeSnapBounds computes left, right, and maximize zones", () => {
  const stage = { width: 1200, height: 700 };
  assert.deepEqual(computeSnapBounds("left", stage), {
    x: 0,
    y: 0,
    width: 600,
    height: 700,
  });
  assert.deepEqual(computeSnapBounds("right", stage), {
    x: 600,
    y: 0,
    width: 600,
    height: 700,
  });
  assert.deepEqual(computeSnapBounds("maximize", stage), {
    x: 0,
    y: 0,
    width: 1200,
    height: 700,
  });
});

test("computeCascadeBounds steps windows diagonally within stage", () => {
  const stage = { width: 1280, height: 760 };
  const first = computeCascadeBounds(0, stage);
  const second = computeCascadeBounds(1, stage);
  assert.equal(second.x - first.x, 28);
  assert.equal(second.y - first.y, 28);
  assert.ok(first.width >= MIN_DESKTOP_WINDOW_WIDTH);
  assert.ok(first.height >= MIN_DESKTOP_WINDOW_HEIGHT);
});

test("computeTileLayout arranges 3 windows in 2 columns without overlap", () => {
  const stage = { width: 1280, height: 760 };
  const layout = computeTileLayout(3, stage);
  assert.equal(layout.length, 3);
  assert.ok(layout[0].x >= 104);
  assert.ok(layout[1].x >= layout[0].x + layout[0].width);
  assert.ok(layout[2].y >= layout[0].y + layout[0].height);
});

test("sanitizeDesktopSnapshot drops invalid or duplicate pages and clamps bounds", () => {
  const stage = { width: 1000, height: 640 };
  const snapshot = sanitizeDesktopSnapshot(
    {
      activePage: "sale",
      windows: [
        { page: "sale", x: 10, y: -20, width: 200, height: 100, minimized: false, maximized: false, zIndex: 15 },
        { page: "sale", x: 50, y: 50, width: 500, height: 400, minimized: false, maximized: false, zIndex: 16 },
        { page: "nonexistent", x: 0, y: 0, width: 500, height: 400, minimized: false, maximized: false, zIndex: 17 },
      ],
    },
    stage,
  );
  assert.equal(snapshot.windows.length, 1);
  assert.equal(snapshot.windows[0].page, "sale");
  assert.equal(snapshot.windows[0].y, 0);
  assert.equal(snapshot.windows[0].width, MIN_DESKTOP_WINDOW_WIDTH);
  assert.equal(snapshot.activePage, "sale");
});

test("resolveIconGridPositions places icons in clear column-major grid without collisions", () => {
  const stage = { width: 1200, height: 440 }; // maxRows = 4
  const resolved = resolveIconGridPositions(
    ["home", "purchase", "sale", "payment", "cheques"],
    { home: { col: 2, row: 1 } },
    stage,
  );
  assert.deepEqual(resolved.home, { col: 2, row: 1 });
  assert.deepEqual(resolved.purchase, { col: 0, row: 0 });
  assert.deepEqual(resolved.cheques, { col: 0, row: 3 });
});

test("icon grid uses conventional spacing and avoids widget areas", () => {
  const stage = { width: 1440, height: 800 };
  const obstacle = { x: 1150, y: 10, width: 276, height: 164 };
  assert.deepEqual(iconGridToPixel({ col: 1, row: 1 }, "medium", stage), {
    x: 112,
    y: 125,
  });
  const bottomRow = iconGridToPixel({ col: 0, row: 6 }, "medium", stage);
  assert.equal(bottomRow.y + 98, stage.height - 12);
  const blocked = resolveIconGridPositions(
    ["home"],
    { home: { col: 12, row: 0 } },
    stage,
    "medium",
    [obstacle],
  );
  assert.deepEqual(blocked.home, { col: 0, row: 0 });
  const below = pixelToIconGrid(1200, 400, stage, "medium", [obstacle]);
  const belowPx = iconGridToPixel(below, "medium", stage);
  assert.ok(belowPx.y >= obstacle.y + obstacle.height);
});

test("moveIconInGrid swaps icons when dropped on an occupied cell and converts pixel/grid", () => {
  const stage = { width: 1200, height: 600 };
  const next = moveIconInGrid(
    ["home", "purchase", "sale"],
    {},
    "home",
    { col: 0, row: 1 },
    stage,
  );
  assert.deepEqual(next.home, { col: 0, row: 1 });
  assert.deepEqual(next.purchase, { col: 0, row: 0 });
  const px = iconGridToPixel({ col: 1, row: 2 }, "medium", stage);
  assert.deepEqual(pixelToIconGrid(px.x, px.y, stage, "medium"), { col: 1, row: 2 });
});

test("resolveWidgetGridPositions and moveWidgetInGrid snap and swap strictly on grid", () => {
  const stage = { width: 1280, height: 760 };
  const widgets = createDefaultDesktopWidgets();
  const resolved = resolveWidgetGridPositions(widgets, stage, "large");
  assert.deepEqual(resolved.todayPulse, { col: 0, row: 0 });
  assert.deepEqual(resolved.quickActions, { col: 0, row: 1 });
  assert.deepEqual(resolved.pendingCheques, { col: 0, row: 2 });

  const moved = moveWidgetInGrid(widgets, "todayPulse", { col: 0, row: 1 }, stage, "large");
  const after = resolveWidgetGridPositions(moved, stage, "large");
  assert.deepEqual(after.todayPulse, { col: 0, row: 1 });
  assert.deepEqual(after.quickActions, { col: 0, row: 0 });

  const px = widgetGridToPixel({ col: 1, row: 1 }, stage, "large");
  assert.deepEqual(pixelToWidgetGrid(px.x, px.y, stage, "large"), { col: 1, row: 1 });
});
