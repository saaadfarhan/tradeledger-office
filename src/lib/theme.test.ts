import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTheme,
  readSimpleMode,
  saveSimpleMode,
  SIMPLE_MODE_KEY,
} from "./theme.ts";

function installRoot() {
  const properties = new Map<string, string>();
  const classes = new Set<string>();
  const root = {
    classList: {
      toggle(name: string, force?: boolean) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
    },
    style: {
      colorScheme: "",
      setProperty(name: string, value: string) {
        properties.set(name, value);
      },
      removeProperty(name: string) {
        properties.delete(name);
      },
    },
    dataset: {} as Record<string, string>,
    dir: "",
  };
  globalThis.document = { documentElement: root } as unknown as Document;
  return { properties, classes, root };
}

test("custom accent applies while high contrast is active", () => {
  const { properties, classes, root } = installRoot();
  applyTheme("light", "high", "#123456", 106, "ltr");

  assert.equal(classes.has("hc"), true);
  assert.equal(root.dataset.accent, "custom");
  assert.equal(properties.get("--primary"), "#123456");
  assert.equal(properties.get("--ring"), "#123456");
  assert.equal(properties.get("--chart-1"), "#123456");
});

test("default accent clears custom overrides in high contrast", () => {
  const { properties } = installRoot();
  applyTheme("light", "high", "#123456", 106, "ltr");
  applyTheme("light", "high", "default", 106, "ltr");

  assert.equal(properties.has("--primary"), false);
  assert.equal(properties.has("--accent"), false);
});

test("simple mode is applied to the root and persisted locally", () => {
  const { root } = installRoot();
  const storage = new Map<string, string>();
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  } as unknown as Window & typeof globalThis;

  saveSimpleMode(true);
  applyTheme("light", "normal", "default", 112, "ltr", readSimpleMode());

  assert.equal(storage.get(SIMPLE_MODE_KEY), "true");
  assert.equal(readSimpleMode(), true);
  assert.equal(root.dataset.simpleMode, "true");

  saveSimpleMode(false);
  applyTheme("light", "normal", "default", 112, "ltr", readSimpleMode());

  assert.equal(readSimpleMode(), false);
  assert.equal(root.dataset.simpleMode, "false");
});

test("simple mode defaults off when no local preference is saved", () => {
  const storage = new Map<string, string>();
  globalThis.window = {
    localStorage: { getItem: (key: string) => storage.get(key) ?? null },
  } as unknown as Window & typeof globalThis;

  assert.equal(readSimpleMode(), false);
});
