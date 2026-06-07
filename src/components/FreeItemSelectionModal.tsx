import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import { CloseIcon, CheckIcon } from './common/SvgIcons';

interface Product {
  id: string;
  odoo_id: number;
  name: string;
  display_name: string;
  lst_price: number;
  image_128?: string;
  tracking: string;
  qty_available: number;
  categ_id?: string;
}

interface SelectedFreeItem {
  product: Product;
  quantity: number;
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  pack_lot_ids?: any[];
}

interface LotInfo {
  id: number;
  name: string;
  quantity: number;
  product_id: number;
  expiration_date: string | null;
}

interface FreeItemSelectionModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (selectedItems: SelectedFreeItem[]) => void;
  refundedProduct: Product | null;
  refundQuantity: number;
  orderItems?: any[]; // Current items in OrderLineScreen
}

const FreeItemSelectionModal: React.FC<FreeItemSelectionModalProps> = ({
  visible,
  onClose,
  onConfirm,
  refundedProduct,
  refundQuantity,
  orderItems = [],
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [selectedItems, setSelectedItems] = useState<Map<number, SelectedFreeItem>>(new Map());
  const [loading, setLoading] = useState(false);
  const [categoryName, setCategoryName] = useState<string>('');

  // Lot Selection State
  const [showLotModal, setShowLotModal] = useState(false);
  const [selectedLot, setSelectedLot] = useState<LotInfo | null>(null);
  const [availableLots, setAvailableLots] = useState<LotInfo[]>([]);
  const [selectedFreeItemForLot, setSelectedFreeItemForLot] = useState<Product | null>(null);

  // Quantity Modal State (for tracked items)
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [quantityInput, setQuantityInput] = useState('1');
  const [maxQuantityForTracked, setMaxQuantityForTracked] = useState(0);

  const fetchLotsForProduct = useCallback(async (productId: number) => {
    try {
      const lotsCollection = database.collections.get('product_lots');
      const allLots = await lotsCollection
        .query(Q.where('product_id', productId))
        .fetch();

      const filteredLots: LotInfo[] = allLots
        .map((lot: any) => {
          const lotId = (lot._raw as any).odoo_id || (lot._raw as any).id;
          const lotQty = (lot._raw as any).quantity || 0;

          // Deduct lot quantity already in cart
          const cartLotQty = (orderItems || [])
            .filter(ol => (ol as any).lot_id === lotId)
            .reduce((sum, ol) => sum + ol.quantity, 0);

          return {
            id: lotId,
            name: (lot._raw as any).name,
            quantity: Math.max(0, lotQty - cartLotQty),
            product_id: (lot._raw as any).product_id,
            expiration_date: (lot._raw as any).expiration_date || null,
          };
        })
        .filter(l => l.quantity > 0);

      if (filteredLots.length > 0) {
        setAvailableLots(filteredLots);
        setSelectedLot(filteredLots[0]);
      } else {
        setAvailableLots([]);
        setSelectedLot(null);
        Alert.alert('No Lots Available', 'All available lots for this product are already in the order.');
      }
    } catch (error) {
      console.error('Error fetching lots:', error);
      setAvailableLots([]);
      setSelectedLot(null);
    }
  }, [orderItems]);

  const loadProductsFromCategory = useCallback(async () => {
    if (!refundedProduct) {
      return;
    }

    try {
      setLoading(true);
      const productsCollection = database.collections.get('products');

      console.log('🔍 Loading all available products');
      setCategoryName('All Products');

      const allProducts = await productsCollection.query().fetch();

      const availableProducts: Product[] = allProducts
        .map((p: any) => ({
          id: p._raw.id,
          odoo_id: p._raw.odoo_id,
          name: p._raw.name,
          display_name: p._raw.display_name || p._raw.name,
          lst_price: p._raw.lst_price || 0,
          image_128: p._raw.image_128,
          tracking: p._raw.tracking || 'none',
          qty_available: p._raw.qty_available || 0,
          categ_id: p._raw.categ_id,
        }))
        .filter(p => p.odoo_id && p.name && p.qty_available > 0);

      console.log(`✅ Found ${availableProducts.length} available products`);

      setProducts(availableProducts);
      setFilteredProducts(availableProducts);
    } catch (error) {
      console.error('Error loading products:', error);
      Alert.alert('Error', 'Failed to load products');
    } finally {
      setLoading(false);
    }
  }, [refundedProduct]);

  useEffect(() => {
    if (visible && refundedProduct) {
      loadProductsFromCategory();
    }
  }, [visible, refundedProduct, loadProductsFromCategory]);

  useEffect(() => {
    let filtered: Product[] = [];

    if (searchQuery.trim() === '') {
      filtered = products;
    } else {
      filtered = products.filter(product =>
        product.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        product.display_name.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    if (refundedProduct && refundedProduct.qty_available > 0) {
      const matchesSearch = searchQuery.trim() === '' ||
        refundedProduct.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        refundedProduct.display_name.toLowerCase().includes(searchQuery.toLowerCase());

      if (matchesSearch) {
        filtered = filtered.filter(p => p.odoo_id !== refundedProduct.odoo_id);
        filtered = [refundedProduct, ...filtered];
      }
    }

    setFilteredProducts(filtered);
  }, [searchQuery, products, refundedProduct]);

  const handleLotConfirm = () => {
    if (selectedFreeItemForLot && selectedLot) {
      setShowLotModal(false);

      // Calculate max allowed quantity (adjusted available)
      const inCartQty = (orderItems || [])
        .filter(ol => Number(ol.id || ol.productId) === Number(selectedFreeItemForLot.odoo_id))
        .reduce((sum, ol) => sum + (ol.quantity || 0), 0);

      const adjustedAvailable = Math.max(0, selectedFreeItemForLot.qty_available - inCartQty);
      const maxQty = Math.min(adjustedAvailable, selectedLot.quantity);

      setMaxQuantityForTracked(maxQty);
      setQuantityInput('1');
      setShowQuantityModal(true);
    }
  };

  const handleQuantityConfirm = () => {
    const qty = parseInt(quantityInput, 10);
    if (!selectedFreeItemForLot || !selectedLot || isNaN(qty) || qty <= 0 || qty > maxQuantityForTracked) {
      Alert.alert('Invalid Quantity', `Please enter a quantity between 1 and ${maxQuantityForTracked}`);
      return;
    }

    const newSelectedItems = new Map(selectedItems);
    newSelectedItems.set(selectedFreeItemForLot.odoo_id, {
      product: selectedFreeItemForLot,
      quantity: qty,
      lot_id: selectedLot.id,
      lot_name: selectedLot.name,
      lot_qty_available: selectedLot.quantity,
      pack_lot_ids: [{
        lot_id: selectedLot.id,
        lot_name: selectedLot.name,
        quantity: qty,
      }]
    });

    setSelectedItems(newSelectedItems);
    setShowQuantityModal(false);
    setSelectedFreeItemForLot(null);
    setSelectedLot(null);
  };

  const handleQuantityChange = async (product: Product, change: number) => {
    // Calculate quantity already in the current order
    const inCartQty = (orderItems || [])
      .filter(ol => Number(ol.id || ol.productId) === Number(product.odoo_id))
      .reduce((sum, ol) => sum + (ol.quantity || 0), 0);

    // Adjusted available quantity for new selection
    const adjustedAvailable = Math.max(0, product.qty_available - inCartQty);

    const newSelectedItems = new Map(selectedItems);
    const currentItem = newSelectedItems.get(product.odoo_id);

    if (currentItem) {
      if (product.tracking && product.tracking !== 'none') {
        const newQuantity = currentItem.quantity + change;
        if (newQuantity <= 0) {
          newSelectedItems.delete(product.odoo_id);
        } else {
          if (change > 0) {
            Alert.alert('Selection exists', 'This item is already selected. Remove and re-add if you need a different quantity or lot.');
            return;
          }
          newSelectedItems.delete(product.odoo_id);
        }
      } else {
        const newQuantity = Math.max(0, Math.min(adjustedAvailable, currentItem.quantity + change));

        if (newQuantity === 0) {
          newSelectedItems.delete(product.odoo_id);
        } else {
          newSelectedItems.set(product.odoo_id, { product, quantity: newQuantity });
        }
      }
    } else if (change > 0) {
      if (adjustedAvailable > 0) {
        if (product.tracking && product.tracking !== 'none') {
          setSelectedFreeItemForLot(product);
          await fetchLotsForProduct(product.odoo_id);
          setShowLotModal(true);
          return;
        }
        newSelectedItems.set(product.odoo_id, { product, quantity: 1 });
      } else {
        Alert.alert('Out of Stock', `All available stock for ${product.name} is already in the order.`);
      }
    }

    setSelectedItems(newSelectedItems);
  };

  const handleConfirm = () => {
    if (selectedItems.size === 0) {
      Alert.alert('No Items Selected', 'Please select at least one free item or skip this step.');
      return;
    }

    onConfirm(Array.from(selectedItems.values()));
    setSelectedItems(new Map());
    setSearchQuery('');
  };

  const handleSkip = () => {
    setSelectedItems(new Map());
    setSearchQuery('');
    onClose();
  };

  const getTotalSelectedQuantity = () => {
    return Array.from(selectedItems.values()).reduce((sum, item) => sum + item.quantity, 0);
  };

  const renderProductItem = ({ item }: { item: Product }) => {
    const selectedItem = selectedItems.get(item.odoo_id);
    const isSelected = !!selectedItem;
    const selectedQty = selectedItem?.quantity || 0;
    const isRefundedItem = refundedProduct?.odoo_id === item.odoo_id;

    // Calculate quantity already in the current order
    const inCartQty = (orderItems || [])
      .filter(ol => Number(ol.id || ol.productId) === Number(item.odoo_id))
      .reduce((sum, ol) => sum + (ol.quantity || 0), 0);

    // Adjusted available quantity
    const adjustedQty = Math.max(0, item.qty_available - inCartQty);

    return (
      <View style={[
        styles.productItem,
        isSelected && styles.productItemSelected,
        isRefundedItem && styles.refundedProductItem,
      ]}>
        <View style={styles.productInfo}>
          {item.image_128 ? (
            <Image
              source={{ uri: `data:image/png;base64,${item.image_128}` }}
              style={styles.productImage}
              resizeMode="contain"
            />
          ) : (
            <View style={[styles.productImage, styles.placeholderImage]}>
              <Text style={styles.placeholderText}>📦</Text>
            </View>
          )}
          <View style={styles.productDetails}>
            <View style={styles.productNameRow}>
              <Text style={styles.productName} numberOfLines={2}>
                {item.name}
              </Text>
              {isRefundedItem && (
                <View style={styles.refundedBadge}>
                  <Text style={styles.refundedBadgeText}>REFUNDED</Text>
                </View>
              )}
            </View>
            <Text style={styles.productPrice}>
              Price: Rs. {item.lst_price.toFixed(2)}
            </Text>
            <Text style={styles.productStock}>
              Stock: {adjustedQty} {inCartQty > 0 ? `(${inCartQty} in order)` : ''}
            </Text>
            {isSelected && selectedItem.lot_name && (
              <Text style={styles.lotInfoText}>
                Lot: {selectedItem.lot_name}
              </Text>
            )}
          </View>
        </View>

        {isSelected ? (
          <View style={styles.quantityControls}>
            <TouchableOpacity
              style={styles.quantityButton}
              onPress={() => handleQuantityChange(item, -1)}
            >
              <Text style={styles.quantityButtonText}>-</Text>
            </TouchableOpacity>
            {isRefundedItem ? (
              <TextInput
                style={styles.quantityInput}
                value={selectedQty.toString()}
                onChangeText={(text) => {
                  const filteredText = text.replace(/[^0-9]/g, '');
                  const qty = parseInt(filteredText, 10) || 0;
                  if (qty >= 0 && qty <= adjustedQty) {
                    const newSelectedItems = new Map(selectedItems);
                    if (qty === 0) {
                      newSelectedItems.delete(item.odoo_id);
                    } else {
                      newSelectedItems.set(item.odoo_id, { product: item, quantity: qty });
                    }
                    setSelectedItems(newSelectedItems);
                  }
                }}
                keyboardType="number-pad"
                maxLength={3}
              />
            ) : (
              <Text style={styles.quantityText}>{selectedQty}</Text>
            )}
            <TouchableOpacity
              style={[
                styles.quantityButton,
                selectedQty >= adjustedQty && styles.quantityButtonDisabled,
              ]}
              onPress={() => handleQuantityChange(item, 1)}
              disabled={selectedQty >= adjustedQty}
            >
              <Text style={[
                styles.quantityButtonText,
                selectedQty >= adjustedQty && styles.quantityButtonTextDisabled,
              ]}>+</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={[
              styles.addButton,
              adjustedQty <= 0 && styles.quantityButtonDisabled
            ]}
            onPress={() => handleQuantityChange(item, 1)}
            disabled={adjustedQty <= 0}
          >
            <Text style={[
              styles.addButtonText,
              adjustedQty <= 0 && styles.quantityButtonTextDisabled
            ]}>Add</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <>
      <Modal
        visible={visible}
        animationType="slide"
        transparent={false}
        onRequestClose={handleSkip}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity onPress={handleSkip} style={styles.backButton}>
              <Text style={styles.backButtonText}>← Skip</Text>
            </TouchableOpacity>
            <View style={styles.headerCenter}>
              <Text style={styles.headerTitle}>Select Free Items</Text>
              <Text style={styles.headerSubtitle}>
                {categoryName ? `Category: ${categoryName}` : 'Choose replacement items for refund'}
              </Text>
            </View>
            <View style={styles.backButton} />
          </View>

          <View style={styles.refundedItemContainer}>
            <Text style={styles.refundedItemLabel}>Refunded Item:</Text>
            <Text style={styles.refundedItemText}>
              {refundedProduct?.name || 'Unknown'}
            </Text>
            <View style={styles.refundQtyRow}>
              <Text style={styles.refundedItemLabel}>Refund Quantity: </Text>
              <Text style={styles.refundQtyValue}>{refundQuantity}</Text>
            </View>
            <Text style={styles.refundedItemNote}>
              Select any quantity of free replacement items
            </Text>
          </View>

          <View style={styles.searchContainer}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search products..."
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
            </View>
          ) : (
            <FlatList
              data={filteredProducts}
              keyExtractor={item => item.id}
              renderItem={renderProductItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>
                    {searchQuery ? 'No products found' : 'No products available in this category'}
                  </Text>
                </View>
              }
            />
          )}

          <View style={styles.footer}>
            <View style={styles.summaryContainer}>
              <Text style={styles.summaryText}>
                Selected: {getTotalSelectedQuantity()} items
              </Text>
              <Text style={styles.summarySubtext}>
                (Refund: {refundQuantity} items)
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.confirmButton,
                selectedItems.size === 0 && styles.confirmButtonDisabled,
              ]}
              onPress={handleConfirm}
              disabled={selectedItems.size === 0}>
              <Text style={styles.confirmButtonText}>
                Confirm Selection ({selectedItems.size} product{selectedItems.size !== 1 ? 's' : ''})
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <LotSelectionModal
        visible={showLotModal}
        onClose={() => {
          setShowLotModal(false);
          setSelectedFreeItemForLot(null);
          setSelectedLot(null);
          setAvailableLots([]);
        }}
        product={selectedFreeItemForLot}
        availableLots={availableLots}
        selectedLot={selectedLot}
        onLotSelect={setSelectedLot}
        onConfirm={handleLotConfirm}
      />

      <QuantitySelectionModal
        visible={showQuantityModal}
        onClose={() => {
          setShowQuantityModal(false);
          setSelectedFreeItemForLot(null);
          setQuantityInput('1');
        }}
        product={selectedFreeItemForLot}
        maxQuantity={maxQuantityForTracked}
        availableStock={selectedLot?.quantity}
        currentQuantity={quantityInput}
        onQuantityChange={setQuantityInput}
        onConfirm={handleQuantityConfirm}
      />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F5F8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  backButton: {
    width: 60,
  },
  backButtonText: {
    fontSize: 16,
    color: '#875A7B',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  searchContainer: {
    backgroundColor: '#fff',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  searchInput: {
    backgroundColor: '#F7F5F8',
    borderRadius: 14,
    padding: 10,
    fontSize: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: 10,
  },
  productItem: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  productItemSelected: {
    borderColor: '#875A7B',
    backgroundColor: '#F8E8F3',
  },
  refundedProductItem: {
    borderColor: '#875A7B',
    backgroundColor: '#F0E8ED',
  },
  productInfo: {
    flexDirection: 'row',
    flex: 1,
    alignItems: 'center',
  },
  productImage: {
    width: 50,
    height: 50,
    borderRadius: 14,
    marginRight: 12,
  },
  placeholderImage: {
    backgroundColor: '#F3EEF2',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  placeholderText: {
    fontSize: 24,
  },
  productDetails: {
    flex: 1,
  },
  productNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  productName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  productPrice: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: '600',
  },
  productStock: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  quantityControls: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F5F8',
    borderRadius: 14,
    padding: 4,
  },
  quantityButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#875A7B',
    borderRadius: 18,
  },
  quantityButtonText: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },
  quantityButtonDisabled: {
    backgroundColor: '#D0C6CC',
  },
  quantityButtonTextDisabled: {
    color: '#9CA3AF',
  },
  quantityText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginHorizontal: 12,
    minWidth: 30,
    textAlign: 'center',
  },
  quantityInput: {
    fontSize: 18,
    fontWeight: 'bold',
    marginHorizontal: 12,
    minWidth: 50,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: '#FFF',
    color: '#2F2F2F',
  },
  addButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 14,
  },
  addButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  footer: {
    backgroundColor: '#fff',
    padding: 15,
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  summaryContainer: {
    marginBottom: 10,
  },
  summaryText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    textAlign: 'center',
  },
  summarySubtext: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 4,
  },
  confirmButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  confirmButtonDisabled: {
    backgroundColor: '#D0C6CC',
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  refundedItemContainer: {
    backgroundColor: '#F8E8F3',
    padding: 12,
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#875A7B',
  },
  refundedItemLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#875A7B',
    marginBottom: 4,
  },
  refundedItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  refundedItemNote: {
    fontSize: 12,
    color: '#875A7B',
    fontStyle: 'italic',
    marginTop: 4,
  },
  refundQtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 4,
  },
  refundQtyValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#875A7B',
    backgroundColor: '#FFF',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#875A7B',
    minWidth: 40,
    textAlign: 'center',
  },
  refundedBadge: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 16,
    marginLeft: 8,
  },
  refundedBadgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  lotInfoText: {
    fontSize: 12,
    color: '#875A7B',
    fontWeight: '600',
    marginTop: 2,
  },
  lotModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lotModalContent: {
    backgroundColor: '#FFF',
    borderRadius: 18,
    width: '90%',
    maxWidth: 400,
    padding: 20,
  },
  lotModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    paddingBottom: 10,
  },
  lotModalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  lotCloseButton: {
    padding: 4,
  },
  productNameInLotModal: {
    fontSize: 16,
    fontWeight: '600',
    color: '#875A7B',
    marginBottom: 20,
  },
  lotSelectionContainer: {
    marginBottom: 20,
  },
  lotSerialLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 8,
  },
  dropdownButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#FAF9FB',
  },
  dropdownButtonText: {
    fontSize: 15,
    color: '#2F2F2F',
  },
  dropdownContent: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 12,
    backgroundColor: '#FFF',
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EEF2',
  },
  selectedDropdownItem: {
    backgroundColor: '#F8E8F3',
  },
  lotItemContent: {
    flex: 1,
  },
  lotName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  lotQuantity: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  lotExpiry: {
    fontSize: 12,
    color: '#875A7B',
    marginTop: 2,
  },
  selectedLotText: {
    color: '#875A7B',
  },
  lotModalButtonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  lotCancelButton: {
    flex: 1,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    alignItems: 'center',
  },
  lotCancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6B7280',
  },
  lotConfirmButton: {
    flex: 1,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#875A7B',
    alignItems: 'center',
  },
  lotConfirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFF',
  },
  noLotsText: {
    fontSize: 14,
    color: '#C0394A',
    textAlign: 'center',
    marginBottom: 20,
    fontStyle: 'italic',
  },
  quantityInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  stockLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#875A7B',
  },
});

