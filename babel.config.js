module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    ['@babel/plugin-proposal-decorators', { legacy: true }],
    ...(!process.env.NODE_ENV || process.env.NODE_ENV === 'production'
      ? ['transform-remove-console']
      : []),
  ],
};
