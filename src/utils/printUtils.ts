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
  const cleanup = () => {
    document.body.classList.remove('printing-invoice');
    portal!.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  // Fallback cleanup for browsers without afterprint (print() blocks until the
  // dialog closes in Chrome/Edge, so this runs after printing finishes).
  window.setTimeout(cleanup, 1500);
}
