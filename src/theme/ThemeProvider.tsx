import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Theme } from '@react-navigation/native';
import { createNavigationTheme, getThemeColors, ThemeColors, ThemeMode } from './appTheme';

type AppThemeContextValue = {
  mode: ThemeMode;
  themeColors: ThemeColors;
  navigationTheme: Theme;
  isDarkMode: boolean;
  isReady: boolean;
  toggleTheme: () => void;
  setThemeMode: (mode: ThemeMode) => void;
  statusBarStyle: 'dark-content' | 'light-content';
};

const THEME_STORAGE_KEY = '@app_theme_mode';

const AppThemeContext = createContext<AppThemeContextValue | undefined>(undefined);

export const AppThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<ThemeMode>('light');
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const loadStoredMode = async () => {
      try {
        const savedMode = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (savedMode === 'light' || savedMode === 'dark') {
          setMode(savedMode);
        }
      } catch (error) {
        console.warn('Failed to load stored theme mode:', error);
      } finally {
        setIsReady(true);
      }
    };

    loadStoredMode();
  }, []);

  const setThemeMode = useCallback((nextMode: ThemeMode) => {
    setMode(nextMode);
    AsyncStorage.setItem(THEME_STORAGE_KEY, nextMode).catch(error => {
      console.warn('Failed to persist theme mode:', error);
    });
  }, []);

  const toggleTheme = useCallback(() => {
    const nextMode: ThemeMode = mode === 'dark' ? 'light' : 'dark';
    setThemeMode(nextMode);
  }, [mode, setThemeMode]);

  const themeColors = useMemo(() => getThemeColors(mode), [mode]);
  const navigationTheme = useMemo(() => createNavigationTheme(themeColors), [themeColors]);

  const value = useMemo<AppThemeContextValue>(() => ({
    mode,
    themeColors,
    navigationTheme,
    isDarkMode: mode === 'dark',
    isReady,
    toggleTheme,
    setThemeMode,
    statusBarStyle: mode === 'dark' ? 'light-content' : 'dark-content',
  }), [isReady, mode, navigationTheme, setThemeMode, themeColors, toggleTheme]);

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
};

export const useAppTheme = (): AppThemeContextValue => {
  const context = useContext(AppThemeContext);
  if (!context) {
    throw new Error('useAppTheme must be used within AppThemeProvider');
  }
  return context;
};
