// Grocy: the amount in the shopping list item form must not change by itself.
// Compares detour-test's check-timing (which found the amount reset to 1) with Bombadil's random exploration.
import { always, extract, next, now } from "@antithesishq/bombadil";
export * from "@antithesishq/bombadil/browser/defaults";

// The form's documents: the page and same-origin iframes (Grocy opens the form in an iframe dialog).
function formInput(doc: Document): HTMLInputElement | null {
  const docs: Document[] = [doc];
  for (const frame of Array.from(doc.querySelectorAll("iframe"))) {
    try {
      if (frame.contentDocument) docs.push(frame.contentDocument);
    } catch {
      // other origin
    }
  }
  for (const d of docs) {
    const el = d.querySelector("#shoppinglist-form #display_amount") as HTMLInputElement | null;
    if (el) return el;
  }
  return null;
}

// The amount field's value, or null when the form is not open.
const amountValue = extract((state) => formInput(state.document)?.value ?? null);

// Whether the amount field has focus (Bombadil types into the focused field).
const amountFocused = extract((state) => {
  const el = formInput(state.document);
  return el !== null && el.ownerDocument.activeElement === el;
});

// The kind of the last action (Click, TypeText, Wait, ...).
const actionKind = extract((state) => {
  const a = state.lastAction as unknown;
  if (a === null || a === undefined) return null;
  if (typeof a === "string") return a;
  return Object.keys(a as Record<string, unknown>)[0] ?? null;
});

const HANDS_OFF = ["Wait", "ScrollUp", "ScrollDown"];

// While the user does not touch anything (wait or scroll), the amount stays as it is.
export const amountKept = always(
  now(() => {
    const before = amountValue.current;
    return next(() => before === null || amountValue.current === null || amountValue.current === before || !HANDS_OFF.includes(actionKind.current ?? ""));
  }),
);
