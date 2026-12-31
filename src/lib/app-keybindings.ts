export type AppKeybindingAction =
  | "switchPage"
  | "commandPalette"
  | "globalSearch"
  | "focusSearch"
  | "closeDialog"
  | "newRecord"
  | "saveRecord"
  | "refresh"
  | "back"
  | "forward"
  | "home"
  | "keybindings"
  | "rateList"
  | "reload"
  | "forceReload"
  | "zoomIn"
  | "zoomOut"
  | "resetZoom"
  | "fullscreen"
  | "quit"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "selectAll";

export const APP_KEYBINDINGS: Array<{
  keys: string;
  action: AppKeybindingAction;
  description: string;
}> = [
  {
    keys: "Ctrl+P",
    action: "switchPage",
    description: "Quickly switch between pages",
  },
  {
    keys: "Ctrl+Shift+P",
    action: "commandPalette",
    description: "Open the command palette (commands, pages, records, calculator)",
  },
  { keys: "Ctrl+Shift+F", action: "globalSearch", description: "Open and focus global record search" },
  { keys: "Ctrl+F", action: "focusSearch", description: "Focus the current page’s search or filter, when available" },
  { keys: "Esc", action: "closeDialog", description: "Close the active dialog or panel when allowed" },
  { keys: "Ctrl+N", action: "newRecord", description: "Start a new record where creation is available" },
  { keys: "Ctrl+S", action: "saveRecord", description: "Save the open record form where supported" },
  { keys: "F5", action: "refresh", description: "Refresh office data without reloading the app" },
  { keys: "Alt+←", action: "back", description: "Go to the previous page" },
  { keys: "Alt+→", action: "forward", description: "Go to the next page" },
  { keys: "Alt+Home", action: "home", description: "Open the overview" },
  { keys: "F1", action: "keybindings", description: "Show keyboard shortcuts" },
  { keys: "Alt+R", action: "rateList", description: "Open the rate list with item filters and rate calculator" },
  { keys: "Ctrl+R", action: "reload", description: "Reload the application" },
  {
    keys: "Ctrl+Shift+R",
    action: "forceReload",
    description: "Reload and bypass the cache",
  },
  {
    keys: "Ctrl++ or Ctrl+=",
    action: "zoomIn",
    description: "Increase interface zoom",
  },
  { keys: "Ctrl+-", action: "zoomOut", description: "Decrease interface zoom" },
  { keys: "Ctrl+0", action: "resetZoom", description: "Reset interface zoom" },
  { keys: "F11", action: "fullscreen", description: "Toggle full screen" },
  { keys: "Ctrl+Q", action: "quit", description: "Show the quit confirmation" },
  { keys: "Ctrl+Z", action: "undo", description: "Undo the last text edit" },
  { keys: "Ctrl+Y", action: "redo", description: "Redo the last text edit" },
  { keys: "Ctrl+X", action: "cut", description: "Cut selected text" },
  { keys: "Ctrl+C", action: "copy", description: "Copy selected text" },
  { keys: "Ctrl+V", action: "paste", description: "Paste from the clipboard" },
  {
    keys: "Ctrl+A",
    action: "selectAll",
    description: "Select all text in the focused field",
  },
];

type KeyEventLike = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

export function matchAppKeybinding(
  event: KeyEventLike,
): AppKeybindingAction | null {
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;

  if (!modifier && !event.altKey && !event.shiftKey && key === "escape")
    return "closeDialog";
  if (modifier && !event.altKey && key === "p" && !event.shiftKey)
    return "switchPage";
  if (modifier && !event.altKey && key === "p" && event.shiftKey)
    return "commandPalette";
  if (modifier && !event.altKey && key === "f" && event.shiftKey)
    return "globalSearch";
  if (modifier && !event.altKey && !event.shiftKey && key === "f") return "focusSearch";
  if (modifier && !event.altKey && !event.shiftKey && key === "n") return "newRecord";
  if (modifier && !event.altKey && !event.shiftKey && key === "s") return "saveRecord";
  if (event.altKey && !modifier && key === "arrowleft") return "back";
  if (event.altKey && !modifier && key === "arrowright") return "forward";
  if (event.altKey && !modifier && key === "home") return "home";
  if (event.altKey && !modifier && key === "r") return "rateList";
  if (!modifier && !event.altKey && key === "f1") return "keybindings";
  if (!modifier && !event.altKey && !event.shiftKey && key === "f5")
    return "refresh";
  if (modifier && !event.altKey && key === "r")
    return event.shiftKey ? "forceReload" : "reload";
  if (
    modifier &&
    !event.altKey &&
    (key === "+" || key === "=" || event.code === "NumpadAdd")
  )
    return "zoomIn";
  if (
    modifier &&
    !event.altKey &&
    (key === "-" || event.code === "NumpadSubtract")
  )
    return "zoomOut";
  if (modifier && !event.altKey && key === "0") return "resetZoom";
  if (!modifier && !event.altKey && key === "f11") return "fullscreen";
  if (modifier && !event.altKey && key === "q") return "quit";
  if (modifier && !event.altKey && !event.shiftKey && key === "z")
    return "undo";
  if (modifier && !event.altKey && key === "y") return "redo";
  if (modifier && !event.altKey && key === "x") return "cut";
  if (modifier && !event.altKey && key === "c") return "copy";
  if (modifier && !event.altKey && key === "v") return "paste";
  if (modifier && !event.altKey && key === "a") return "selectAll";
  return null;
}
