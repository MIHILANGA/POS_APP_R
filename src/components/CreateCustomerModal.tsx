import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { Customer } from '../services/CustomerService';
import { ArrowLeftIcon } from './common/SvgIcons';

interface CreateCustomerModalProps {
  visible: boolean;
  onClose: () => void;
  onCustomerCreated: (customer: Omit<Customer, 'id'>) => void;
}

const CreateCustomerModal = ({ visible, onClose, onCustomerCreated }: CreateCustomerModalProps) => {
  const [name, setName] = useState('');
  const [street, setStreet] = useState('');
  const [street2, setStreet2] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);

  // Load session route from AsyncStorage
  useEffect(() => {
    const loadSessionRoute = async () => {
      try {
        const routeId = await AsyncStorage.getItem('session_route_id');
        console.log('🏗️ CreateCustomerModal - Raw session_route_id from AsyncStorage:', routeId);

        if (routeId) {
          const parsedRouteId = parseInt(routeId, 10);
          console.log('🏗️ CreateCustomerModal - Parsed session route ID:', parsedRouteId);
          setSessionRouteId(parsedRouteId);
        } else {
          console.log('🏗️ CreateCustomerModal - No session route ID found');
          setSessionRouteId(null);
        }
      } catch (error) {
        console.error('❌ CreateCustomerModal - Error loading session route:', error);
        setSessionRouteId(null);
      }
    };

    if (visible) {
      loadSessionRoute();
    }
  }, [visible]);

  const handleSubmit = async () => {
    // Validate all required fields
    const requiredFields = [
      { value: name.trim(), name: 'Customer name' },
      { value: street.trim(), name: 'Street' },
      { value: street2.trim(), name: 'Street 2' },
      { value: city.trim(), name: 'City' },
      { value: phone.trim(), name: 'Phone' },
    ];

    const missingFields = requiredFields.filter(field => !field.value).map(field => field.name);

    if (missingFields.length > 0) {
      Alert.alert(
        'Required Fields Missing',
        `Please fill in the following required fields:\n\n• ${missingFields.join('\n• ')}`
      );
      return;
    }

    // Prevent double submission
    if (loading) {
      console.log('🚫 CreateCustomerModal - Already submitting, ignoring duplicate request');
      return;
    }

    setLoading(true);
    console.log('🏗️ CreateCustomerModal - Starting customer creation process...');
    
    try {
      const newCustomer: Omit<Customer, 'id'> = {
        name: name.trim(),
        street: street.trim(),
        street2: street2.trim(),
        city: city.trim(),
        phone: phone.trim(),
        email: email.trim(),
        customer_rank: 1,
        route_id: sessionRouteId || undefined, // Assign current user's route_id, or undefined if no route
        // Note: is_offline_created and sync_status will be set by CustomerService.createCustomer
        // based on network connectivity
      };

      console.log('🏗️ CreateCustomerModal - Creating customer with data:', {
        name: newCustomer.name,
        route_id: sessionRouteId || 'no route assigned',
        hasPhone: !!newCustomer.phone,
        hasEmail: !!newCustomer.email,
        hasStreet: !!newCustomer.street,
      });

      // Call the parent callback and wait for it to complete
      await onCustomerCreated(newCustomer);
      
      console.log('✅ CreateCustomerModal - Customer creation completed successfully');
      
      // Only close modal if creation was successful
      handleClose(); // Reset form and close modal
      
    } catch (error) {
      console.error('❌ CreateCustomerModal - Error creating customer:', error);
      
      // Show specific error message based on error type
      let errorMessage = 'Failed to create customer';
      if (error instanceof Error) {
        errorMessage = error.message;
      }
      
      Alert.alert(
        'Customer Creation Failed', 
        errorMessage + '\n\nPlease check your internet connection and try again.',
        [
          {
            text: 'OK',
            onPress: () => {
              // Don't close modal on error so user can retry
              console.log('🔄 CreateCustomerModal - User can retry customer creation');
            }
          }
        ]
      );
    } finally {
      setLoading(false);
      console.log('🔓 CreateCustomerModal - Loading state cleared');
    }
  };

  const resetForm = () => {
    setName('');
    setStreet('');
    setStreet2('');
    setCity('');
    setPhone('');
    setEmail('');
  };

  const handleClose = () => {
    resetForm();
    setSessionRouteId(null); // Reset route when modal closes
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <ArrowLeftIcon />
            </TouchableOpacity>
            <Text style={styles.title}>Create Customer</Text>
            <TouchableOpacity
              style={[
                styles.saveButton,
                loading && styles.saveButtonDisabled,
              ]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Icon name="check" size={16} color="#fff" />
                  <Text style={styles.saveButtonText}>Save</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.form} showsVerticalScrollIndicator={false}>
            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="person" size={16} color="#666" />
                <Text style={styles.label}>Name *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="Customer name"
                autoFocus
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-on" size={16} color="#666" />
                <Text style={styles.label}>Street *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={street}
                onChangeText={setStreet}
                placeholder="Street address"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-on" size={16} color="#666" />
                <Text style={styles.label}>Street 2 *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={street2}
                onChangeText={setStreet2}
                placeholder="Additional street address"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-city" size={16} color="#666" />
                <Text style={styles.label}>City *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={setCity}
                placeholder="City"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="phone" size={16} color="#666" />
                <Text style={styles.label}>Phone *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="Phone number"
                keyboardType="phone-pad"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="email" size={16} color="#666" />
                <Text style={styles.label}>Email</Text>
              </View>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="Email address"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            {sessionRouteId && (
              <View style={styles.infoGroup}>
                <View style={styles.labelContainer}>
                  <Icon name="route" size={16} color="#875A7B" />
                  <Text style={styles.infoLabel}>Route Assignment</Text>
                </View>
                <Text style={styles.infoText}>
                  This customer will be assigned to Route {sessionRouteId}
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 8,
    width: '90%',
    maxWidth: 500,
    maxHeight: '90%',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  closeButton: {
    padding: 8,
    borderRadius: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
  },
  saveButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 4,
    minWidth: 80,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '600',
    marginLeft: 4,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  form: {
    padding: 16,
  },
  inputGroup: {
    marginBottom: 16,
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  label: {
    fontSize: 14,
    color: '#666',
    marginLeft: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 4,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  infoGroup: {
    marginBottom: 16,
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 4,
    borderLeftWidth: 3,
    borderLeftColor: '#875A7B',
  },
  infoLabel: {
    fontSize: 14,
    color: '#875A7B',
    marginLeft: 4,
    fontWeight: '600',
  },
  infoText: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    fontStyle: 'italic',
  },
});

export default CreateCustomerModal;
