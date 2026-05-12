import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { format, parseISO } from 'date-fns';
import { CheckIcon, CloseIcon } from './common/SvgIcons';
import DirectPaymentService, { POSDueOrder } from '../services/DirectPaymentService';

interface DueOrdersModalProps {
  visible: boolean;
  customerId: number | null;
  customerName: string;
  onClose: () => void;
  onSelectOrders: (orders: POSDueOrder[], totalAmount: number) => void;
}

const DueOrdersModal: React.FC<DueOrdersModalProps> = ({
  visible,
  customerId,
  customerName,
  onClose,
  onSelectOrders,
}) => {
  const [dueOrders, setDueOrders] = useState<POSDueOrder[]>([]);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<number>>(new Set());
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (visible && customerId) {
      console.log('📋 DueOrdersModal opened for customer:', {
        customerId,
        customerName,
        visible
      });
      loadDueOrders();
    } else {
      setDueOrders([]);
      setSelectedOrderIds(new Set());
    }
  }, [visible, customerId]);

  const loadDueOrders = async () => {
    if (!customerId) {
      console.warn('⚠️ Cannot load due orders: customerId is null');
      return;
    }

    console.log('🔄 Loading due orders for customer:', customerId);
    setIsLoading(true);
    try {
      const orders = await DirectPaymentService.getCustomerDueOrders(customerId);
      console.log(`✅ Loaded ${orders.length} due orders:`, orders);
      setDueOrders(orders);

      if (orders.length === 0) {
        console.log('ℹ️ No due orders found for customer:', customerName);
        Alert.alert(
          'No Due Orders',
          `${customerName} has no outstanding invoices to pay.`,
          [{ text: 'OK', onPress: onClose }]
        );
      }
    } catch (error) {
      console.error('❌ Error loading due orders:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      Alert.alert(
        'Error',
        `Failed to load due orders: ${errorMessage}\n\nPlease check your connection and try again.`,
        [{ text: 'OK', onPress: onClose }]
      );
    } finally {
      setIsLoading(false);
    }
  };

  const toggleOrderSelection = (orderId: number) => {
    const newSelection = new Set(selectedOrderIds);
    if (newSelection.has(orderId)) {
      newSelection.delete(orderId);
    } else {
      newSelection.add(orderId);
    }
    setSelectedOrderIds(newSelection);
  };

  const getSelectedOrders = (): POSDueOrder[] => {
    return dueOrders.filter(order => selectedOrderIds.has(order.id));
  };

  const getTotalSelectedAmount = (): number => {
    return getSelectedOrders().reduce(
      (sum, order) => sum + order.invoice_amount_residual,
      0
    );
  };

  const handleConfirm = () => {
    const selectedOrders = getSelectedOrders();
    if (selectedOrders.length === 0) {
      Alert.alert('No Selection', 'Please select at least one order to pay.');
      return;
    }

    const totalAmount = getTotalSelectedAmount();
    onSelectOrders(selectedOrders, totalAmount);
    onClose();
  };

  const renderOrderItem = ({ item }: { item: POSDueOrder }) => {
    const isSelected = selectedOrderIds.has(item.id);
    const orderDate = item.date_order ? format(parseISO(item.date_order), 'MMM dd, yyyy') : 'N/A';

    return (
      <TouchableOpacity
        style={[styles.orderItem, isSelected && styles.selectedOrderItem]}
        onPress={() => toggleOrderSelection(item.id)}
      >
        <View style={styles.orderHeader}>
          <View style={styles.checkboxContainer}>
            <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
              {isSelected && <CheckIcon width={16} height={16} color="#fff" />}
            </View>
          </View>
          <View style={styles.orderInfo}>
            <Text style={styles.orderReference}>{item.pos_reference}</Text>
            <Text style={styles.orderDate}>{orderDate}</Text>
          </View>
        </View>
        <View style={styles.orderAmounts}>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Total:</Text>
            <Text style={styles.amountValue}>Rs. {item.amount_total.toFixed(2)}</Text>
          </View>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Due:</Text>
            <Text style={styles.dueAmount}>Rs. {item.invoice_amount_residual.toFixed(2)}</Text>
          </View>
        </View>
        {item.invoice_payment_state === 'partial' && (
          <View style={styles.partialBadge}>
            <Text style={styles.partialText}>Partially Paid</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Select Orders to Pay</Text>
              <Text style={styles.customerName}>{customerName}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <CloseIcon width={24} height={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {isLoading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.loadingText}>Loading due orders...</Text>
            </View>
          ) : (
            <>
              <FlatList
                data={dueOrders}
                keyExtractor={(item) => item.id.toString()}
                renderItem={renderOrderItem}
                style={styles.ordersList}
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>
                      No outstanding orders found for this customer
                    </Text>
                  </View>
                }
              />

              {dueOrders.length > 0 && (
                <View style={styles.footer}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>
                      Selected: {selectedOrderIds.size} order(s)
                    </Text>
                    <Text style={styles.summaryAmount}>
                      Rs. {getTotalSelectedAmount().toFixed(2)}
                    </Text>
                  </View>

                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={styles.cancelButton}
                      onPress={onClose}
                    >
                      <Text style={styles.cancelButtonText}>Cancel</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.confirmButton,
                        selectedOrderIds.size === 0 && styles.disabledButton,
                      ]}
                      onPress={handleConfirm}
                      disabled={selectedOrderIds.size === 0}
                    >
                      <CheckIcon width={18} height={18} color="#fff" />
                      <Text style={styles.confirmButtonText}>Confirm</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
      </View>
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
  modalContainer: {
    backgroundColor: '#fff',
    width: '90%',
    maxHeight: '80%',
    borderRadius: 15,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    backgroundColor: '#f8f8f8',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  customerName: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  closeButton: {
    padding: 4,
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  ordersList: {
    maxHeight: 400,
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  orderItem: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    backgroundColor: '#fff',
  },
  selectedOrderItem: {
    backgroundColor: '#F3E8F0',
    borderLeftWidth: 4,
    borderLeftColor: '#875A7B',
  },
  orderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  checkboxContainer: {
    marginRight: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#E3DCE1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxSelected: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  orderInfo: {
    flex: 1,
  },
  orderReference: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 2,
  },
  orderDate: {
    fontSize: 13,
    color: '#6B7280',
  },
  orderAmounts: {
    marginLeft: 36,
    gap: 4,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  amountLabel: {
    fontSize: 14,
    color: '#6B7280',
  },
  amountValue: {
    fontSize: 14,
    color: '#2F2F2F',
    fontWeight: '500',
  },
  dueAmount: {
    fontSize: 16,
    color: '#875A7B',
    fontWeight: '700',
  },
  partialBadge: {
    marginLeft: 36,
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: '#FFF3E0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  partialText: {
    fontSize: 11,
    color: '#FF9800',
    fontWeight: '600',
  },
  footer: {
    backgroundColor: '#f8f8f8',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  summaryLabel: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  summaryAmount: {
    fontSize: 18,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    color: '#6B7280',
    fontWeight: '600',
  },
  confirmButton: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#875A7B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '600',
  },
  disabledButton: {
    backgroundColor: '#D0C6CC',
    opacity: 0.6,
  },
});

export default DueOrdersModal;