const QuantitySelectionModal = React.memo(({
  visible,
  onClose,
  product,
  maxQuantity,
  availableStock,
  currentQuantity,
  onQuantityChange,
  onConfirm,
}: {
  visible: boolean;
  onClose: () => void;
  product: Product | null;
  maxQuantity: number;
  availableStock?: number | null;
  currentQuantity: string;
  onQuantityChange: (quantity: string) => void;
  onConfirm: () => void;
}) => {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.lotModalOverlay}>
        <View style={styles.lotModalContent}>
          <View style={styles.lotModalHeader}>
            <Text style={styles.lotModalTitle}>Select Quantity</Text>
            <TouchableOpacity onPress={onClose} style={styles.lotCloseButton}>
              <CloseIcon width={24} height={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <Text style={styles.productNameInLotModal}>
            {product?.name}
          </Text>

          <View style={styles.lotSelectionContainer}>
            <View style={styles.quantityInfoRow}>
              <Text style={styles.lotSerialLabel}>
                Qty (Max: {maxQuantity}):
              </Text>
              {availableStock !== undefined && availableStock !== null && (
                <Text style={styles.stockLabel}>
                  Lot Available: {availableStock}
                </Text>
              )}
            </View>
            <TextInput
              style={styles.quantityInput}
              value={currentQuantity}
              onChangeText={(text) => onQuantityChange(text.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder={`Enter quantity (1-${maxQuantity})`}
              maxLength={3}
              autoFocus
            />
          </View>

          <View style={styles.lotModalButtonRow}>
            <TouchableOpacity
              style={styles.lotCancelButton}
              onPress={onClose}
            >
              <Text style={styles.lotCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.lotConfirmButton,
                (!currentQuantity || parseInt(currentQuantity, 10) <= 0) && { opacity: 0.5 },
              ]}
              onPress={onConfirm}
              disabled={!currentQuantity || parseInt(currentQuantity, 10) <= 0}
            >
              <Text style={styles.lotConfirmButtonText}>Confirm</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
});

const LotSelectionModal = React.memo(({
  visible,
  onClose,
  product,
  availableLots,
  selectedLot,
  onLotSelect,
  onConfirm,
}: {
  visible: boolean;
  onClose: () => void;
  product: Product | null;
  availableLots: LotInfo[];
  selectedLot: LotInfo | null;
  onLotSelect: (lot: LotInfo) => void;
  onConfirm: () => void;
}) => {
  const [showLotDropdown, setShowLotDropdown] = useState(false);

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.lotModalOverlay}>
        <View style={styles.lotModalContent}>
          <View style={styles.lotModalHeader}>
            <Text style={styles.lotModalTitle}>Select Lot/Serial</Text>
            <TouchableOpacity onPress={onClose} style={styles.lotCloseButton}>
              <CloseIcon width={24} height={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <Text style={styles.productNameInLotModal}>
            {product?.name}
          </Text>

          {availableLots.length > 0 ? (
            <View style={styles.lotSelectionContainer}>
              <Text style={styles.lotSerialLabel}>Lot/Serial Number:</Text>
              <TouchableOpacity
                style={styles.dropdownButton}
                onPress={() => setShowLotDropdown(!showLotDropdown)}
              >
                <Text style={styles.dropdownButtonText}>
                  {selectedLot ? `${selectedLot.name} (Qty: ${selectedLot.quantity})` : 'Select Lot/Serial'}
                </Text>
                <Icon
                  name={showLotDropdown ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                  size={24}
                  color="#6B7280"
                />
              </TouchableOpacity>

              {showLotDropdown && (
                <View style={styles.dropdownContent}>
                  <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled={true}>
                    {availableLots.map((lot, index) => (
                      <TouchableOpacity
                        key={lot.id}
                        style={[
                          styles.dropdownItem,
                          selectedLot?.id === lot.id && styles.selectedDropdownItem,
                          index === availableLots.length - 1 && { borderBottomWidth: 0 },
                        ]}
                        onPress={() => {
                          onLotSelect(lot);
                          setShowLotDropdown(false);
                        }}
                      >
                        <View style={styles.lotItemContent}>
                          <Text style={[
                            styles.lotName,
                            selectedLot?.id === lot.id && styles.selectedLotText,
                          ]}>
                            {lot.name}
                          </Text>
                          <Text style={[
                            styles.lotQuantity,
                            selectedLot?.id === lot.id && styles.selectedLotText,
                          ]}>
                            Available: {lot.quantity}
                          </Text>
                        </View>
                        {selectedLot?.id === lot.id && (
                          <CheckIcon width={20} height={20} color="#875A7B" />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>
          ) : (
            <Text style={styles.noLotsText}>No lots available for this product</Text>
          )}

          <View style={styles.lotModalButtonRow}>
            <TouchableOpacity
              style={styles.lotCancelButton}
              onPress={onClose}
            >
              <Text style={styles.lotCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.lotConfirmButton,
                !selectedLot && { opacity: 0.5 },
              ]}
              onPress={onConfirm}
              disabled={!selectedLot}
            >
              <Text style={styles.lotConfirmButtonText}>Confirm</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
});

export default FreeItemSelectionModal;



