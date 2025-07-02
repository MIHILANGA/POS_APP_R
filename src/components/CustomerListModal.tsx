import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,

  ActivityIndicator,
  Alert,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateCustomerModal from './CreateCustomerModal';
import CustomerService, { Customer } from '../services/CustomerService';
import NetInfo from '@react-native-community/netinfo';
import { UserIcon, SearchIcon, GridIcon, ArrowLeftIcon } from './common/SvgIcons';

interface CustomerListModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
}

const CustomerListModal = ({ visible, onClose, onSelectCustomer }: CustomerListModalProps) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [pendingCustomers, setPendingCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  // Load customers when modal becomes visible
  useEffect(() => {
    if (visible) {
      loadData();
    }
  }, [visible]);

  // Monitor network status
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online) {
        syncWithServer();
      }
    });

    return () => unsubscribe();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      // First load local data
      const { customers: localCustomers, pendingCustomers: localPending } = await CustomerService.initialize();
      setCustomers(localCustomers);
      setPendingCustomers(localPending.map(p => ({
        ...p,
        id: parseInt(p.tempId.replace('temp_', ''), 10),
      })));

      // Get last sync time
      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);
    } catch (error) {
      console.error('Error loading customers:', error);
      Alert.alert('Error', 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  const syncWithServer = async () => {
    if (!isOnline) return;

    setLoading(true);
    try {
      const { customers: serverCustomers, pendingCustomers: serverPending } = await CustomerService.syncWithServer();
      setCustomers(serverCustomers);
      setPendingCustomers(serverPending.map(p => ({
        ...p,
        id: parseInt(p.tempId.replace('temp_', ''), 10),
      })));

      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);
    } catch (error) {
      console.error('Error syncing customers:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCustomerCreated = async (newCustomer: Omit<Customer, 'id'>) => {
    try {
      const createdCustomer = await CustomerService.createCustomer(newCustomer);
      if (createdCustomer) {
        setCustomers(prev => [createdCustomer, ...prev]);
        onSelectCustomer(createdCustomer);
      }
    } catch (error) {
      console.error('Error creating customer:', error);
      Alert.alert('Error', 'Failed to create customer');
    }
    setShowCreateModal(false);
  };

  const handleCustomerSelect = (customer: any) => {
    console.log('👤 CustomerListModal - Selected customer data:', customer);
    console.log('💰 CustomerListModal - Customer total_due:', customer.total_due);
    console.log('🛣️ CustomerListModal - Customer route:', customer.route_name);

    // Pass the complete customer object
    onSelectCustomer(customer);
  };

  const filteredCustomers = [...customers, ...pendingCustomers].filter(customer =>
    customer.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const renderCustomerItem = ({ item }: { item: Customer }) => {
    const isPending = pendingCustomers.some(p => p.id === item.id);
    const addressParts = [item.street, item.street2, item.city].filter(Boolean);

    return (
      <TouchableOpacity
        style={[styles.customerItem, isPending && styles.pendingCustomerItem]}
        onPress={() => handleCustomerSelect(item)}
      >
        <View style={styles.customerHeader}>
          <Text style={styles.customerName}>{item.name}</Text>
          {isPending && (
            <View style={styles.pendingBadge}>
              <Text style={styles.pendingText}>Pending</Text>
            </View>
          )}
        </View>
        {addressParts.length > 0 && (
          <Text style={styles.customerAddress}>{addressParts.join(', ')}</Text>
        )}
        {item.route_name && (
          <View style={styles.routeContainer}>
            <Text style={styles.routeLabel}>Route:</Text>
            <Text style={styles.routeName}>{item.route_name}</Text>
          </View>
        )}
        {(item.total_due || 0) > 0 && (
          <View style={styles.outstandingContainer}>
            <Text style={styles.outstandingLabel}>Outstanding:</Text>
            <Text style={styles.outstandingAmount}>Rs. {item.total_due?.toFixed(2)}</Text>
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
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <ArrowLeftIcon width={24} height={24} color="#000" />
            </TouchableOpacity>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <View style={{ marginRight: 8 }}>
                <UserIcon width={24} height={24} color="#875A7B" />
              </View>
              <Text style={styles.title}>Customer List</Text>
            </View>
            <TouchableOpacity
              style={styles.createButton}
              onPress={() => setShowCreateModal(true)}
            >
              <Text style={styles.createButtonText}>Create</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchContainer}>
            <View style={styles.searchIcon}>
              <SearchIcon width={24} height={24} color="#666" />
            </View>
            <TextInput
              style={styles.searchInput}
              placeholder="Search Customer..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
            <TouchableOpacity style={{ marginLeft: 8 }}>
              <GridIcon width={32} height={32} color="#bbb" />
            </TouchableOpacity>
            {!isOnline && (
              <View style={styles.offlineIndicator}>
                <Icon name="cloud-off" size={16} color="#fff" />
                <Text style={styles.offlineText}>Offline</Text>
              </View>
            )}
            {lastSyncTime && (
              <Text style={styles.lastSyncText}>
                Last sync: {new Date(lastSyncTime).toLocaleTimeString()}
              </Text>
            )}
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#875A7B" style={styles.loader} />
          ) : (
            <FlatList
              data={filteredCustomers}
              renderItem={renderCustomerItem}
              keyExtractor={item => item.id.toString()}
              contentContainerStyle={styles.listContainer}
            />
          )}

          <CreateCustomerModal
            visible={showCreateModal}
            onClose={() => setShowCreateModal(false)}
            onCustomerCreated={handleCustomerCreated}
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '90%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  closeButton: {
    padding: 8,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 8,
    color: '#2c3e50',
  },
  createButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 5,
  },
  createButtonText: {
    color: 'white',
    fontWeight: '500',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#f5f5f5',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 40,
    backgroundColor: 'white',
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  listContainer: {
    paddingTop: 8,
  },
  customerItem: {
    backgroundColor: 'white',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  customerName: {
    fontSize: 16,
    color: '#2c3e50',
    marginBottom: 4,
  },
  customerAddress: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  routeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  routeLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  routeName: {
    fontSize: 14,
    color: '#3498db',
    fontWeight: '500',
  },
  outstandingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  outstandingLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  outstandingAmount: {
    fontSize: 14,
    color: '#e74c3c',
    fontWeight: '500',
  },
  loader: {
    marginTop: 20,
  },
  pendingCustomerItem: {
    backgroundColor: '#fff9e6',
  },
  customerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pendingBadge: {
    backgroundColor: '#ffd700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pendingText: {
    color: '#856404',
    fontSize: 12,
    fontWeight: '500',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  lastSyncText: {
    fontSize: 12,
    color: '#666',
    marginLeft: 8,
  },
});

export default CustomerListModal;