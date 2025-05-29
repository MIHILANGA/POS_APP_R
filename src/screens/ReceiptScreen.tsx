import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Image,
  Alert,
  ActivityIndicator,
  BackHandler
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { clearOrder } from '../store/orderSlice';
import { RootState } from '../store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import { 
  CheckCircleIcon, 
  PrinterIcon, 
  MailIcon, 
  ShoppingCartIcon,
  ReceiptIcon,
  LoaderIcon 
} from '../components/common/SvgIcons';
import { useFocusEffect } from '@react-navigation/native';
import OrderService from '../services/OrderService';

type Props = StackScreenProps<RootStackParamList, 'Receipt'>;

const ReceiptScreen: React.FC<Props> = ({ route, navigation }) => {
  const { orderDetails, paymentAmount, register, sessionId } = route.params;
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const dispatch = useDispatch();

  // Validate required data
  React.useEffect(() => {
    if (!orderDetails || !orderDetails.items || !Array.isArray(orderDetails.items)) {
      Alert.alert(
        'Error',
        'Invalid order data',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard')
          }
        ]
      );
      return;
    }

    if (!register || !sessionId) {
      Alert.alert(
        'Error',
        'Missing register or session information',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard')
          }
        ]
      );
      return;
    }
  }, [orderDetails, register, sessionId, navigation]);

  // If no valid data, show loading state
  if (!orderDetails || !orderDetails.items || !Array.isArray(orderDetails.items) || !register || !sessionId) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#875A7B" />
        <Text style={styles.loadingText}>Loading receipt...</Text>
      </View>
    );
  }

  const saveOrderUsingService = async () => {
    try {
      // Map orderDetails to POSOrder structure
      const order: any = {
        id: orderDetails.orderId || Date.now(),
        name: `Order-${orderDetails.orderId || Date.now()}`,
        date_order: orderDetails.timestamp || new Date().toISOString(),
        amount_total: orderDetails.total || paymentAmount || 0,
        state: 'paid',
        user_id: [1, orderDetails.cashierName || 'Cashier'],
        session_id: [sessionId, 'Session'],
        config_id: [register.id, register.name],
        amount_paid: paymentAmount || orderDetails.total || 0,
        lines: orderDetails.items || [],
        // Add any other fields as needed
      };
      await OrderService.getInstance().saveOrder(order);
    } catch (error) {
      console.error('Error saving order with OrderService:', error);
    }
  };

  const handlePrintReceipt = async () => {
    // TODO: Implement printer integration
    Alert.alert('Print Receipt', 'Printing functionality will be implemented');
  };

  const handleSendEmail = async () => {
    if (!email) {
      Alert.alert('Error', 'Please enter an email address');
      return;
    }

    setSending(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'action_send_receipt_email',
          args: [[orderDetails.orderId]],
          kwargs: {
            email: email
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/action_send_receipt_email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      if (data.result) {
        Alert.alert('Success', 'Receipt sent to email');
      } else {
        throw new Error('Failed to send email');
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to send receipt email');
    } finally {
      setSending(false);
    }
  };

  const handleNewOrder = () => {
    dispatch(clearOrder());
    navigation.replace('Product', {
      register,
      sessionId
    });
  };

  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) throw new Error('Missing server or session info');
    return { serverAddress, session_id };
  };

  // Save order when component mounts
  React.useEffect(() => {
    saveOrderUsingService();
  }, []);

  // Restrict back button
  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
        return true; // Prevent default behavior
      };
      const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      const unsubscribe = navigation.addListener('beforeRemove', (e) => {
        // Allow navigation if it's not a back action
        if (e.data.action.type !== 'GO_BACK') {
          return;
        }
        e.preventDefault();
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
      });
      return () => {
        backHandler.remove();
        unsubscribe();
      };
    }, [navigation])
  );

  return (
    <View style={styles.container}>
      {/* Success Message */}
      <View style={styles.successContainer}>
        <CheckCircleIcon width={32} height={32} color="#28a745" />
        <Text style={styles.successText}>Payment Successful</Text>
        <Text style={styles.amountText}>{paymentAmount} Rs</Text>
      </View>

      {/* Receipt */}
      <ScrollView style={styles.receiptContainer}>
        <View style={styles.receipt}>
          {/* Receipt Header */}
          <View style={styles.receiptHeader}>
            <ReceiptIcon width={32} height={32} color="#875A7B" />
            <Text style={styles.headerTitle}>Malindu Dairy (Pvt) Ltd</Text>
            <Text style={styles.headerSubtitle}>POS Receipt</Text>
            <Text style={styles.companyInfo}>Tel: 0601 102 5000</Text>
            <Text style={styles.companyInfo}>http://www.malindudairy.com/</Text>
          </View>

          {/* Order Details */}
          <View style={styles.orderInfo}>
            <Text style={styles.orderInfoText}>Sales person: {orderDetails.cashierName}</Text>
            <Text style={styles.orderInfoText}>Order: {orderDetails.orderId}</Text>
            <Text style={styles.orderInfoText}>Date: {new Date(orderDetails.timestamp).toLocaleString()}</Text>
          </View>

          {/* Order Items */}
          <View style={styles.itemsContainer}>
            {orderDetails.items.map((item, index) => (
              <View key={index} style={styles.item}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemQuantity}>{item.quantity} x {item.price} Rs</Text>
                <Text style={styles.itemTotal}>{item.total} Rs</Text>
              </View>
            ))}
          </View>

          {/* Total */}
          <View style={styles.totalContainer}>
            <Text style={styles.totalLabel}>Total:</Text>
            <Text style={styles.totalAmount}>{orderDetails.total} Rs</Text>
          </View>
        </View>
      </ScrollView>

      {/* Actions */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.printButton} onPress={handlePrintReceipt}>
          <PrinterIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>Print Full Receipt</Text>
        </TouchableOpacity>

        <View style={styles.emailContainer}>
          <TextInput
            style={styles.emailInput}
            placeholder="Enter email address"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <TouchableOpacity 
            style={styles.sendButton} 
            onPress={handleSendEmail}
            disabled={sending}
          >
            {sending ? (
              <LoaderIcon width={20} height={20} color="#fff" />
            ) : (
              <MailIcon width={20} height={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.newOrderButton} onPress={handleNewOrder}>
          <ShoppingCartIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>New Order</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  successContainer: {
    backgroundColor: '#d4edda',
    padding: 16,
    alignItems: 'center',
    borderRadius: 8,
    margin: 16,
  },
  successText: {
    color: '#28a745',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  amountText: {
    color: '#28a745',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 4,
  },
  receiptContainer: {
    flex: 1,
    margin: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
  },
  receipt: {
    padding: 16,
  },
  receiptHeader: {
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 18,
    color: '#666',
    marginBottom: 8,
  },
  companyInfo: {
    fontSize: 14,
    color: '#666',
    marginBottom: 2,
  },
  orderInfo: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  orderInfoText: {
    fontSize: 14,
    color: '#444',
    marginBottom: 4,
  },
  itemsContainer: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 16,
  },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  itemName: {
    flex: 2,
    fontSize: 14,
  },
  itemQuantity: {
    flex: 1,
    fontSize: 14,
    textAlign: 'center',
  },
  itemTotal: {
    flex: 1,
    fontSize: 14,
    textAlign: 'right',
    fontWeight: '500',
  },
  totalContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 2,
    borderTopColor: '#eee',
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  actions: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    backgroundColor: '#fff',
  },
  printButton: {
    backgroundColor: '#875A7B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
  },
  emailContainer: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  emailInput: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#dee2e6',
    borderRadius: 8,
    padding: 12,
    marginRight: 8,
  },
  sendButton: {
    backgroundColor: '#875A7B',
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  newOrderButton: {
    backgroundColor: '#28a745',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
});

export default ReceiptScreen; 