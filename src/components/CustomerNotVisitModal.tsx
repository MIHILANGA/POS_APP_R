import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { Customer } from '../services/CustomerService';
import NotVisitReasonsService, { NotVisitingReason } from '../services/NotVisitReasonsService';
import CustomerListModal from './CustomerListModal';

interface CustomerNotVisitModalProps {
  visible: boolean;
  onClose: () => void;
  customers: Customer[];
}

const CustomerNotVisitModal: React.FC<CustomerNotVisitModalProps> = ({
  visible,
  onClose,
  customers,
}) => {
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [selectedReasonId, setSelectedReasonId] = useState<number | null>(null);
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [reasons, setReasons] = useState<NotVisitingReason[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showCustomerListModal, setShowCustomerListModal] = useState(false);

  useEffect(() => {
    if (visible) {
      loadReasons();
      setSelectedCustomer(null);
      setSelectedReasonId(null);
      setAdditionalDetails('');
    }
  }, [visible]);

  const loadReasons = async () => {
    setLoading(true);
    try {
      console.log('🔍 Loading not visit reasons...');
      const notVisitReasons = await NotVisitReasonsService.getNotVisitingReasons();
      console.log('✅ Loaded not visit reasons:', notVisitReasons);
      setReasons(notVisitReasons);
    } catch (error) {
      console.error('❌ Error loading not visit reasons:', error);
      Alert.alert('Error', 'Failed to load not visit reasons. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!selectedCustomer) {
      Alert.alert('Validation Error', 'Please select a customer.');
      return;
    }

    if (!selectedReasonId) {
      Alert.alert('Validation Error', 'Please select a reason.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await NotVisitReasonsService.submitCustomerNotVisitReason({
        customer_id: selectedCustomer.id,
        reason_id: selectedReasonId,
        additional_details: additionalDetails.trim() || undefined,
      });

      if (result.success) {
        const title = result.isOffline ? 'Saved Offline' : 'Success';
        const message = result.isOffline 
          ? 'No internet connection. The not visit reason has been saved locally and will be synced when connection is restored.'
          : 'Customer not visit reason has been recorded successfully.';
        
        Alert.alert(
          title,
          message,
          [
            {
              text: 'OK',
              onPress: () => {
                onClose();
              },
            },
          ]
        );
      } else {
        Alert.alert(
          'Error', 
          result.message || 'Failed to record not visit reason. Please try again.'
        );
      }
    } catch (error) {
      console.error('Error submitting not visit reason:', error);
      Alert.alert('Error', 'An unexpected error occurred. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedReason = reasons.find(r => r.id === selectedReasonId);

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerListModal(false);
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.modalTitle}>Customer Not Visit Reason</Text>
            <Text style={styles.modalSubtitle}>
              Record why a customer was not visited today
            </Text>

            {loading ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color="#875A7B" />
                <Text style={styles.loadingText}>Loading reasons...</Text>
              </View>
            ) : (
              <>
                <View style={styles.fieldContainer}>
                  <Text style={styles.fieldLabel}>Customer *</Text>
                  <TouchableOpacity
                    style={[
                      styles.customerSelectionButton,
                      selectedCustomer && styles.customerSelectionButtonSelected
                    ]}
                    onPress={() => setShowCustomerListModal(true)}
                  >
                    <View style={styles.customerSelectionContent}>
                      {selectedCustomer ? (
                        <View style={styles.selectedCustomerInfo}>
                          <Text style={styles.selectedCustomerName}>
                            {selectedCustomer.name}
                          </Text>
                          {selectedCustomer.city && (
                            <Text style={styles.selectedCustomerDetails}>
                              {selectedCustomer.city}
                            </Text>
                          )}
                          {selectedCustomer.route_name && (
                            <Text style={styles.selectedCustomerDetails}>
                              Route: {selectedCustomer.route_name}
                            </Text>
                          )}
                        </View>
                      ) : (
                        <Text style={styles.customerSelectionPlaceholder}>
                          Select a customer...
                        </Text>
                      )}
                      <Text style={styles.customerSelectionArrow}>›</Text>
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Reason Selection */}
                <View style={styles.fieldContainer}>
                  <Text style={styles.fieldLabel}>Reason *</Text>
                  <View style={styles.pickerContainer}>
                    <Picker
                      selectedValue={selectedReasonId}
                      onValueChange={(value) => setSelectedReasonId(value)}
                      style={styles.picker}
                    >
                      <Picker.Item label="Select a reason..." value={null} />
                      {reasons.map((reason) => (
                        <Picker.Item
                          key={reason.id}
                          label={reason.name}
                          value={reason.id}
                        />
                      ))}
                    </Picker>
                  </View>
                </View>

                <View style={styles.fieldContainer}>
                  <Text style={styles.fieldLabel}>Additional Details (Optional)</Text>
                  <TextInput
                    style={styles.textArea}
                    value={additionalDetails}
                    onChangeText={setAdditionalDetails}
                    placeholder="Enter any additional details or notes..."
                    multiline={true}
                    numberOfLines={4}
                    textAlignVertical="top"
                  />
                </View>

                <TouchableOpacity
                  style={[
                    styles.submitButton,
                    (!selectedCustomer || !selectedReasonId || submitting) && styles.submitButtonDisabled
                  ]}
                  onPress={handleSubmit}
                  disabled={!selectedCustomer || !selectedReasonId || submitting}
                >
                  {submitting ? (
                    <View style={styles.submitButtonContent}>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text style={styles.submitButtonText}>Recording...</Text>
                    </View>
                  ) : (
                    <Text style={styles.submitButtonText}>Record Not Visit Reason</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </ScrollView>

          <TouchableOpacity style={styles.closeButton} onPress={onClose}>
            <Text style={styles.closeButtonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>

      <CustomerListModal
        visible={showCustomerListModal}
        onClose={() => setShowCustomerListModal(false)}
        onSelectCustomer={handleCustomerSelect}
        skipUnpaidOrderCheck={true}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 20,
    width: '90%',
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#875A7B',
    textAlign: 'center',
    marginBottom: 8,
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 20,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  loadingText: {
    marginTop: 12,
    color: '#6B7280',
    fontSize: 14,
  },
  fieldContainer: {
    marginBottom: 20,
  },
  fieldLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 8,
  },
  pickerContainer: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    backgroundColor: '#f9f9f9',
  },
  picker: {
    height: 50,
  },
  selectedInfo: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 4,
    fontStyle: 'italic',
  },
  textArea: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#f9f9f9',
    fontSize: 14,
    minHeight: 80,
  },
  submitButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  submitButtonDisabled: {
    backgroundColor: '#D0C6CC',
  },
  submitButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  closeButton: {
    padding: 15,
    alignItems: 'center',
    marginTop: 10,
  },
  closeButtonText: {
    color: '#6B7280',
    fontSize: 16,
  },
  customerSelectionButton: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    backgroundColor: '#f9f9f9',
    padding: 12,
    minHeight: 50,
  },
  customerSelectionButtonSelected: {
    borderColor: '#875A7B',
    backgroundColor: '#fff',
  },
  customerSelectionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  customerSelectionPlaceholder: {
    fontSize: 16,
    color: '#9CA3AF',
  },
  customerSelectionArrow: {
    fontSize: 20,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  selectedCustomerInfo: {
    flex: 1,
  },
  selectedCustomerName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 2,
  },
  selectedCustomerDetails: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 1,
  },
});

export default CustomerNotVisitModal;


