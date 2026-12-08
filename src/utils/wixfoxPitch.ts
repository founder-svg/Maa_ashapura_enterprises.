/**
 * WixFox Digital Solutions — software-vendor branding pitch.
 *
 * The bill is issued by the LPG dealer, but the bottom marketing strip and the
 * WhatsApp share texts promote WixFox (the company that built this billing
 * software), so dealers can refer other businesses and WixFox can win clients.
 *
 * Copy is aligned with wixfox.com: websites, AI development, Android apps,
 * custom software/ERP, SEO & paid ads, WhatsApp automation — "From Idea to
 * Impact". Provided in English, Hindi and Gujarati.
 *
 * Note: the built-in vector PDF engine only supports Latin (WinAnsi) text, so
 * PDFs use the English strings; HTML print, the online bill and WhatsApp use
 * all three scripts.
 */

export type BrandPitchLang = 'en' | 'hi' | 'gu';

export interface BrandPitch {
  /** Short uppercase brand name shown on the strip. */
  brand: string;
  /** One-line promise / positioning statement. */
  headline: string;
  /** Services strip (pipe separated). */
  services: string;
  /** Call-to-action with contact details. */
  offer: string;
}

export const WIXFOX_BRAND = {
  name: 'WixFox Digital Solutions',
  shortName: 'WIXFOX',
  website: 'www.wixfox.com',
  phone: '+91 85110 83277',
  phoneRaw: '918511083277',
  email: 'teamwixfox@gmail.com',
  location: 'Borichi, Gandhidham, Gujarat 370110',
  tagline: 'From Idea to Impact - We Make It Happen!'
};

/**
 * Complete, single-line headline that fits the PDF strip without clipping.
 * (The long marketing headline is used in HTML/WhatsApp where it can wrap.)
 */
export const WIXFOX_PDF_HEADLINE =
  'Grow faster with high-converting websites, AI development & digital marketing - by WixFox Digital Solutions.';

export const WIXFOX_PITCH: Record<BrandPitchLang, BrandPitch> = {
  en: {
    brand: 'WIXFOX DIGITAL SOLUTIONS',
    headline:
      'Grow faster with high-converting websites, AI development & digital marketing - built by the team behind this smart billing software.',
    services: 'Websites  |  AI Agents  |  Android Apps  |  Custom ERP  |  SEO & Google Ads',
    offer: 'Get a FREE growth audit: WhatsApp +91 85110 83277  |  www.wixfox.com'
  },
  hi: {
    brand: 'विक्सफॉक्स डिजिटल सोल्यूशंस',
    headline:
      'हाई-कन्वर्टिंग वेबसाइट, AI डेवलपमेंट और डिजिटल मार्केटिंग से तेज़ ग्रोथ — इसी स्मार्ट बिलिंग सॉफ्टवेयर की टीम से।',
    services: 'वेबसाइट  |  AI एजेंट  |  एंड्रॉइड ऐप  |  कस्टम ERP  |  SEO और गूगल ऐड्स',
    offer: 'मुफ़्त ग्रोथ ऑडिट पाएं: व्हाट्सएप +91 85110 83277  |  www.wixfox.com'
  },
  gu: {
    brand: 'વિક્સફોક્સ ડિજિટલ સોલ્યુશન્સ',
    headline:
      'હાઈ-કન્વર્ટિંગ વેબસાઇટ, AI ડેવલપમેન્ટ અને ડિજિટલ માર્કેટિંગથી ઝડપી વૃદ્ધિ — આ જ સ્માર્ટ બિલિંગ સોફ્ટવેરની ટીમ તરફથી.',
    services: 'વેબસાઇટ  |  AI એજન્ટ  |  એન્ડ્રોઇડ એપ  |  કસ્ટમ ERP  |  SEO અને ગૂગલ એડ્સ',
    offer: 'મફત ગ્રોથ ઓડિટ મેળવો: વોટ્સએપ +91 85110 83277  |  www.wixfox.com'
  }
};

/** Single-line pitch (compact PDF footers / toasts). */
export function getWixfoxPitchLine(lang: BrandPitchLang = 'en'): string {
  const p = WIXFOX_PITCH[lang];
  return `${p.headline} ${p.offer}`;
}

/** Multi-line block (WhatsApp / share messages). */
export function getWixfoxPitchBlock(lang: BrandPitchLang = 'en'): string {
  const p = WIXFOX_PITCH[lang];
  return `${p.headline}\n${p.services}\n${p.offer}`;
}

/** WhatsApp click-to-chat link pre-filled with a lead message. */
export function getWixfoxWhatsAppLink(lang: BrandPitchLang = 'en'): string {
  const messages: Record<BrandPitchLang, string> = {
    en: 'Hi WixFox! I saw your branding on my GST bill. I want a free growth audit for my business.',
    hi: 'नमस्ते विक्सफॉक्स! मैंने मेरे GST बिल पर आपकी ब्रांडिंग देखी। मुझे अपने बिज़नेस के लिए मुफ़्त ग्रोथ ऑडिट चाहिए।',
    gu: 'નમસ્તે વિક્સફોક્સ! મેં મારા GST બિલ પર તમારી બ્રાન્ડિંગ જોઈ. મને મારા બિઝનેસ માટે મફત ગ્રોથ ઓડિટ જોઈએ છે.'
  };
  return `https://wa.me/${WIXFOX_BRAND.phoneRaw}?text=${encodeURIComponent(messages[lang])}`;
}
