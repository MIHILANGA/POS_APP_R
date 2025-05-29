import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  TextInput,
  Alert,
} from 'react-native';
import { useSelector } from 'react-redux';
import { RootState } from '../store/store';
import OrderService from '../services/OrderService';
import { 
  DollarSignIcon, 
  CreditCardIcon, 
  WalletIcon, 
  CheckCircleIcon,
  ArrowLeftIcon 
} from '../components/common/SvgIcons';

interface ValidationScreenProps {
  route: {
    params: {
      totalAmount: number;
      items: Array<{
        id: number;
        name: string;
        quantity: number;
        price: number;
        total: number;
      }>;
      cashierName: string;
      register: any;
      sessionId: number;
    };
  };
  navigation: any;
}

const ValidationScreen: React.FC<ValidationScreenProps> = ({ route, navigation }) => {
  const [cashAmount, setCashAmount] = useState('0.00');
  const [bankAmount, setBankAmount] = useState('0.00');
  const [customerAccountAmount, setCustomerAccountAmount] = useState('0.00');
  const [selectedMethod, setSelectedMethod] = useState<'cash' | 'bank' | 'customer' | null>(null);
  
  // Refs for TextInputs
  const cashInputRef = useRef<TextInput>(null);
  const bankInputRef = useRef<TextInput>(null);
  const customerInputRef = useRef<TextInput>(null);
  
  // Get required data from route params
  const totalAmount = route.params?.totalAmount || 0;
  const items = route.params?.items || [];
  const cashierName = route.params?.cashierName || 'Unknown';
  const register = route.params?.register;
  const sessionId = route.params?.sessionId;

  // Calculate remaining amount
  const remainingAmount = totalAmount - (
    parseFloat(cashAmount.replace(/[^0-9.]/g, '') || '0') + 
    parseFloat(bankAmount.replace(/[^0-9.]/g, '') || '0') + 
    parseFloat(customerAccountAmount.replace(/[^0-9.]/g, '') || '0')
  );

  // Validate required data when component mounts
  React.useEffect(() => {
    if (!register || !sessionId) {
      Alert.alert(
        'Error',
        'Missing register or session information',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack()
          }
        ]
      );
    }
  }, [register, sessionId, navigation]);

  const formatAmount = (value: string) => {
    // Remove any non-numeric characters except decimal point
    let cleanValue = value.replace(/[^0-9.]/g, '');
    
    // If empty, return 0.00
    if (!cleanValue) return '0.00';

    // Handle decimal points
    const parts = cleanValue.split('.');
    if (parts.length > 1) {
      // Ensure only two decimal places
      cleanValue = parts[0] + '.' + parts[1].slice(0, 2);
    }

    // If it's a valid number, format it with 2 decimal places
    const num = parseFloat(cleanValue);
    if (!isNaN(num)) {
      return num.toFixed(2);
    }
    
    return cleanValue;
  };

  const handleAmountChange = (value: string, method: 'cash' | 'bank' | 'customer') => {
    // Only allow numbers and a single decimal point while typing
    const cleanValue = value.replace(/[^0-9.]/g, '');
    
    // Prevent multiple decimal points
    const decimalPoints = cleanValue.match(/\./g)?.length || 0;
    if (decimalPoints > 1) return;
    
    switch (method) {
      case 'cash':
        setCashAmount(cleanValue);
        break;
      case 'bank':
        setBankAmount(cleanValue);
        break;
      case 'customer':
        setCustomerAccountAmount(cleanValue);
        break;
    }
  };

  const handleMethodSelect = (method: 'cash' | 'bank' | 'customer') => {
    setSelectedMethod(method);
    
    // Clear the current value and focus the input
    switch (method) {
      case 'cash':
        setCashAmount('');
        cashInputRef.current?.focus();
        break;
      case 'bank':
        setBankAmount('');
        bankInputRef.current?.focus();
        break;
      case 'customer':
        setCustomerAccountAmount('');
        customerInputRef.current?.focus();
        break;
    }
  };

  const handleInputBlur = (method: 'cash' | 'bank' | 'customer') => {
    // Format the value only when input loses focus
    switch (method) {
      case 'cash':
        setCashAmount(prev => formatAmount(prev));
        break;
      case 'bank':
        setBankAmount(prev => formatAmount(prev));
        break;
      case 'customer':
        setCustomerAccountAmount(prev => formatAmount(prev));
        break;
    }
  };

  const handleValidate = () => {
    if (remainingAmount === 0) {
      Alert.alert(
        'Confirm Payment',
        'Are you sure you want to process this payment?',
        [
          {
            text: 'Cancel',
            style: 'cancel'
          },
          {
            text: 'Confirm',
            onPress: () => {
              // Create order details with validated data
              const orderDetails = {
                orderId: `ORDER-${Date.now()}`,
                total: totalAmount,
                items: items.map(item => ({
                  id: item.id,
                  name: item.name,
                  quantity: item.quantity,
                  price: item.price,
                  total: item.total
                })),
                cashierName,
                timestamp: new Date().toISOString()
              };

              // Navigate to Receipt screen
              handlePaymentComplete(totalAmount);
            }
          }
        ]
      );
    }
  };

  const handlePaymentComplete = async (paymentAmount: number) => {
    // Update order state in local storage
    const orderService = OrderService.getInstance();
    const orders = await orderService.getOrders();
    const lastOrder = orders[orders.length - 1];
    if (lastOrder) {
      lastOrder.state = 'paid';
      await orderService.saveOrder(lastOrder);
    }

    // Navigate to receipt screen
    navigation.navigate('Receipt', {
      orderDetails: {
        orderId: `Order ${Date.now()}`,
        total: totalAmount,
        items: items,
        cashierName: cashierName,
        timestamp: new Date().toISOString()
      },
      paymentAmount,
      register,
      sessionId
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {/* Total Amount Section */}
        <View style={styles.totalSection}>
          <Text style={styles.label}>Total</Text>
          <Text style={styles.totalAmount}>Rs. {totalAmount.toFixed(2)}</Text>
          <Text style={styles.label}>Remaining</Text>
          <Text style={[
            styles.remainingAmount,
            remainingAmount !== 0 && styles.remainingAmountError
          ]}>
            Rs. {remainingAmount.toFixed(2)}
          </Text>
        </View>

        {/* Payment Methods Section */}
        <View style={styles.methodsSection}>
          <Text style={styles.sectionTitle}>Payment Methods</Text>
          
          {/* Cash Row */}
          <TouchableOpacity 
            style={[
              styles.methodRow,
              selectedMethod === 'cash' && styles.selectedMethodRow
            ]}
            onPress={() => handleMethodSelect('cash')}
          >
            <View style={styles.methodLabelContainer}>
              <DollarSignIcon width={20} height={20} color="#4A5568" />
              <Text style={styles.methodLabel}>Cash</Text>
            </View>
            <TextInput
              ref={cashInputRef}
              style={styles.amountInput}
              value={cashAmount}
              onChangeText={(value) => handleAmountChange(value, 'cash')}
              keyboardType="numeric"
              onFocus={() => handleMethodSelect('cash')}
              onBlur={() => handleInputBlur('cash')}
              selectTextOnFocus
            />
          </TouchableOpacity>

          {/* Bank Row */}
          <TouchableOpacity 
            style={[
              styles.methodRow,
              selectedMethod === 'bank' && styles.selectedMethodRow
            ]}
            onPress={() => handleMethodSelect('bank')}
          >
            <View style={styles.methodLabelContainer}>
              <CreditCardIcon width={20} height={20} color="#4A5568" />
              <Text style={styles.methodLabel}>Bank</Text>
            </View>
            <TextInput
              ref={bankInputRef}
              style={styles.amountInput}
              value={bankAmount}
              onChangeText={(value) => handleAmountChange(value, 'bank')}
              keyboardType="numeric"
              onFocus={() => handleMethodSelect('bank')}
              onBlur={() => handleInputBlur('bank')}
              selectTextOnFocus
            />
          </TouchableOpacity>

          {/* Customer Account Row */}
          <TouchableOpacity 
            style={[
              styles.methodRow,
              selectedMethod === 'customer' && styles.selectedMethodRow
            ]}
            onPress={() => handleMethodSelect('customer')}
          >
            <View style={styles.methodLabelContainer}>
              <WalletIcon width={20} height={20} color="#4A5568" />
              <Text style={styles.methodLabel}>Customer Account</Text>
            </View>
            <TextInput
              ref={customerInputRef}
              style={styles.amountInput}
              value={customerAccountAmount}
              onChangeText={(value) => handleAmountChange(value, 'customer')}
              keyboardType="numeric"
              onFocus={() => handleMethodSelect('customer')}
              onBlur={() => handleInputBlur('customer')}
              selectTextOnFocus
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Validate Button */}
      <TouchableOpacity 
        style={[
          styles.validateButton,
          remainingAmount !== 0 && styles.validateButtonDisabled
        ]}
        onPress={handleValidate}
        disabled={remainingAmount !== 0}
      >
        <CheckCircleIcon width={20} height={20} color="#fff" />
        <Text style={styles.validateButtonText}>Validate</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  totalSection: {
    backgroundColor: '#F0F4F8',
    padding: 16,
    borderRadius: 8,
    marginBottom: 24,
  },
  label: {
    fontSize: 16,
    color: '#4A5568',
    marginBottom: 4,
  },
  totalAmount: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#2D3748',
    marginBottom: 12,
  },
  remainingAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2D3748',
  },
  remainingAmountError: {
    color: '#E53E3E',
  },
  methodsSection: {
    backgroundColor: '#fff',
    borderRadius: 8,
    overflow: 'hidden',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2D3748',
    marginBottom: 16,
  },
  methodRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#F7FAFC',
    marginBottom: 1,
  },
  selectedMethodRow: {
    backgroundColor: '#EBF8FF',
    borderLeftWidth: 4,
    borderLeftColor: '#4A90E2',
  },
  methodLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  methodLabel: {
    fontSize: 16,
    color: '#4A5568',
    marginLeft: 8,
  },
  amountInput: {
    fontSize: 16,
    color: '#48BB78',
    fontWeight: '500',
    textAlign: 'right',
    minWidth: 100,
    padding: 4,
  },
  validateButton: {
    backgroundColor: '#4A90E2',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  validateButtonDisabled: {
    backgroundColor: '#A0AEC0',
  },
  validateButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default ValidationScreen; 