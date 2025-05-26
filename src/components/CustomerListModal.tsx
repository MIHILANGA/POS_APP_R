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

interface Customer {
  id: number;
  name: string;
  address: string;
  outstanding: number;
}

interface CustomerListModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
}

const CustomerListModal = ({ visible, onClose, onSelectCustomer }: CustomerListModalProps) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Helper to get session info from AsyncStorage
  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    return { serverAddress, session_id };
  };

  // Fetch customers from Odoo
  const fetchCustomers = async () => {
    setLoading(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: [
              'id',
              'name',
              'street',
              'street2',
              'city',
              'credit',
              'total_due'
            ],
            domain: [['customer_rank', '>', 0]],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/search_read`, {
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
        const formattedCustomers = data.result.map((customer: any) => {
          // Format full address
          const addressParts = [
            customer.street,
            customer.street2,
            customer.city
          ].filter(Boolean);
          
          return {
            id: customer.id,
            name: customer.name,
            address: addressParts.join(', '),
            outstanding: customer.total_due || customer.credit || 0,
          };
        });
        setCustomers(formattedCustomers);
      }
    } catch (error) {
      console.error('Error fetching customers:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      fetchCustomers();
    }
  }, [visible]);

  const filteredCustomers = customers.filter(customer =>
    customer.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const renderCustomerItem = ({ item }: { item: Customer }) => (
    <TouchableOpacity
      style={styles.customerItem}
      onPress={() => onSelectCustomer(item)}
    >
      <Text style={styles.customerName}>{item.name}</Text>
      {item.address && (
        <Text style={styles.customerAddress}>{item.address}</Text>
      )}
      {item.outstanding > 0 && (
        <View style={styles.outstandingContainer}>
          <Text style={styles.outstandingLabel}>Outstanding :</Text>
          <Text style={styles.outstandingAmount}>Rs. {item.outstanding.toFixed(2)}</Text>
        </View>
      )}
    </TouchableOpacity>
  );

  const handleCustomerCreated = (newCustomer: any) => {
    const formattedCustomer = {
      id: newCustomer.id,
      name: newCustomer.name,
      address: [newCustomer.street, newCustomer.street2, newCustomer.city].filter(Boolean).join(', '),
      outstanding: newCustomer.credit || 0,
    };
    setCustomers(prev => [formattedCustomer, ...prev]);
    onSelectCustomer(formattedCustomer);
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
              <Icon name="close" size={24} color="#666" />
            </TouchableOpacity>
            <Text style={styles.title}>Customer List</Text>
            <TouchableOpacity 
              style={styles.createButton}
              onPress={() => setShowCreateModal(true)}
            >
              <Text style={styles.createButtonText}>Create</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchContainer}>
            <Icon name="search" size={24} color="#666" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search Customer..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
            <TouchableOpacity style={styles.gridViewButton}>
              <Icon name="grid-view" size={24} color="#666" />
            </TouchableOpacity>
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
  gridViewButton: {
    padding: 8,
    marginLeft: 8,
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
});

export default CustomerListModal; 