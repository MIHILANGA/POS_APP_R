import { Dimensions, PixelRatio } from 'react-native';

const { width, height } = Dimensions.get('window');

// Guideline sizes are based on standard ~5" screen mobile device
const guidelineBaseWidth = 375;
const guidelineBaseHeight = 812;

/**
 * Scales the provided size based on the screen width.
 * Best for: padding, margin, width, left, right, fontSize.
 */
export const scale = (size: number) => (width / guidelineBaseWidth) * size;

/**
 * Scales the provided size based on the screen height.
 * Best for: height, top, bottom, marginVertical, paddingVertical.
 */
export const verticalScale = (size: number) => (height / guidelineBaseHeight) * size;

/**
 * Sometimes you don't want to scale everything linearly.
 * moderateScale allows you to control the Resize Factor (default 0.5).
 */
export const moderateScale = (size: number, factor = 0.5) => size + (scale(size) - size) * factor;

/**
 * Useful for handling font scaling more precisely.
 */
export const moderateVerticalScale = (size: number, factor = 0.5) => size + (verticalScale(size) - size) * factor;

export { width, height };
