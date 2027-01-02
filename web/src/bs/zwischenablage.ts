/** Text in die Zwischenablage; wo das Fenster navigator.clipboard nicht hat oder nicht darf (WKWebView), über ein Textfeld. */
export async function kopiereText(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); return; } catch (e) {
    const vorher = document.activeElement as HTMLElement | null;
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    // In den offenen Dialog: außerhalb davon ist die Seite „inert“ und nimmt keinen Fokus.
    ([...document.querySelectorAll('.modal-content')].at(-1) ?? document.body).append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { t.remove(); vorher?.focus?.({ preventScroll: true }); }
    if (!ok) throw e;
  }
}
