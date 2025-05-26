import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Image } from 'react-native';

const LoadingScreen = () => {
  return (
    <View style={styles.container}>
      {/* <Image 
        source={require('./assets/odoo_logo.png')} 
        style={styles.logo}
      /> */}
      <Text style={styles.title}>Odoo POS</Text>
      <Text style={styles.subtitle}>By Cygnus One</Text>
      <ActivityIndicator 
        style={styles.loader} 
        size="large" 
        color="#C77BAD" 
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'white',
  },
  logo: {
    width: 100,
    height: 100,
    marginBottom: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#C77BAD',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 16,
    color: '#666666',
    marginBottom: 20,
  },
  loader: {
    marginTop: 20,
  },
});

export default LoadingScreen;

