/**
 * Copy text to the clipboard, reliably. The modern clipboard call can fail quietly (older iPhones,
 * pages inside a dialog, a tab that lost focus), so fall back to the old select-and-copy way.
 * Returns true only when the copy really happened.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
    // inside an open <dialog> only the dialog is interactive, so put the box there
    (document.querySelector("dialog[open]") ?? document.body).appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
