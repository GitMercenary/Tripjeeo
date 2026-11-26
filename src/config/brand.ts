// THE one place for brand. Brand name/logo are not decided yet (Sadik, due ~8-Nov-2026).
// Swap these values; nothing else in the app hard-codes the name, colours or logo.
// Colours are from the approved mockups (forest + sand palette).
export const brand = {
  name: 'Tripjeeo', // from the logo file Sadik shared (19-Nov). Confirm with Sadik before launch.
  shortName: 'Tripjeeo', // PWA home-screen label
  tagline: 'Stay by the Kali. Book in a minute.',
  region: 'Dandeli, Karnataka',
  logo: '/brand/tripjeeo-logo.webp', // full logo (home page), 480 px wide, ~26 KB
  mark: '/brand/tripjeeo-mark.webp', // picture part only (header), ~5 KB
  icon: '/brand/icon-192.png',
  whatsappNumber: '', // guest-facing WhatsApp (E.164, digits only), from Sadik
  rentalWhatsappNumber: '', // WhatsApp for rental vehicles (E.164 digits); falls back to whatsappNumber when empty. TODO: from Sadik
  email: '', // guest-facing contact email, from Sadik (footer, Contact page)
  instagram: '', // Instagram handle without @, from Sadik (footer); leave empty to hide
  facebook: '', // full Facebook page URL (footer); leave empty to hide
  youtube: '', // full YouTube channel URL (footer); leave empty to hide
  supportHours: 'Every day, 9 am to 9 pm', // TODO: confirm with Sadik (footer "Talk to us" box)
  legalName: '', // company name on receipts, from Sadik
  gstNumber: '', // GSTIN on receipts, from Sadik (leave empty if not registered)
  colors: {
    bg: '#f8faf6',
    ink: '#1c1f1a',
    mute: '#6b6f66',
    line: '#e3e0d8',
    primary: '#14532d', // logo green (dark)
    accent: '#1f7a3a', // logo green (leaf)
    surface: '#eef5ea', // light leaf
    ok: '#2f8a5b',
    warn: '#c98a1b',
    danger: '#c0452f',
  },
  radius: '14px',
} as const;

export type Brand = typeof brand;

/** CSS custom properties for the root layout. */
export function brandCssVars(): string {
  const c = brand.colors;
  return `:root{--bg:${c.bg};--ink:${c.ink};--mute:${c.mute};--line:${c.line};--primary:${c.primary};--accent:${c.accent};--surface:${c.surface};--ok:${c.ok};--warn:${c.warn};--danger:${c.danger};--radius:${brand.radius}}`;
}
