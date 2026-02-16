import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import { CustomerPaymentService } from '../services/CustomerPaymentService';
import { PaymentMethodService } from '../services/PaymentMethodService';
import { Customer } from '../services/CustomerService';
import PaymentMethod from '../database/models/PaymentMethod';
import CustomerListModal from '../components/CustomerListModal';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface CreatePaymentScreenProps {
  navigation: any;
}

export const CreatePaymentScreen: React.FC<CreatePaymentScreenProps> = ({ navigation }) => {
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    loadPaymentMethods();
  }, []);

  const loadPaymentMethods = async () => {
    try {
      const sessionId = await AsyncStorage.getItem('session_id');
      if (!sessionId) {
        throw new Error('No session found');
      }

      const methods = await PaymentMethodService.getActivePaymentMethods(parseInt(sessionId, 10));
      setPaymentMethods(methods);
      if (methods.length > 0) {
        setSelectedPaymentMethod(methods[0]);
      }
    } catch (error) {
      console.error('Error loading payment methods:', error);
      Alert.alert('Error', 'Failed to load payment methods');
    }
  };

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
  };

  const validateForm = (): boolean => {
    if (!selectedCustomer) {
      Alert.alert('Error', 'Please select a customer');
      return false;
    }

    if (!selectedPaymentMethod) {
      Alert.alert('Error', 'Please select a payment method');
      return false;
    }

    const amountNum = parseFloat(amount);
    if (!amount || isNaN(amountNum) || amountNum <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return false;
    }

    return true;
  };

  const handleCreatePayment = async () => {
    if (!validateForm()) {
      return;
    }

    setIsLoading(true);
    try {
      const payment = await CustomerPaymentService.createPayment({
        customerId: selectedCustomer!.id,
        customerName: selectedCustomer!.name,
        amount: parseFloat(amount),
        paymentMethodId: selectedPaymentMethod!.odooId,
        paymentMethodName: selectedPaymentMethod!.name,
        description: description.trim(),
      });

      Alert.alert(
        'Success',
        `Payment ${payment.reference} created successfully!`,
        [
          {
            text: 'View Payment',
            onPress: () => navigation.navigate('PaymentValidation', { paymentId: payment.id }),
          },
          {
            text: 'Create Another',
            onPress: () => {
              // Reset form
              setSelectedCustomer(null);
              setAmount('');
              setDescription('');
            },
          },
          {
            text: 'Go to List',
            onPress: () => navigation.navigate('PaymentList'),
            style: 'default',
          },
        ]
      );
    } catch (error) {
      console.error('Error creating payment:', error);
      Alert.alert('Error', 'Failed to create payment. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView}>
        <View style={styles.header}>
          <Text style={styles.title}>Create Payment</Text>
        </View>

        <View style={styles.form}>
          {/* Customer Selection */}
          <View style={styles.section}>
            <Text style={styles.label}>Customer *</Text>
            <TouchableOpacity
              style={[styles.selector, !selectedCustomer && styles.selectorEmpty]}
              onPress={() => setShowCustomerModal(true)}
            >
              <Text style={[styles.selectorText, !selectedCustomer && styles.selectorTextEmpty]}>
                {selectedCustomer ? selectedCustomer.name : 'Select Customer'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Payment Method Selection */}
          <View style={styles.section}>
            <Text style={styles.label}>Payment Method *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.paymentMethodsContainer}>
              {paymentMethods.map((method) => (
                <TouchableOpacity
                  key={method.id}
                  style={[
                    styles.paymentMethodButton,
                    selectedPaymentMethod?.id === method.id && styles.paymentMethodButtonSelected,
                  ]}
                  onPress={() => setSelectedPaymentMethod(method)}
                >
                  <Text
                    style={[
                      styles.paymentMethodText,
                      selectedPaymentMethod?.id === method.id && styles.paymentMethodTextSelected,
                    ]}
                  >
                    {method.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Amount Input */}
          <View style={styles.section}>
            <Text style={styles.label}>Amount *</Text>
            <TextInput
              style={styles.input}
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="next"
            />
          </View>

          {/* Description Input */}
          <View style={styles.section}>
            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              placeholder="Optional description..."
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          </View>

          {/* Summary */}
          {selectedCustomer && selectedPaymentMethod && amount && (
            <View style={styles.summary}>
              <Text style={styles.summaryTitle}>Payment Summary</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Customer:</Text>
                <Text style={styles.summaryValue}>{selectedCustomer.name}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Amount:</Text>
                <Text style={styles.summaryValue}>LKR {parseFloat(amount || '0').toFixed(2)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Payment Method:</Text>
                <Text style={styles.summaryValue}>{selectedPaymentMethod.name}</Text>
              </View>
              {description.trim() && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Description:</Text>
                  <Text style={styles.summaryValue}>{description.trim()}</Text>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Action Buttons */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.button, styles.cancelButton]}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.cancelButtonText}>Cancel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.createButton, isLoading && styles.buttonDisabled]}
          onPress={handleCreatePayment}
          disabled={isLoading}
        >
          <Text style={styles.createButtonText}>
            {isLoading ? 'Creating...' : 'Create Payment'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Customer Selection Modal */}
      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={handleCustomerSelect}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollView: {
    flex: 1,
  },
  header: {
    backgroundColor: '#875A7B',
    padding: 20,
    paddingTop: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
  },
  form: {
    padding: 20,
  },
  section: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  selector: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 15,
    minHeight: 50,
    justifyContent: 'center',
  },
  selectorEmpty: {
    borderColor: '#ccc',
    backgroundColor: '#f9f9f9',
  },
  selectorText: {
    fontSize: 16,
    color: '#333',
  },
  selectorTextEmpty: {
    color: '#999',
  },
  paymentMethodsContainer: {
    maxHeight: 60,
  },
  paymentMethodButton: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    marginRight: 10,
    minWidth: 100,
    alignItems: 'center',
  },
  paymentMethodButtonSelected: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  paymentMethodText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  paymentMethodTextSelected: {
    color: 'white',
  },
  input: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 15,
    fontSize: 16,
    color: '#333',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  summary: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 15,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
    flex: 2,
    textAlign: 'right',
  },
  actions: {
    flexDirection: 'row',
    padding: 20,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  button: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    marginHorizontal: 5,
  },
  cancelButton: {
    backgroundColor: '#f5f5f5',
    borderWidth: 1,
    borderColor: '#ddd',
  },
  cancelButtonText: {
    fontSize: 16,
    color: '#666',
    fontWeight: '500',
  },
  createButton: {
    backgroundColor: '#875A7B',
  },
  createButtonText: {
    fontSize: 16,
    color: 'white',
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
