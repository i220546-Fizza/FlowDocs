/** The FlowDocs visual identity, shared by web, Android and iOS. */

export const palette = {
  olive900: '#2F3A22',
  olive600: '#556B2F',
  olive300: '#A9BC7F',
  beige100: '#F5F1E8',
  white: '#FFFFFF',
  charcoal900: '#22252A',
  charcoal800: '#2C3036',
  charcoal500: '#5F6570',
  red600: '#B42318',
  red300: '#F97066',
} as const;

export const themes = {
  light: {
    background: palette.beige100,
    surface: palette.white,
    text: palette.charcoal900,
    textMuted: palette.charcoal500,
    primary: palette.olive600,
    onPrimary: palette.white,
    sidebar: palette.olive900,
    onSidebar: palette.beige100,
    danger: palette.red600,
  },
  dark: {
    background: palette.charcoal900,
    surface: palette.charcoal800,
    text: palette.beige100,
    textMuted: '#B9BDC4',
    primary: palette.olive300,
    onPrimary: palette.charcoal900,
    sidebar: '#1B2113',
    onSidebar: palette.beige100,
    danger: palette.red300,
  },
} as const;

export type ThemeName = keyof typeof themes;
export type Theme = { [K in keyof (typeof themes)['light']]: string };

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16 } as const;
