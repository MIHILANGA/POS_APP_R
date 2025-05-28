import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  FlatList,
  Alert,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import FontAwesome from 'react-native-vector-icons/FontAwesome';
import CustomerListModal from '../components/CustomerListModal';
import FreeIssueModal from '../components/FreeIssueModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSelector, useDispatch } from 'react-redux';
import { RootState } from '../store/store';
import { setCurrentItems, selectSessionInfo } from '../store/orderSlice';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import Svg, { Path } from 'react-native-svg';

interface FreeIssueItem {
  id: number;
  name: string;
  image_128?: string;
  quantity: number;
}

interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  lst_price: number;
  total: number;
  image_128?: string;
}

interface Customer {
  id: number;
  name: string;
  address?: string;
  outstanding?: number;
}

interface OrderLineScreenProps {
  route: any;
  navigation: any;
}

const OrderLineScreen: React.FC<OrderLineScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch();
  const currentStoreItems = useSelector((state: RootState) => state.order.currentItems);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<OrderItem | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [inputMode, setInputMode] = useState<'qty' | 'disc' | 'price'>('qty');
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showFreeIssueModal, setShowFreeIssueModal] = useState(false);
  const [hasFreeItems, setHasFreeItems] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingChanges, setPendingChanges] = useState<{
    adds: OrderItem[],
    updates: OrderItem[],
    deletes: number[]
  }>({
    adds: [],
    updates: [],
    deletes: []
  });

  // Get session info from Redux
  const { register, sessionId } = useSelector(selectSessionInfo);

  // Helper to get login/session info from AsyncStorage
  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) throw new Error('Missing server or session info');
    return { serverAddress, session_id };
  };

  // Initialize and sync with Redux store
  useEffect(() => {
    const items = currentStoreItems.map(item => ({
      ...item,
      total: item.quantity * item.lst_price
    }));
    setOrderItems(items);
  }, [currentStoreItems]);

  // Load saved customer and free items state
  useEffect(() => {
    loadSavedData();
  }, []);

  const loadSavedData = async () => {
    try {
      const savedData = await AsyncStorage.getItem('orderLineData');
      if (savedData) {
        const { customer, freeItems } = JSON.parse(savedData);
        setSelectedCustomer(customer);
        setHasFreeItems(freeItems);
      }
    } catch (error) {
      console.error('Error loading saved data:', error);
    }
  };

  const saveData = async () => {
    try {
      const dataToSave = {
        customer: selectedCustomer,
        freeItems: hasFreeItems
      };
      await AsyncStorage.setItem('orderLineData', JSON.stringify(dataToSave));
    } catch (error) {
      console.error('Error saving data:', error);
    }
  };

  useEffect(() => {
    saveData();
  }, [selectedCustomer, hasFreeItems]);

  const handleKeyPress = (key: string) => {
    if (key === 'clear') {
      setInputValue('');
      if (selectedItem) {
        switch (inputMode) {
          case 'qty':
            updateItemQuantity(selectedItem, 0);
            break;
          case 'disc':
            updateItemPrice(selectedItem, selectedItem.lst_price); // Reset discount
            break;
          case 'price':
            updateItemPrice(selectedItem, 0);
            break;
        }
      }
    } else if (key === 'backspace') {
      const newValue = inputValue.slice(0, -1);
      setInputValue(newValue);
      applyValueChange(newValue);
    } else {
      const newValue = inputValue + key;
      setInputValue(newValue);
      applyValueChange(newValue);
    }
  };

  const applyValueChange = (value: string) => {
    if (selectedItem && value) {
      const numValue = parseFloat(value);
      if (!isNaN(numValue)) {
        switch (inputMode) {
          case 'qty':
            updateItemQuantity(selectedItem, numValue);
            break;
          case 'disc':
            const discountedPrice = selectedItem.lst_price * (1 - numValue / 100);
            updateItemPrice(selectedItem, discountedPrice);
            break;
          case 'price':
            updateItemPrice(selectedItem, numValue);
            break;
        }
      }
    }
  };

  const updateItemQuantity = (item: OrderItem, newQuantity: number) => {
    const updatedItems = orderItems.map(prevItem =>
      prevItem.id === item.id
        ? {
            ...prevItem,
            quantity: newQuantity,
            total: newQuantity * prevItem.lst_price,
          }
        : prevItem
    );
    setOrderItems(updatedItems);
    dispatch(setCurrentItems(updatedItems));
  };

  const updateItemPrice = (item: OrderItem, newPrice: number) => {
    const updatedItems = orderItems.map(prevItem =>
      prevItem.id === item.id
        ? {
            ...prevItem,
            lst_price: newPrice,
            total: prevItem.quantity * newPrice,
          }
        : prevItem
    );
    setOrderItems(updatedItems);
    dispatch(setCurrentItems(updatedItems));
  };

  const handleItemPress = (item: OrderItem) => {
    setSelectedItem(item);
    setInputValue(''); // Start with empty input when selecting item
    // Don't change the input mode when selecting new item
  };

  const handleModeChange = (mode: 'qty' | 'disc' | 'price') => {
    setInputMode(mode);
    setInputValue(''); // Reset input when changing modes
  };

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
  };

  const handleFreeItemsApply = (freeItems: FreeIssueItem[]) => {
    const newFreeItems = freeItems.map(item => ({
      ...item,
      lst_price: 0,
      total: 0,
    })) as OrderItem[];
    
    const updatedItems = [...orderItems, ...newFreeItems];
    setOrderItems(updatedItems);
    dispatch(setCurrentItems(updatedItems));
    setHasFreeItems(true);
  };

  const handlePayment = async () => {
    // Clear saved data when proceeding to payment
    await clearSavedData();
    
    // Ensure we have register and sessionId
    if (!register || !sessionId) {
      Alert.alert('Error', 'Missing register or session information');
      return;
    }

    // Navigate to validation screen with total amount and session info
    navigation.navigate('Validation', {
      totalAmount,
      items: orderItems,
      cashierName: route.params.cashierName,
      register,
      sessionId
    });
  };

  const isPaymentEnabled = selectedCustomer && hasFreeItems && orderItems.length > 0;

  const handleRemoveItem = () => {
    if (selectedItem) {
      const updatedItems = orderItems.filter(item => item.id !== selectedItem.id);
      setOrderItems(updatedItems);
      dispatch(setCurrentItems(updatedItems));
      setSelectedItem(null);
      setInputValue('');
    }
  };

  const renderKeypadButton = (text: string, onPress: () => void) => (
    <TouchableOpacity style={styles.keypadButton} onPress={onPress}>
      <Text style={styles.keypadButtonText}>{text}</Text>
    </TouchableOpacity>
  );

  const clearSavedData = async () => {
    try {
      await AsyncStorage.removeItem('orderLineData');
    } catch (error) {
      console.error('Error clearing saved data:', error);
    }
  };

  const totalAmount = orderItems.reduce((sum, item) => sum + item.total, 0);

  // Sync functions for server communication
  const syncAddItem = async (item: OrderItem): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-ID': session_id || '',
        },
        body: JSON.stringify(item),
      });
      if (!response.ok) throw new Error('Failed to add item to server');
    } catch (error) {
      console.error('Error syncing add item:', error);
      throw error;
    }
  };

  const syncUpdateItem = async (item: OrderItem): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line/${item.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-ID': session_id || '',
        },
        body: JSON.stringify(item),
      });
      if (!response.ok) throw new Error('Failed to update item on server');
    } catch (error) {
      console.error('Error syncing update item:', error);
      throw error;
    }
  };

  const syncDeleteItem = async (itemId: number): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line/${itemId}`, {
        method: 'DELETE',
        headers: {
          'X-Session-ID': session_id || '',
        },
      });
      if (!response.ok) throw new Error('Failed to delete item from server');
    } catch (error) {
      console.error('Error syncing delete item:', error);
      throw error;
    }
  };

  // Network status monitoring
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online && (pendingChanges.adds.length > 0 || 
          pendingChanges.updates.length > 0 || 
          pendingChanges.deletes.length > 0)) {
        syncPendingChanges();
      }
    });

    return () => unsubscribe();
  }, [pendingChanges]);

  const syncPendingChanges = async () => {
    try {
      // Sync adds
      for (const item of pendingChanges.adds) {
        await syncAddItem(item);
      }
      // Sync updates
      for (const item of pendingChanges.updates) {
        await syncUpdateItem(item);
      }
      // Sync deletes
      for (const id of pendingChanges.deletes) {
        await syncDeleteItem(id);
      }
      
      setPendingChanges({ adds: [], updates: [], deletes: [] });
    } catch (error) {
      console.error('Error syncing pending changes:', error);
    }
  };

  const handleItemOperation = async (operation: 'add' | 'update' | 'delete', item: OrderItem) => {
    try {
      if (isOnline) {
        // If online, perform operation immediately
        switch (operation) {
          case 'add':
            await syncAddItem(item);
            break;
          case 'update':
            await syncUpdateItem(item);
            break;
          case 'delete':
            await syncDeleteItem(item.id);
            break;
        }
      } else {
        // If offline, store in pending changes
        const newPendingChanges = { ...pendingChanges };
        switch (operation) {
          case 'add':
            newPendingChanges.adds.push(item);
            break;
          case 'update':
            newPendingChanges.updates.push(item);
            break;
          case 'delete':
            newPendingChanges.deletes.push(item.id);
            break;
        }
        setPendingChanges(newPendingChanges);
        
        // Update local state optimistically
        let newItems = [...orderItems];
        switch (operation) {
          case 'add':
            newItems.push(item);
            break;
          case 'update':
            newItems = newItems.map(i => i.id === item.id ? item : i);
            break;
          case 'delete':
            newItems = newItems.filter(i => i.id !== item.id);
            break;
        }
        setOrderItems(newItems);
        dispatch(setCurrentItems(newItems));
        
        // Save to local storage
        await AsyncStorage.setItem('orderItems', JSON.stringify(newItems));
        await AsyncStorage.setItem('pendingChanges', JSON.stringify(newPendingChanges));
      }
    } catch (error) {
      console.error('Error handling item operation:', error);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Svg width="28" height="28" fill="none" viewBox="0 0 24 24">
            <Path stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="m15 19-7-7 7-7"/>
          </Svg>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>hi, {route.params?.cashierName || 'Cashier'}</Text>
        <TouchableOpacity>
          <Icon name="person" size={24} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Customer List Modal */}
      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={handleCustomerSelect}
      />

      {/* Free Issue Modal */}
      <FreeIssueModal
        visible={showFreeIssueModal}
        onClose={() => setShowFreeIssueModal(false)}
        onApplyFreeItems={handleFreeItemsApply}
      />

      {/* Order Items */}
      <View style={styles.orderSection}>
        <FlatList
          data={orderItems}
          keyExtractor={item => item.id.toString()}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[
                styles.orderItem,
                selectedItem?.id === item.id && styles.selectedOrderItem,
              ]}
              onPress={() => handleItemPress(item)}
            >
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemQuantity}>{item.quantity} x {item.lst_price}</Text>
              <Text style={styles.itemTotal}>{item.total.toFixed(2)}</Text>
            </TouchableOpacity>
          )}
        />
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalAmount}>{totalAmount.toFixed(2)}</Text>
        </View>
      </View>

      {/* Bottom Section */}
      <View style={styles.bottomSection}>
        {/* Customer and Mode Buttons */}
        <View style={styles.actionButtons}>
          <TouchableOpacity 
            style={[
              styles.actionButtonContainer,
              selectedCustomer && styles.selectedActionButton
            ]}
            onPress={() => setShowCustomerModal(true)}
          >
            <Svg width="24" height="24" fill={selectedCustomer ? '#fff' : '#495057'} viewBox="0 0 24 24">
              <Path fill-rule="evenodd" d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-2 9a4 4 0 0 0-4 4v1a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1a4 4 0 0 0-4-4h-4Z" clip-rule="evenodd"/>
            </Svg>

            <Text style={[
              styles.actionButtonText,
              selectedCustomer && styles.selectedActionButtonText
            ]}>
              {selectedCustomer ? selectedCustomer.name : 'Customer'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[
              styles.actionButtonContainer,
              hasFreeItems && styles.selectedActionButton
            ]}
            onPress={() => setShowFreeIssueModal(true)}
          >
            <Svg width="24" height="24" fill={hasFreeItems ? '#fff' : '#875A7B'} viewBox="0 0 24 24">
              <Path d="M20 7h-.7c.229-.467.349-.98.351-1.5a3.5 3.5 0 0 0-3.5-3.5c-1.717 0-3.215 1.2-4.331 2.481C10.4 2.842 8.949 2 7.5 2A3.5 3.5 0 0 0 4 5.5c.003.52.123 1.033.351 1.5H4a2 2 0 0 0-2 2v2a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V9a2 2 0 0 0-2-2Zm-9.942 0H7.5a1.5 1.5 0 0 1 0-3c.9 0 2 .754 3.092 2.122-.219.337-.392.635-.534.878Zm6.1 0h-3.742c.933-1.368 2.371-3 3.739-3a1.5 1.5 0 0 1 0 3h.003ZM13 14h-2v8h2v-8Zm-4 0H4v6a2 2 0 0 0 2 2h3v-8Zm6 0v8h3a2 2 0 0 0 2-2v-6h-5Z"/>
            </Svg>

            <Text style={[
              styles.actionButtonText,
              hasFreeItems && styles.selectedActionButtonText
            ]}> Free</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButtonContainer}>
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <Path
                d="M3 6h18M3 12h18M3 18h18"
                stroke="#875A7B"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>

            <Text style={styles.actionButtonText}> More..</Text>
          </TouchableOpacity>
        </View>

        {/* Keypad */}
        <View style={styles.keypadContainer}>
          <View style={styles.keypadGrid}>
            {/* Numbers */}
            <View style={styles.numbersSection}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
                <View key={num} style={styles.keypadCell}>
                  {renderKeypadButton(num.toString(), () => handleKeyPress(num.toString()))}
                </View>
              ))}
              <View style={styles.keypadCell}>
                {renderKeypadButton('+/-', () => handleKeyPress('-'))}
              </View>
              <View style={styles.keypadCell}>
                {renderKeypadButton('0', () => handleKeyPress('0'))}
              </View>
              <View style={styles.keypadCell}>
                {renderKeypadButton('.', () => handleKeyPress('.'))}
              </View>
            </View>

            {/* Right Column */}
            <View style={styles.rightColumn}>
              <TouchableOpacity
                style={[styles.modeButton, inputMode === 'qty' && styles.selectedMode]}
                onPress={() => handleModeChange('qty')}
              >
                <Text style={[
                  styles.modeButtonText,
                  inputMode === 'qty' && styles.selectedModeText
                ]}>Qty</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeButton, inputMode === 'disc' && styles.selectedMode]}
                onPress={() => handleModeChange('disc')}
              >
                <Text style={[
                  styles.modeButtonText,
                  inputMode === 'disc' && styles.selectedModeText
                ]}>% Disc</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeButton, inputMode === 'price' && styles.selectedMode]}
                onPress={() => handleModeChange('price')}
              >
                <Text style={[
                  styles.modeButtonText,
                  inputMode === 'price' && styles.selectedModeText
                ]}>Price</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.clearButton}
                onPress={() => handleKeyPress('clear')}
              >
                <Text style={styles.clearButtonText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.removeButton, !selectedItem && styles.removeButtonDisabled]}
                onPress={handleRemoveItem}
                disabled={!selectedItem}
              >
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                  <Path
                    d="M20 5H9a2 2 0 0 0-1.6.8L3 12l4.4 6.2A2 2 0 0 0 9 19h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2ZM14.12 15.88L12 13.76l-2.12 2.12-1.06-1.06L10.94 12l-2.12-2.12 1.06-1.06L12 10.24l2.12-2.12 1.06 1.06L13.06 12l2.12 2.12-1.06 1.06Z"
                    fill="#fff"
                  />
                </Svg>
                <Text style={styles.removeButtonText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Pay Button */}
          <TouchableOpacity 
            style={[
              styles.payButton,
              !isPaymentEnabled && styles.payButtonDisabled
            ]}
            onPress={handlePayment}
            disabled={!isPaymentEnabled}
          >
            <Text style={[
              styles.payButtonText,
              !isPaymentEnabled && styles.payButtonTextDisabled
            ]}>Pay</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#875A7B',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '500',
  },
  orderSection: {
    flex: 1,
    backgroundColor: '#fff',
  },
  orderItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    backgroundColor: '#f8f9fa',
  },
  selectedOrderItem: {
    backgroundColor: '#e9ecef',
  },
  itemName: {
    flex: 2,
    fontSize: 16,
  },
  itemQuantity: {
    flex: 1,
    textAlign: 'center',
  },
  itemTotal: {
    flex: 1,
    textAlign: 'right',
    fontWeight: 'bold',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
    borderTopWidth: 2,
    borderTopColor: '#dee2e6',
    backgroundColor: '#fff',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  bottomSection: {
    backgroundColor: '#fff',
    paddingBottom: 16,
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    padding: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#dee2e6',
  },
  actionButtonContainer: {
    backgroundColor: '#f8f9fa',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedActionButton: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  actionButtonIcon: {
    marginRight: 8,
  },
  actionButtonText: {
    color: '#495057',
    fontSize: 16,
    fontWeight: '500',
  },
  selectedActionButtonText: {
    color: '#ffffff',
  },
  keypadContainer: {
    padding: 8,
  },
  keypadGrid: {
    flexDirection: 'row',
  },
  numbersSection: {
    flex: 3,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  keypadCell: {
    width: '33.33%',
    padding: 4,
  },
  keypadButton: {
    backgroundColor: '#f8f9fa',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  keypadButtonText: {
    fontSize: 20,
    color: '#212529',
  },
  rightColumn: {
    flex: 1,
    marginLeft: 8,
  },
  modeButton: {
    backgroundColor: '#f8f9fa',
    padding: 10.8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  selectedMode: {
    backgroundColor: '#875A7B',
  },
  modeButtonText: {
    fontSize: 16,
    color: '#212529',

  },
  selectedModeText: {
    color: '#ffffff',
  },
  payButton: {
    backgroundColor: '#00205B',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginTop: 8,
  },
  payButtonDisabled: {
    backgroundColor: '#cccccc',
  },
  payButtonText: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },
  payButtonTextDisabled: {
    color: '#666666',
  },
  clearButton: {
    backgroundColor: '#dc3545',
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
  },
  clearButtonText: {
    fontSize: 16,
    color: '#ffffff',
    fontWeight: 'bold',
  },
  removeButton: {
    backgroundColor: '#dc3545',
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
    flexDirection: 'row',
  },
  removeButtonDisabled: {
    backgroundColor: 'green',
  },
  removeButtonText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: 'bold',
    marginLeft: 8,
  },
});

export default OrderLineScreen; 