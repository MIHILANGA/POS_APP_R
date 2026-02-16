/**
 * Location Service Test Component
 * Use this component to test location functionality on different devices
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { simpleLocationService } from '../services/SimpleLocationService';
import { LocationButton } from '../components/LocationButton';
import { formatSriLankanTimeShort } from '../utils/dateUtils';

export const LocationTestScreen: React.FC = () => {
  const [testResults, setTestResults] = useState<string[]>([]);
  const [isTestRunning, setIsTestRunning] = useState(false);

  const addTestResult = (result: string) => {
    setTestResults(prev => [`${formatSriLankanTimeShort(new Date())}: ${result}`, ...prev]);
  };

  const testLocationPermissions = async () => {
    addTestResult('Testing location permissions...');
    try {
      const hasPermission = await simpleLocationService.requestLocationPermission();
      addTestResult(`Permission result: ${hasPermission ? 'GRANTED' : 'DENIED'}`);
    } catch (error) {
      addTestResult(`Permission error: ${error}`);
    }
  };

  const testLocationService = async () => {
    setIsTestRunning(true);
    addTestResult('Starting full location service test...');
    
    try {
      const result = await simpleLocationService.getCurrentLocation();
      
      if (result.success && result.coords) {
        addTestResult(`SUCCESS: Lat ${result.coords.latitude.toFixed(6)}, Lng ${result.coords.longitude.toFixed(6)}`);
        addTestResult(`Accuracy: ${result.coords.accuracy ? `±${result.coords.accuracy}m` : 'Unknown'}`);
        addTestResult(`Maps URL: ${result.googleMapsUrl}`);
      } else {
        addTestResult(`FAILED: ${result.error}`);
      }
    } catch (error) {
      addTestResult(`ERROR: ${error}`);
    }
    
    setIsTestRunning(false);
  };

  const testLocationAvailability = async () => {
    addTestResult('Checking location availability...');
    try {
      const isAvailable = await simpleLocationService.isLocationAvailable();
      addTestResult(`Location available: ${isAvailable ? 'YES' : 'NO'}`);
    } catch (error) {
      addTestResult(`Availability check error: ${error}`);
    }
  };

  const clearResults = () => {
    setTestResults([]);
    addTestResult('Test results cleared');
  };

  const runAllTests = async () => {
    clearResults();
    await testLocationPermissions();
    await testLocationAvailability();
    await testLocationService();
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.title}>Location Service Test</Text>
      
      <View style={styles.buttonContainer}>
        <TouchableOpacity style={styles.testButton} onPress={testLocationPermissions}>
          <Text style={styles.buttonText}>Test Permissions</Text>
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.testButton} onPress={testLocationAvailability}>
          <Text style={styles.buttonText}>Test Availability</Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={[styles.testButton, isTestRunning && styles.disabledButton]} 
          onPress={testLocationService}
          disabled={isTestRunning}
        >
          <Text style={styles.buttonText}>
            {isTestRunning ? 'Testing...' : 'Test Location Service'}
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.testButton} onPress={runAllTests}>
          <Text style={styles.buttonText}>Run All Tests</Text>
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.clearButton} onPress={clearResults}>
          <Text style={styles.buttonText}>Clear Results</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionTitle}>Location Button Component Test:</Text>
      <LocationButton
        onLocationCaptured={(googleMapsUrl, latitude, longitude) => {
          addTestResult(`LocationButton SUCCESS: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
          addTestResult(`Google Maps URL: ${googleMapsUrl}`);
        }}
        style={styles.locationButtonTest}
      />

      <Text style={styles.sectionTitle}>Test Results:</Text>
      <View style={styles.resultsContainer}>
        {testResults.map((result, index) => (
          <Text key={index} style={styles.resultText}>{result}</Text>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 20,
    color: '#333',
  },
  buttonContainer: {
    marginBottom: 20,
  },
  testButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  clearButton: {
    backgroundColor: '#e74c3c',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  disabledButton: {
    backgroundColor: '#ccc',
  },
  buttonText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginVertical: 15,
    color: '#333',
  },
  locationButtonTest: {
    marginBottom: 20,
  },
  resultsContainer: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 15,
    minHeight: 200,
  },
  resultText: {
    fontSize: 14,
    marginBottom: 5,
    fontFamily: 'monospace',
    color: '#333',
  },
});

export default LocationTestScreen;