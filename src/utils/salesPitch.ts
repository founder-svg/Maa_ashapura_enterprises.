/**
 * Maa Ashapura Enterprises — professional sales-conversion pitch lines.
 *
 * Used on printed bills / PDFs, WhatsApp bill messages, and customer-facing
 * share texts. Kept in one place so every channel pitches the same promise:
 * pure LPG, honest pricing, doorstep delivery, and a first-order saving.
 *
 * Note: the built-in vector PDF generator only supports Latin (WinAnsi) text,
 * so PDFs use the English lines; WhatsApp/web messages can use all 3 scripts.
 */

export type SalesPitchLang = 'en' | 'hi' | 'gu';

export const SALES_PITCH_LINES: Record<SalesPitchLang, { headline: string; offer: string }> = {
  en: {
    headline:
      "Fill your family's future with reliable LPG - pure gas, honest pricing, doorstep delivery.",
    offer: 'Order today and save up to 10% on your first cylinder refill!'
  },
  hi: {
    headline:
      'अपने परिवार के भविष्य को भरोसेमंद ईंधन दीजिए — शुद्ध एलपीजी गैस, ईमानदार कीमत, घर तक डिलीवरी।',
    offer: 'आज ही ऑर्डर करें और अपने पहले सिलेंडर रिफिल पर 10% तक बचाएँ!'
  },
  gu: {
    headline:
      'તમારા પરિવારના ભવિષ્યને ભરોસાપાત્ર ઈંધણ આપો — શુદ્ધ એલપીજી ગેસ, પ્રામાણિક કિંમત, ઘર સુધી ડિલિવરી.',
    offer: 'આજે જ ઓર્ડર કરો અને તમારા પ્રથમ સિલિન્ડર રિફિલ પર 10% સુધી બચાવો!'
  }
};

/** Single-line version (for compact PDF footers / toasts). */
export function getSalesPitchLine(lang: SalesPitchLang = 'en'): string {
  const p = SALES_PITCH_LINES[lang];
  return `${p.headline} ${p.offer}`;
}

/** Multi-line block (for WhatsApp / share messages). */
export function getSalesPitchBlock(lang: SalesPitchLang = 'en'): string {
  const p = SALES_PITCH_LINES[lang];
  return `${p.headline}\n${p.offer}`;
}
