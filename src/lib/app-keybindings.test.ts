import assert from "node:assert/strict";
import test from "node:test";
import { APP_KEYBINDINGS, matchAppKeybinding } from "./app-keybindings.ts";

function key(
  key: string,
  options: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    code: string;
  }> = {},
) {
  return matchAppKeybinding({
    key,
    code: options.code ?? "",
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
    altKey: options.altKey ?? false,
    shiftKey: options.shiftKey ?? false,
  });
}

test("every listed shortcut is unique and the list includes global actions and zoom controls", () => {
  const shortcuts = APP_KEYBINDINGS.map(({ keys }) => keys);
  assert.equal(new Set(shortcuts).size, shortcuts.length);
  for (const action of [
    "switchPage",
    "commandPalette",
    "globalSearch",
    "closeDialog",
    "refresh",
    "reload",
    "forceReload",
    "zoomIn",
    "zoomOut",
    "resetZoom",
  ]) {
    assert.ok(APP_KEYBINDINGS.some((binding) => binding.action === action));
  }
});

test("reload and zoom shortcuts distinguish the intended combinations", () => {
  assert.equal(key("r", { ctrlKey: true }), "reload");
  assert.equal(key("R", { ctrlKey: true, shiftKey: true }), "forceReload");
  assert.equal(key("+", { ctrlKey: true }), "zoomIn");
  assert.equal(key("=", { ctrlKey: true }), "zoomIn");
  assert.equal(key("Add", { ctrlKey: true, code: "NumpadAdd" }), "zoomIn");
  assert.equal(key("-", { ctrlKey: true }), "zoomOut");
  assert.equal(key("0", { ctrlKey: true }), "resetZoom");
  assert.equal(key("r", { altKey: true }), "rateList");
});

test("navigation, command, and editing shortcuts resolve to actions", () => {
  assert.equal(key("p", { ctrlKey: true }), "switchPage");
  assert.equal(key("p", { metaKey: true }), "switchPage");
  assert.equal(key("P", { ctrlKey: true, shiftKey: true }), "commandPalette");
  assert.equal(key("k", { ctrlKey: true }), null);
  assert.equal(key("f", { ctrlKey: true, shiftKey: true }), "globalSearch");
  assert.equal(key("f", { ctrlKey: true }), "focusSearch");
  assert.equal(key("F5"), "refresh");
  assert.equal(key("Escape"), "closeDialog");
  assert.equal(key("ArrowLeft", { altKey: true }), "back");
  assert.equal(key("ArrowRight", { altKey: true }), "forward");
  assert.equal(key("Home", { altKey: true }), "home");
  assert.equal(key("r", { altKey: true }), "rateList");
  assert.equal(key("F1"), "keybindings");
  assert.equal(key("F11"), "fullscreen");
  assert.equal(key("q", { ctrlKey: true }), "quit");
  assert.equal(key("z", { ctrlKey: true }), "undo");
  assert.equal(key("a", { ctrlKey: true }), "selectAll");
});

