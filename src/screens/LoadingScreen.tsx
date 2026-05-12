import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { appColors, appRadii, appShadows, appSpacing, appTypography } from '../theme/appTheme';

const LoadingScreen = () => {
  return (
    <View style={styles.container}>
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />
      <Text style={styles.title}>Odoo POS</Text>
      <Text style={styles.subtitle}>Production retail operations</Text>
      <View style={styles.loaderShell}>
        <ActivityIndicator style={styles.loader} size="large" color={appColors.primary} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: appColors.background,
    padding: appSpacing.xl,
  },
  title: {
    fontSize: appTypography.title,
    fontWeight: '800',
    color: appColors.text,
    marginBottom: appSpacing.xs,
    letterSpacing: 0.3,
  },
  subtitle: {
    fontSize: appTypography.body,
    color: appColors.textMuted,
    marginBottom: appSpacing.lg,
    fontWeight: '500',
  },
  loaderShell: {
    backgroundColor: appColors.surface,
    borderRadius: appRadii.xl,
    paddingVertical: appSpacing.lg,
    paddingHorizontal: appSpacing.xl,
    borderWidth: 1,
    borderColor: appColors.border,
    ...appShadows.card,
  },
  loader: {
    marginTop: appSpacing.xs,
  },
  glowTop: {
    position: 'absolute',
    top: -100,
    right: -80,
    width: 220,
    height: 220,
    borderRadius: 220,
    backgroundColor: 'rgba(37, 99, 235, 0.08)',
  },
  glowBottom: {
    position: 'absolute',
    bottom: -120,
    left: -90,
    width: 240,
    height: 240,
    borderRadius: 240,
    backgroundColor: 'rgba(15, 118, 110, 0.08)',
  },
});

export default LoadingScreen;

