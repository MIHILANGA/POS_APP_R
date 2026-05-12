import { DefaultTheme, Theme } from '@react-navigation/native';
import { Platform } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export type ThemeColors = {
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  primary: string;
  primaryStrong: string;
  secondary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  text: string;
  textMuted: string;
  textSoft: string;
  border: string;
  borderStrong: string;
  shadow: string;
  overlay: string;
  overlaySoft: string;
};

export const lightColors: ThemeColors = {
  background: '#F7F5F8',
  surface: '#FFFFFF',
  surfaceMuted: '#FAF9FB',
  surfaceElevated: '#F3EEF2',
  primary: '#875A7B',
  primaryStrong: '#6E4B62',
  secondary: '#7C7BAD',
  accent: '#A04E8B',
  success: '#4F9D69',
  warning: '#D69E2E',
  danger: '#C0394A',
  text: '#2F2F2F',
  textMuted: '#6B7280',
  textSoft: '#9CA3AF',
  border: '#E3DCE1',
  borderStrong: '#D0C6CC',
  shadow: '#000000',
  overlay: 'rgba(32, 18, 28, 0.55)',
  overlaySoft: 'rgba(32, 18, 28, 0.08)',
};

export const darkColors: ThemeColors = {
  background: '#1A1520',
  surface: '#241D2B',
  surfaceMuted: '#2D2435',
  surfaceElevated: '#352B3F',
  primary: '#C39AB8',
  primaryStrong: '#A97A9B',
  secondary: '#B0A2D1',
  accent: '#D9A4CB',
  success: '#7EC59A',
  warning: '#E2C07D',
  danger: '#E18A99',
  text: '#F5EEF3',
  textMuted: '#CDBDC7',
  textSoft: '#A893A2',
  border: '#4A3E55',
  borderStrong: '#5B4A67',
  shadow: '#000000',
  overlay: 'rgba(4, 2, 8, 0.72)',
  overlaySoft: 'rgba(10, 6, 14, 0.35)',
};

export const getThemeColors = (mode: ThemeMode): ThemeColors => (
  mode === 'dark' ? darkColors : lightColors
);

export const appColors = lightColors;

export const appSpacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 40,
};

export const appRadii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  round: 999,
};

export const appTypography = {
  title: 32,
  heading: 24,
  section: 18,
  body: 16,
  label: 13,
  caption: 12,
};

export const appShadows = {
  card: Platform.select({
    ios: {
      shadowColor: appColors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.08,
      shadowRadius: 18,
    },
    android: {
      elevation: 4,
    },
    default: {},
  }),
  elevated: Platform.select({
    ios: {
      shadowColor: appColors.shadow,
      shadowOffset: { width: 0, height: 16 },
      shadowOpacity: 0.12,
      shadowRadius: 28,
    },
    android: {
      elevation: 10,
    },
    default: {},
  }),
};

export const createNavigationTheme = (colors: ThemeColors): Theme => ({
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    notification: colors.accent,
  },
});

export const navigationTheme: Theme = createNavigationTheme(appColors);

export const appTheme = {
  colors: appColors,
  spacing: appSpacing,
  radii: appRadii,
  typography: appTypography,
  shadows: appShadows,
};

export type AppTheme = typeof appTheme;
