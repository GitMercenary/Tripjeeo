// THE one place for brand. Brand name/logo are not decided yet (Sadik, due ~8-Nov-2026).
// Swap these values; nothing else in the app hard-codes the name, colours or logo.
// Colours are from the approved mockups (forest + sand palette).
export const brand = {
  name: 'Dandeli Booking', // working name only
  shortName: 'Dandeli', // PWA home-screen label
  tagline: 'Stay by the Kali. Book in a minute.',
  region: 'Dandeli, Karnataka',
  logo: '/brand/logo.svg', // replace file, keep path
  icon: '/brand/icon.svg',
  whatsappNumber: '', // guest-facing WhatsApp (E.164, digits only), from Sadik
  colors: {
    bg: '#f7f5f0',
    ink: '#1c1f1a',
    mute: '#6b6f66',
    line: '#e3e0d8',
    primary: '#1f3b2d', // forest
    accent: '#2f6b4f', // leaf
    surface: '#efe9dd', // sand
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
