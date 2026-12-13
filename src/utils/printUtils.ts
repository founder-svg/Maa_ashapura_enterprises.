/**
 * Single-copy invoice printing.
 *
 * Root cause of the "4 copies" bug: window.print() printed the ENTIRE app DOM
 * (dashboard/list behind the modal + the modal), because @media print only
 * hid elements explicitly marked .no-print. Fix: clone ONLY the invoice sheet
 * into a body-level #print-portal, hide #root while printing, print, cleanup.
 */
export function printElementById(elementId: string): void {
  const el = document.getElementById(elementId);
  if (!el) {
    window.print();
    return;
  }
  let portal = document.getElementById('print-portal');
  if (!portal) {
    portal = document.createElement('div');
    portal.id = 'print-portal';
    document.body.appendChild(portal);
  }
  portal.innerHTML = '';
  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.add('print-clone');
  portal.appendChild(clone);

  document.body.classList.add('printing-invoice');
  let cleanedUp = false;
  let fallbackTimer = 0;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    window.clearTimeout(fallbackTimer);
    document.body.classList.remove('printing-invoice');
    portal!.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  // Generous 60s fallback for WebViews/browsers that do not fire afterprint
  fallbackTimer = window.setTimeout(cleanup, 60000);
  window.print();
}
