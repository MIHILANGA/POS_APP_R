import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, Alert, FlatList, Image, SafeAreaView, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useDispatch, useSelector } from 'react-redux';
import { setCurrentItems, setSessionInfo, clearOrder } from '../store/orderSlice';
import { RootState } from '../store/store';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

interface OdooProduct {
  id: number;
  name: string;
  display_name?: string;
  lst_price: number;
  standard_price: number;
  categ_id: [number, string];
  pos_categ_ids: number[];
  taxes_id: number[];
  barcode?: string;
  default_code?: string;
  to_weight: boolean;
  uom_id: [number, string];
  description_sale?: string;
  description?: string;
  product_tmpl_id: [number, string];
  tracking: string;
  write_date: string;
  available_in_pos: boolean;
  image_128?: string;
}

interface OrderItem extends OdooProduct {
  quantity: number;
  total: number;
}

interface POSCategory {
  id: number;
  name: string;
  parent_id: [number, string] | false;
  child_ids: number[];
  write_date: string;
  has_image: boolean;
  color: number;
  sequence: number;
  image_128?: string;
}

const ProductScreen = ({ route, navigation }: any) => {
  const { register, sessionId } = route.params;
  const dispatch = useDispatch();
  const currentItems = useSelector((state: RootState) => state.order.currentItems);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [cashCount, setCashCount] = useState('0');
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [products, setProducts] = useState<OdooProduct[]>([]);
  const [quantities, setQuantities] = useState<{ [id: number]: number }>({});
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [selectedProducts, setSelectedProducts] = useState<{ [id: number]: boolean }>({});
  const [categories, setCategories] = useState<POSCategory[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<OdooProduct | null>(null);
  const [quantityInput, setQuantityInput] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncPending, setSyncPending] = useState(false);

  // Update orderItems to use Redux state
  const orderItems = useMemo(() => {
    return products.filter(p => quantities[p.id] > 0).map(p => ({
      ...p,
      quantity: quantities[p.id],
      total: p.lst_price * quantities[p.id]
    }));
  }, [products, quantities]);

  // Effect to update Redux store when orderItems change
  useEffect(() => {
    dispatch(setCurrentItems(orderItems));
  }, [orderItems, dispatch]);

  // Save session info when component mounts
  useEffect(() => {
    dispatch(setSessionInfo({ sessionId, register }));
  }, [dispatch, sessionId, register]);

  // Load quantities from currentItems when component mounts
  useEffect(() => {
    if (currentItems.length > 0) {
      const loadedQuantities = currentItems.reduce((acc, item) => ({
        ...acc,
        [item.id]: item.quantity
      }), {});
      setQuantities(loadedQuantities);
    }
  }, []);

  const totalAmount = useMemo(() => {
    return orderItems.reduce((sum, item) => sum + item.total, 0);
  }, [orderItems]);

  // Helper to get login/session info from AsyncStorage
  const getSessionInfo = async (): Promise<{ serverAddress: string; session_id: string }> => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  };

  // Check network status
  useEffect(() => {
    const checkConnectivity = async () => {
      const state = await NetInfo.fetch();
      setIsOnline(state.isConnected ?? false);
    };

    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online && syncPending) {
        syncWithServer();
      }
    });

    checkConnectivity();
    return () => unsubscribe();
  }, [syncPending]);

  const loadLocalData = async () => {
    try {
      const localProducts = await AsyncStorage.getItem('localProducts');
      const localCategories = await AsyncStorage.getItem('localCategories');
      if (localProducts) {
        setProducts(JSON.parse(localProducts));
      }
      if (localCategories) {
        setCategories(JSON.parse(localCategories));
      }
    } catch (error) {
      console.error('Error loading local data:', error);
    }
  };

  const saveLocalData = async (products: OdooProduct[], categories: POSCategory[]) => {
    try {
      await AsyncStorage.setItem('localProducts', JSON.stringify(products));
      await AsyncStorage.setItem('localCategories', JSON.stringify(categories));
      await AsyncStorage.setItem('lastSync', new Date().toISOString());
    } catch (error) {
      console.error('Error saving local data:', error);
    }
  };

  const syncWithServer = async () => {
    if (!isOnline) {
      setSyncPending(true);
      return;
    }

    setLoadingProducts(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      
      // Fetch products
      const productData = await fetchProducts(serverAddress, session_id);
      if (productData.length > 0) {
        setProducts(productData);
      }

      // Fetch categories
      const categoryData = await fetchCategories(serverAddress, session_id);
      if (categoryData.length > 0) {
        setCategories(categoryData);
      }

      // Save to local storage
      await saveLocalData(productData, categoryData);
      setSyncPending(false);
    } catch (error) {
      console.error('Error syncing with server:', error);
      Alert.alert('Sync Error', 'Failed to sync with server. Using local data.');
    } finally {
      setLoadingProducts(false);
      setRefreshing(false);
    }
  };

  const fetchProducts = async (serverAddress: string, session_id: string) => {
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'product.product',
        method: 'search_read',
        args: [],
        kwargs: {
          domain: [
            ['available_in_pos', '=', true],
            ['sale_ok', '=', true],
            ['active', '=', true]
          ],
          fields: [
            'id', 'name', 'display_name', 'lst_price', 'standard_price',
            'categ_id', 'pos_categ_ids', 'taxes_id', 'barcode',
            'default_code', 'to_weight', 'uom_id', 'description_sale',
            'description', 'product_tmpl_id', 'tracking', 'write_date',
            'available_in_pos', 'image_128'
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await response.json();
    return data.result || [];
  };

  const fetchCategories = async (serverAddress: string, session_id: string) => {
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.category',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: ['id', 'name', 'parent_id', 'child_ids', 'write_date', 'has_image', 'color', 'sequence', 'image_128'],
          domain: [],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.category/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await response.json();
    return data.result || [];
  };

  // Initial load
  useEffect(() => {
    const initialize = async () => {
      setLoadingProducts(true);
      await loadLocalData(); // Load local data first
      await syncWithServer(); // Then try to sync with server
    };
    initialize();
  }, []);

  const onRefresh = React.useCallback(() => {
    setRefreshing(true);
    syncWithServer();
  }, []);

  // Filter products by selected category
  const filteredProducts = useMemo(() => {
    if (!selectedCategory) return products;
    
    const category = categories.find(c => c.id === selectedCategory);
    if (!category) return products;

    // Get all child categories
    const getChildCategories = (categoryId: number): number[] => {
      const category = categories.find(c => c.id === categoryId);
      if (!category) return [];
      return [categoryId, ...category.child_ids.flatMap(childId => getChildCategories(childId))];
    };

    const categoryIds = getChildCategories(selectedCategory);
    return products.filter(product => 
      product.pos_categ_ids?.some(catId => categoryIds.includes(catId))
    );
  }, [products, selectedCategory, categories]);

  const handleAdd = (id: number) => {
    setQuantities(q => ({ ...q, [id]: (q[id] || 0) + 1 }));
  };
  const handleRemove = (id: number) => {
    setQuantities(q => ({ ...q, [id]: Math.max((q[id] || 0) - 1, 0) }));
  };

  const handlePayment = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'Please select products before proceeding to payment.');
      return;
    }
    navigation.navigate('OrderLine', { 
      orderItems,
      totalAmount,
      cashierName: register.name.split(' ')[1]
    });
  };

  const handleReview = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'No products selected to review.');
      return;
    }
    setShowReviewModal(true);
  };

  // Handle closing register
  const handleCloseRegister = async () => {
    setClosing(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      // 1. post_closing_cash_details
      const postCashPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'post_closing_cash_details',
          args: [sessionId],
          kwargs: { counted_cash: parseFloat(cashCount) },
        },
        id: new Date().getTime(),
      };
      const postCashResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/post_closing_cash_details`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(postCashPayload),
        credentials: 'include',
      });
      const postCashData = await postCashResponse.json();
      if (postCashData.error) {
        Alert.alert('Error', postCashData.error.data && postCashData.error.data.message ? postCashData.error.data.message : 'Failed to post closing cash.');
        setClosing(false);
        return;
      }
      // 2. update_closing_control_state_session
      const updateNotePayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'update_closing_control_state_session',
          args: [sessionId, closeNote],
          kwargs: {},
        },
        id: new Date().getTime(),
      };
      const updateNoteResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/update_closing_control_state_session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(updateNotePayload),
        credentials: 'include',
      });
      const updateNoteData = await updateNoteResponse.json();
      if (updateNoteData.error) {
        Alert.alert('Error', updateNoteData.error.data && updateNoteData.error.data.message ? updateNoteData.error.data.message : 'Failed to update closing note.');
        setClosing(false);
        return;
      }
      // 3. close_session_from_ui
      const closeSessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'close_session_from_ui',
          args: [sessionId, []],
          kwargs: {},
        },
        id: new Date().getTime(),
      };
      const closeSessionResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/close_session_from_ui`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(closeSessionPayload),
        credentials: 'include',
      });
      const closeSessionData = await closeSessionResponse.json();
      if (closeSessionData.error || (closeSessionData.result && closeSessionData.result.successful === false)) {
        Alert.alert('Error', closeSessionData.error?.data?.message || closeSessionData.result?.message || 'Failed to close session.');
        setClosing(false);
        return;
      }
      
      // Clear the current order items and session info from Redux and AsyncStorage
      dispatch(clearOrder());
      setShowCloseModal(false);
      setClosing(false);
      Alert.alert('Success', 'Register closed successfully.', [
        { 
          text: 'OK', 
          onPress: () => navigation.reset({
            index: 0,
            routes: [{ name: 'Dashboard' }],
          })
        }
      ]);
    } catch (e) {
      Alert.alert('Error', 'Failed to close register.');
      setClosing(false);
    }
  };

  const handleProductPress = (product: OdooProduct) => {
    setSelectedProduct(product);
    setQuantityInput(quantities[product.id]?.toString() || '');
    setShowQuantityModal(true);
  };

  const handleQuantitySubmit = () => {
    if (selectedProduct) {
      const qty = parseInt(quantityInput) || 0;
      setQuantities(prev => ({
        ...prev,
        [selectedProduct.id]: qty
      }));
    }
    setShowQuantityModal(false);
  };

  const handleBackPress = () => {
    // If there are items in the cart, show confirmation
    if (currentItems.length > 0) {
      Alert.alert(
        'Unsaved Changes',
        'You have items in your cart. Are you sure you want to leave?',
        [
          { text: 'Cancel', style: 'cancel' },
          { 
            text: 'Leave', 
            style: 'destructive',
            onPress: () => {
              dispatch(clearOrder());
              navigation.reset({
                index: 0,
                routes: [{ name: 'Dashboard' }],
              });
            }
          },
        ]
      );
    } else {
      dispatch(clearOrder());
      navigation.reset({
        index: 0,
        routes: [{ name: 'Dashboard' }],
      });
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header Section */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity 
            style={styles.backButton} 
            onPress={handleBackPress}
          >
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.cashierName}>hi, {register.name.split(' ')[1]}</Text>
          {!isOnline && (
            <View style={styles.offlineIndicator}>
              <Icon name="cloud-off" size={16} color="#fff" />
              <Text style={styles.offlineText}>Offline</Text>
            </View>
          )}
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity 
            style={styles.orderSummaryButton} 
            onPress={() => setShowReviewModal(true)}
          >
            <Text style={styles.orderSummaryText}>T</Text>
            {orderItems.length > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{orderItems.length}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuIcon} onPress={() => setShowCloseModal(true)}>
            <Icon name="menu" size={24} color="#875A7B" />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.title}>Product Page</Text>
      {/* <Text style={styles.info}>Register: {register.name}</Text>
      <Text style={styles.info}>Session ID: {sessionId}</Text> */}

      {/* Categories */}
      <View style={styles.categoriesContainer}>
        <ScrollView 
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryGrid}
        >
          <TouchableOpacity
            style={[
              styles.categoryButton,
              !selectedCategory && styles.selectedCategory
            ]}
            onPress={() => setSelectedCategory(null)}
          >
            <Text style={[
              styles.categoryText,
              !selectedCategory && styles.selectedCategoryText
            ]}>
              All
            </Text>
          </TouchableOpacity>
          {categories.map((category) => (
            <TouchableOpacity
              key={category.id}
              style={[
                styles.categoryButton,
                selectedCategory === category.id && styles.selectedCategory
              ]}
              onPress={() => setSelectedCategory(category.id)}
            >
              {category.has_image && category.image_128 && (
                <Image
                  source={{ uri: `data:image/png;base64,${category.image_128}` }}
                  style={styles.categoryImage}
                />
              )}
              <Text style={[
                styles.categoryText,
                selectedCategory === category.id && styles.selectedCategoryText
              ]}>
                {category.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Product Grid */}
      {loadingProducts ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading products...</Text>
        </View>
      ) : !products || products.length === 0 ? (
        <View style={styles.noProductsContainer}>
          <Icon name="inventory" size={48} color="#ccc" />
          <Text style={styles.noProductsText}>No products found</Text>
          <TouchableOpacity style={styles.retryButton} onPress={onRefresh}>
            <Icon name="refresh" size={20} color="#875A7B" />
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={item => item.id.toString()}
          numColumns={2}
          contentContainerStyle={{ paddingBottom: 120 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() => handleProductPress(item)}
              style={[
                styles.productCard,
                quantities[item.id] > 0 && styles.selectedProduct
              ]}
            >
              {item.image_128 ? (
                <Image
                  source={{ uri: `data:image/png;base64,${item.image_128}` }}
                  style={styles.productImage}
                />
              ) : (
                <View style={styles.productImagePlaceholder} />
              )}
              <Text style={styles.productName}>{item.name}</Text>
              <Text style={styles.productPrice}>{item.lst_price} Rs</Text>
              <View style={styles.qtyRow}>
                <TouchableOpacity onPress={() => handleRemove(item.id)} style={styles.qtyButton}>
                  <Text style={styles.qtyButtonText}>-</Text>
                </TouchableOpacity>
                <Text style={styles.qtyText}>{quantities[item.id] || 0}</Text>
                <TouchableOpacity onPress={() => handleAdd(item.id)} style={styles.qtyButton}>
                  <Text style={styles.qtyButtonText}>+</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* Quantity Input Modal */}
      <Modal
        visible={showQuantityModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowQuantityModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.quantityModalContent}>
            <Text style={styles.modalTitle}>Enter Quantity</Text>
            <Text style={styles.productNameInModal}>{selectedProduct?.name}</Text>
            <TextInput
              style={styles.quantityInput}
              keyboardType="numeric"
              value={quantityInput}
              onChangeText={setQuantityInput}
              autoFocus
              selectTextOnFocus
            />
            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setShowQuantityModal(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.confirmButton]}
                onPress={handleQuantitySubmit}
              >
                <Text style={styles.confirmButtonText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bottom Navigation */}
      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.reviewButton} onPress={handleReview}>
          <Text style={styles.buttonText}>Review</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.paymentButton} onPress={handlePayment}>
          <Text style={styles.buttonText}>Payment</Text>
        </TouchableOpacity>
      </View>

      {/* Review Modal */}
      <Modal
        visible={showReviewModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowReviewModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.reviewModalContent}>
            <Text style={styles.modalTitle}>Order Review</Text>
            <FlatList
              data={orderItems}
              keyExtractor={item => item.id.toString()}
              renderItem={({ item }) => (
                <View style={styles.orderItem}>
                  <Text style={styles.orderItemName}>{item.name}</Text>
                  <Text style={styles.orderItemQty}>x{item.quantity}</Text>
                  <Text style={styles.orderItemPrice}>{item.total} Rs</Text>
                </View>
              )}
            />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total:</Text>
              <Text style={styles.totalAmount}>{totalAmount} Rs</Text>
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => setShowReviewModal(false)}
            >
              <Text style={styles.closeButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Closing Register Modal */}
      <Modal
        visible={showCloseModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowCloseModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Closing Register</Text>
            <Text style={styles.modalLabel}>Cash Count</Text>
            <TextInput
              style={styles.modalInput}
              keyboardType="numeric"
              value={cashCount}
              onChangeText={setCashCount}
              placeholder="Enter closing cash count"
              autoFocus
            />
            <Text style={styles.modalLabel}>Closing note</Text>
            <TextInput
              style={[styles.modalInput, { height: 60 }]}
              value={closeNote}
              onChangeText={setCloseNote}
              placeholder="Add a closing note..."
              multiline
            />
            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={[styles.closeButton, { flex: 1, marginRight: 8 }]}
                onPress={handleCloseRegister}
                disabled={closing || isNaN(parseFloat(cashCount))}
              >
                <Text style={styles.closeButtonText}>{closing ? 'Closing...' : 'Close Register'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cancelButton, { flex: 1 }]}
                onPress={() => setShowCloseModal(false)}
                disabled={closing}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const getColorFromNumber = (colorNumber: number): string => {
  const colors: { [key: number]: string } = {
    1: '4D4D4D',  // gray
    2: '875A7B',  // purple
    3: '8F8F8F',  // light gray
    4: '7C7BAD',  // blue
    5: '3388BB',  // light blue
    6: '4D8E4D',  // green
    7: 'B22222',  // red
    8: 'FF8C00',  // orange
    9: '009EFB',  // sky blue
    10: 'C77BAD', // pink
    11: '668B8B'  // aqua
  };
  return colors[colorNumber] || 'FFFFFF';
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  backButtonText: {
    fontSize: 16,
    color: '#875A7B',
    fontWeight: '500',
  },
  cashierName: {
    fontSize: 14,
    color: '#6c757d',
    marginLeft: 12,
  },
  menuIcon: {
    padding: 8,
    marginLeft: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#212529',
    marginTop: 16,
    marginBottom: 8,
    marginHorizontal: 16,
  },
  info: {
    fontSize: 14,
    color: '#6c757d',
    marginHorizontal: 16,
    marginBottom: 4,
  },
  categoriesContainer: {
    height: 54,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  categoryGrid: {
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  categoryButton: {
    height: 40,
    paddingHorizontal: 16,
    marginHorizontal: 4,
    borderRadius: 20,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  categoryImage: {
    width: 24,
    height: 24,
    marginRight: 8,
    borderRadius: 12,
  },
  selectedCategory: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  categoryText: {
    fontSize: 14,
    color: '#212529',
  },
  selectedCategoryText: {
    color: '#fff',
    fontWeight: '500',
  },
  orderSummaryButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f8a51d',
    justifyContent: 'center',
    alignItems: 'center',
  },
  orderSummaryText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#dc3545',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    alignItems: 'stretch',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#C77BAD',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 5,
    padding: 10,
    marginBottom: 12,
    backgroundColor: '#F9F9F9',
    fontSize: 16,
  },
  modalButtonRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  closeButton: {
    backgroundColor: '#C77BAD',
    padding: 15,
    borderRadius: 5,
    alignItems: 'center',
  },
  closeButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  cancelButton: {
    backgroundColor: '#E5E5E5',
    padding: 15,
    borderRadius: 5,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  productCard: {
    flex: 1,
    margin: 8,
    maxWidth: '47%',
    backgroundColor: '#fff',
    borderRadius: 10,
    alignItems: 'center',
    padding: 10,
    elevation: 2,
  },
  productImage: {
    width: 80,
    height: 80,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#eee',
  },
  productImagePlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#eee',
  },
  productName: {
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 4,
  },
  productPrice: {
    color: '#C77BAD',
    marginBottom: 8,
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  qtyButton: {
    backgroundColor: '#C77BAD',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginHorizontal: 8,
  },
  qtyButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  qtyText: {
    fontSize: 16,
    minWidth: 24,
    textAlign: 'center',
  },
  selectedProduct: {
    backgroundColor: '#f0f0f0',
    borderColor: '#C77BAD',
    borderWidth: 2,
  },
  bottomNav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    height: 60,
    backgroundColor: '#fff',
    elevation: 5,
  },
  reviewButton: {
    flex: 1,
    backgroundColor: '#4a90e2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  paymentButton: {
    flex: 1,
    backgroundColor: '#2c3e50',
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  reviewModalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    maxHeight: '80%',
  },
  orderItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  orderItemName: {
    flex: 2,
    fontSize: 16,
  },
  orderItemQty: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
  },
  orderItemPrice: {
    flex: 1,
    textAlign: 'right',
    fontSize: 16,
    fontWeight: 'bold',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
    paddingTop: 10,
    borderTopWidth: 2,
    borderTopColor: '#eee',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#C77BAD',
  },
  quantityModalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '80%',
    maxWidth: 300,
    alignItems: 'center',
  },
  productNameInModal: {
    fontSize: 16,
    color: '#666',
    marginBottom: 15,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    padding: 10,
    width: '100%',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 20,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 5,
    marginHorizontal: 5,
  },
  confirmButton: {
    backgroundColor: '#C77BAD',
  },
  confirmButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  noProductsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  noProductsText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#875A7B',
  },
  retryText: {
    marginLeft: 8,
    color: '#875A7B',
    fontSize: 14,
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
});

export default ProductScreen; 