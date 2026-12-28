// Where every request goes: Tulip's public WhatsApp and email (from tulip-winery.co.il, 22 Dec 2026).
// The page only opens a ready message. The customer sends it.
export const waLink = (text) => `https://wa.me/972559278316?text=${encodeURIComponent(text)}`;
export const mailLink = (text, subject = 'בקשה להצעה: מארזי שי לעסק') =>
  `mailto:tulip@tulip-winery.co.il?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;
