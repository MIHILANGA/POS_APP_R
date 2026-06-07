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
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.backButton}>
              <ArrowLeftIcon width={20} height={20} color="#875A7B" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Refund Details</Text>
            <View style={styles.headerSpacer} />
          </View>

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
                onChangeText={(text) => setQuantity(text.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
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
                  This product requires lot tracking
                </Text>
              </View>
            )}
          </View>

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
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    backgroundColor: '#fff',
    borderRadius: 18,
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
    borderBottomColor: '#E3DCE1',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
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
    color: '#2F2F2F',
    marginBottom: 20,
    textAlign: 'center',
  },
  formSection: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 8,
  },
  required: {
    color: '#C0394A',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#FAF9FB',
  },
  helperText: {
    fontSize: 12,
    color: '#875A7B',
    marginTop: 4,
  },
  infoBox: {
    backgroundColor: '#e7f3ff',
    borderRadius: 14,
    padding: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#875A7B',
  },
  infoText: {
    fontSize: 14,
    color: '#004085',
  },
  footer: {
    flexDirection: 'row',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#FAF9FB',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  cancelButtonText: {
    fontSize: 16,
    color: '#495057',
    fontWeight: '500',
  },
  confirmButton: {
    flex: 1,
    backgroundColor: '#875A7B',
    borderRadius: 14,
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



