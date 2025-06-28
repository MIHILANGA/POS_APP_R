import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
} from 'react-native';
import { ArrowLeftIcon } from './common/SvgIcons';

interface LotNumberModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (lotNumber: string, quantity: number) => void;
  productName: string;
  hasLotTracking: boolean;
}

const LotNumberModal: React.FC<LotNumberModalProps> = ({
  visible,
  onClose,
  onConfirm,
  productName,
  hasLotTracking,
}) => {
  const [lotNumber, setLotNumber] = useState('');
  const [quantity, setQuantity] = useState('1');

  const handleConfirm = () => {
    if (hasLotTracking && !lotNumber.trim()) {
      Alert.alert('Error', 'Lot number is required for this product');
      return;
    }

    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0) {
      Alert.alert('Error', 'Please enter a valid quantity');
      return;
    }

    onConfirm(lotNumber.trim(), qty);
    handleClose();
  };

  const handleClose = () => {
    setLotNumber('');
    setQuantity('1');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.backButton}>
              <ArrowLeftIcon width={20} height={20} color="#875A7B" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Refund Details</Text>
            <View style={styles.headerSpacer} />
          </View>

          {/* Content */}
          <View style={styles.content}>
            <Text style={styles.productName} numberOfLines={2}>
              {productName}
            </Text>

            <View style={styles.formSection}>
              <Text style={styles.label}>
                Quantity to Refund <Text style={styles.required}>*</Text>
              </Text>
              <TextInput
                style={styles.input}
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="numeric"
                placeholder="Enter quantity"
                autoFocus={true}
              />
            </View>

            {hasLotTracking && (
              <View style={styles.formSection}>
                <Text style={styles.label}>
                  Lot Number <Text style={styles.required}>*</Text>
                </Text>
                <TextInput
                  style={styles.input}
                  value={lotNumber}
                  onChangeText={setLotNumber}
                  placeholder="Enter lot number"
                  autoCorrect={false}
                  autoCapitalize="none"
                />
                <Text style={styles.helperText}>
                  📦 This product requires lot tracking
                </Text>
              </View>
            )}

            <View style={styles.infoBox}>
              <Text style={styles.infoText}>
                ℹ️ This will add a negative quantity item to the order for refund processing.
              </Text>
            </View>
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelButton} onPress={handleClose}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.confirmButton} onPress={handleConfirm}>
              <Text style={styles.confirmButtonText}>Add Refund Item</Text>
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
  container: {
    backgroundColor: '#fff',
    borderRadius: 12,
    margin: 20,
    maxWidth: 400,
    width: '90%',
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 28,
  },
  content: {
    padding: 20,
  },
  productName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 20,
    textAlign: 'center',
  },
  formSection: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  required: {
    color: '#dc3545',
  },
  input: {
    borderWidth: 1,
    borderColor: '#dee2e6',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#f8f9fa',
  },
  helperText: {
    fontSize: 12,
    color: '#007bff',
    marginTop: 4,
  },
  infoBox: {
    backgroundColor: '#e7f3ff',
    borderRadius: 8,
    padding: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#007bff',
  },
  infoText: {
    fontSize: 14,
    color: '#004085',
  },
  footer: {
    flexDirection: 'row',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  cancelButtonText: {
    fontSize: 16,
    color: '#495057',
    fontWeight: '500',
  },
  confirmButton: {
    flex: 1,
    backgroundColor: '#875A7B',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
  },
  confirmButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '600',
  },
});

export default LotNumberModal;
