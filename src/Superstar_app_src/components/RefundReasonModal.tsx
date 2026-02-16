import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { CloseIcon } from './common/SvgIcons';

export type RefundReason = 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage';

interface RefundReasonModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (reason: RefundReason) => void;
  refundType: 'item' | 'cash';
  productName?: string; // Optional: Show which product is being refunded
  productImage?: string; // Optional: Show product image
}

const REFUND_REASONS: Array<{value: RefundReason, label: string, description: string}> = [
  {
    value: 'expired',
    label: 'Expired',
    description: 'Product has passed its expiration date'
  },
  {
    value: 'factory_damage',
    label: 'Factory Damage',
    description: 'Product was damaged during manufacturing'
  },
  {
    value: 'finished_good',
    label: 'Finished Good',
    description: 'Product is a finished good return'
  },
  {
    value: 'transport_damage',
    label: 'Transport Damage',
    description: 'Product was damaged during transportation'
  },
];

const RefundReasonModal: React.FC<RefundReasonModalProps> = ({
  visible,
  onClose,
  onConfirm,
  refundType,
  productName,
  productImage,
}) => {
  const [selectedReason, setSelectedReason] = useState<RefundReason | null>(null);

  const handleConfirm = () => {
    if (!selectedReason) {
      Alert.alert('Select Reason', 'Please select a refund reason before continuing.');
      return;
    }
    onConfirm(selectedReason);
    setSelectedReason(null); // Reset for next use
  };

  const handleClose = () => {
    setSelectedReason(null);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>
              {refundType === 'cash' ? 'Cash Refund' : 'Item Refund'} - Select Reason
            </Text>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <CloseIcon width={24} height={24} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            {productName && (
              <View style={styles.productInfo}>
                <Text style={styles.productInfoLabel}>Refunding Product:</Text>
                <Text style={styles.productInfoName}>{productName}</Text>
              </View>
            )}
            
            <Text style={styles.instruction}>
              Please select the reason for this refund:
            </Text>

            {REFUND_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.value}
                style={[
                  styles.reasonOption,
                  selectedReason === reason.value && styles.reasonOptionSelected,
                ]}
                onPress={() => setSelectedReason(reason.value)}
              >
                <View style={styles.radioContainer}>
                  <View style={[
                    styles.radioOuter,
                    selectedReason === reason.value && styles.radioOuterSelected
                  ]}>
                    {selectedReason === reason.value && (
                      <View style={styles.radioInner} />
                    )}
                  </View>
                  <View style={styles.reasonText}>
                    <Text style={[
                      styles.reasonLabel,
                      selectedReason === reason.value && styles.reasonLabelSelected
                    ]}>
                      {reason.label}
                    </Text>
                    <Text style={styles.reasonDescription}>
                      {reason.description}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Actions */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.button, styles.cancelButton]}
              onPress={handleClose}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.button,
                styles.confirmButton,
                !selectedReason && styles.confirmButtonDisabled
              ]}
              onPress={handleConfirm}
              disabled={!selectedReason}
            >
              <Text style={styles.confirmButtonText}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: '85%',
    maxHeight: '70%',
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#875A7B',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    flex: 1,
  },
  closeButton: {
    padding: 4,
  },
  content: {
    padding: 16,
  },
  productInfo: {
    backgroundColor: '#F3F4F6',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#875A7B',
  },
  productInfoLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 4,
    fontWeight: '500',
  },
  productInfoName: {
    fontSize: 16,
    color: '#111827',
    fontWeight: '600',
  },
  instruction: {
    fontSize: 16,
    color: '#374151',
    marginBottom: 16,
    fontWeight: '500',
  },
  reasonOption: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    backgroundColor: '#F9FAFB',
  },
  reasonOptionSelected: {
    borderColor: '#875A7B',
    backgroundColor: '#EEF2FF',
  },
  radioContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#9CA3AF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    marginTop: 2,
  },
  radioOuterSelected: {
    borderColor: '#875A7B',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#875A7B',
  },
  reasonText: {
    flex: 1,
  },
  reasonLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 4,
  },
  reasonLabelSelected: {
    color: '#875A7B',
  },
  reasonDescription: {
    fontSize: 14,
    color: '#6B7280',
  },
  actions: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#F3F4F6',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#374151',
  },
  confirmButton: {
    backgroundColor: '#875A7B',
  },
  confirmButtonDisabled: {
    backgroundColor: '#9CA3AF',
  },
  confirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});

export default RefundReasonModal;
