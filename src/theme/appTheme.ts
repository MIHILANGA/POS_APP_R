import { DefaultTheme, Theme } from '@react-navigation/native';
import { Platform } from 'react-native';
import { scale, verticalScale, moderateScale } from '../utils/responsive';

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
  // Premium touches
  cardGradient: [string, string];
  primaryGradient: [string, string];
};

export const lightColors: ThemeColors = {
  background: '#F5F4FA',
  surface: '#FFFFFF',
  surfaceMuted: '#FAF9FE',
  surfaceElevated: '#EFEBF7',
  primary: '#7E4A75',
  primaryStrong: '#5B2D56',
  secondary: '#6D28D9',
  accent: '#9333EA',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  text: '#14111B',
  textMuted: '#5E6472',
  textSoft: '#94A3B8',
  border: '#E6E1F0',
  borderStrong: '#D0C7E2',
  shadow: '#1E1B4B',
  overlay: 'rgba(20, 17, 27, 0.48)',
  overlaySoft: 'rgba(126, 74, 117, 0.06)',
  cardGradient: ['#FFFFFF', '#F7F5FC'],
  primaryGradient: ['#7E4A75', '#6D28D9'],
};

export const darkColors: ThemeColors = {
  background: '#0F0B15',
  surface: '#1A1621',
  surfaceMuted: '#221D2B',
  surfaceElevated: '#2B2436',
  primary: '#C39AB8',
  primaryStrong: '#A97A9B',
  secondary: '#B0A2D1',
  accent: '#D9A4CB',
  success: '#7EC59A',
  warning: '#E2C07D',
  danger: '#E18A99',
  text: '#F8FAFC',
  textMuted: '#94A3B8',
  textSoft: '#64748B',
  border: '#334155',
  borderStrong: '#475569',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.65)',
  overlaySoft: 'rgba(0, 0, 0, 0.25)',
  cardGradient: ['#1A1621', '#221D2B'],
  primaryGradient: ['#C39AB8', '#D9A4CB'],
};

export const getThemeColors = (mode: ThemeMode): ThemeColors => (
  mode === 'dark' ? darkColors : lightColors
);

export const appColors = lightColors;

export const appSpacing = {
  xxs: scale(4),
  xs: scale(8),
  sm: scale(12),
  md: scale(16),
  lg: scale(24),
  xl: scale(32),
  xxl: scale(40),
};

export const appRadii = {
  sm: scale(8),
  md: scale(12),
  lg: scale(16),
  xl: scale(24),
  round: 9999,
};

export const appTypography = {
  title: moderateScale(28),
  heading: moderateScale(22),
  section: moderateScale(18),
  body: moderateScale(15),
  label: moderateScale(13),
  caption: moderateScale(11),
};

export const appShadows = {
  soft: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  card: Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.06,
      shadowRadius: 16,
    },
    android: {
      elevation: 3,
    },
    default: {},
  }),
  elevated: Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.1,
      shadowRadius: 24,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
  premium: {
    shadowColor: '#875A7B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 8,
  },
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
