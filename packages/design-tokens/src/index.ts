/** The FlowDocs visual identity, shared by web, Android and iOS. */

export const palette = {
  olive: '#687A45',
  oliveDeep: '#2E3622',
  oliveNight: '#181C12',
  oliveSoft: '#B3C58B',
  terracotta: '#C87545',
  terracottaInk: '#94502A',
  terracottaSoft: '#DB9166',
  sea: '#438F91',
  seaInk: '#2C6668',
  seaSoft: '#6DBBBD',
  mustard: '#D6A84B',
  mustardInk: '#755710',
  mustardSoft: '#E0B75E',
  cream: '#F7F2E8',
  white: '#FFFFFF',
  charcoal: '#343A2F',
  charcoalMuted: '#575D50',
  night: '#1F231B',
  nightRaised: '#262B22',
  nightSubtle: '#2D3228',
  paper: '#F3EFE4',
  red600: '#B42318',
  red300: '#F97066',
} as const;

/**
 * White dominates; cream marks secondary sections. `accent`, `sea` and `mustard` are for fills and
 * marks. Text in those hues uses the matching `...Text` value, which is dark enough to read.
 */
export const themes = {
  light: {
    background: palette.white,
    surface: palette.white,
    subtle: palette.cream,
    text: palette.charcoal,
    textMuted: palette.charcoalMuted,
    primary: palette.olive,
    onPrimary: palette.white,
    accent: palette.terracotta,
    accentText: palette.terracottaInk,
    sea: palette.sea,
    seaText: palette.seaInk,
    mustard: palette.mustard,
    mustardText: palette.mustardInk,
    sidebar: palette.oliveDeep,
    onSidebar: palette.cream,
    danger: palette.red600,
  },
  dark: {
    background: palette.night,
    surface: palette.nightRaised,
    subtle: palette.nightSubtle,
    text: palette.paper,
    textMuted: '#BCC2B2',
    primary: palette.oliveSoft,
    onPrimary: palette.night,
    accent: palette.terracottaSoft,
    accentText: '#E8A37B',
    sea: palette.seaSoft,
    seaText: '#8DD0D2',
    mustard: palette.mustardSoft,
    mustardText: '#E8C471',
    sidebar: palette.oliveNight,
    onSidebar: palette.paper,
    danger: palette.red300,
  },
} as const;

export type ThemeName = keyof typeof themes;
export type Theme = { [K in keyof (typeof themes)['light']]: string };

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16 } as const;
