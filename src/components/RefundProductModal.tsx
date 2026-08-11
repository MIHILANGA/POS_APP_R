import React, { useState, useEffect } from 'react';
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
} from 'react-native';
import { getAllProducts } from '../database/repo/ProductRepo';
import { ArrowLeftIcon, SearchIcon } from './common/SvgIcons';
import RefundReasonModal, { RefundReason } from './RefundReasonModal';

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
  originalQty?: number;
  originalPrice?: number;
  orderLineOdooId?: number;
  originalDiscount?: number | null;
}

interface RefundProductModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
  onConfirmSelection?: (selections: Array<{ product: Product, quantity: number, reason: RefundReason }>) => void;
  refundType: 'item' | 'cash';
  selectedOrder?: any;
  orderItems?: any[]; // Current items in OrderLineScreen
}

const RefundProductModal: React.FC<RefundProductModalProps> = ({
  visible,
  onClose,
  onSelectProduct,
  onConfirmSelection,
  refundType,
  selectedOrder,
  orderItems = [],
}) => {
  console.log('🔍 RefundProductModal rendered with props:', {
    visible,
    hasSelectedOrder: !!selectedOrder,
    selectedOrderId: selectedOrder?.id,
    selectedOrderOdooId: selectedOrder?.odooId,
    selectedOrderPosRef: selectedOrder?.posReference,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);

  // Multi-select state
  const [selectedItems, setSelectedItems] = useState<Array<{
    product: Product;
    quantity: number;
    reason: RefundReason;
  }>>([]);
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [showReasonModal, setShowReasonModal] = useState(false);
  const [currentProduct, setCurrentProduct] = useState<Product | null>(null);
  const [tempQuantity, setTempQuantity] = useState('');
  const [tempReason, setTempReason] = useState<RefundReason | null>(null);

  useEffect(() => {
    if (visible) {
      loadProducts();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      const timer = setTimeout(() => {
        setSelectedItems([]);
        setSearchQuery('');
        setShowQuantityModal(false);
        setShowReasonModal(false);
        setCurrentProduct(null);
        setTempQuantity('');
        setTempReason(null);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredProducts(products);
    } else {
      const filtered = products.filter(product =>
        product.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        product.display_name.toLowerCase().includes(searchQuery.toLowerCase())
      );
      setFilteredProducts(filtered);
    }
  }, [searchQuery, products]);

  const loadProducts = async () => {
    try {
      setLoading(true);

      console.log('🔍 RefundProductModal loadProducts called:', {
        hasSelectedOrder: !!selectedOrder,
        selectedOrderId: selectedOrder?.id,
        selectedOrderOdooId: selectedOrder?.odooId,
        orderLinesCount: selectedOrder?.orderLines?.length,
        orderLines: selectedOrder?.orderLines,
      });

      // If we have a selected order, show only its products
      if (selectedOrder && selectedOrder.orderLines && selectedOrder.orderLines.length > 0) {
        console.log('🔄 Loading products from selected order:', {
          orderId: selectedOrder.id,
          posReference: selectedOrder.posReference,
          orderLinesCount: selectedOrder.orderLines.length,
          sampleLine: selectedOrder.orderLines[0],
          sampleLineProductId: selectedOrder.orderLines[0]?.product_id,
          sampleLineOdooId: selectedOrder.orderLines[0]?.odoo_id,
        });

        // Get all products to match with order lines
        const allProducts = await getAllProducts();

        // Create lookup maps by numeric odoo_id and string id for quick lookup
        const productMapByOdooId = new Map<number, any>();
        const productMapById = new Map<string, any>();
        allProducts.forEach(p => {
          if (p.odoo_id) productMapByOdooId.set(Number(p.odoo_id), p);
          if (p.id) productMapById.set(String(p.id), p);
        });

        // Map order lines to product objects
        const productList = selectedOrder.orderLines
          .map((line: any) => {
            const rawProductId = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
            const numericProductId = typeof rawProductId === 'number' ? rawProductId : parseInt(rawProductId, 10);
            const lineProductName = Array.isArray(line.product_id)
              ? line.product_id[1]
              : (line.product_name || line.full_product_name || (line.name && !line.name.startsWith('Order ') ? line.name : 'Unknown Product'));

            const product = (!isNaN(numericProductId) ? productMapByOdooId.get(numericProductId) : null) ||
                            productMapById.get(String(rawProductId));

            const actualDiscount = line.discount ?? line.lineDiscountPercentage ?? null;

            if (product) {
              console.log('🔍 Mapping order line to matched product:', {
                lineProductId: line.product_id,
                matchedProduct: product.name,
                lineQty: line.qty,
                linePriceUnit: line.price_unit,
              });
            } else {
              console.log('⚠️ Product not found in local DB, creating fallback product from line:', {
                lineProductId: line.product_id,
                lineProductName: lineProductName,
              });
            }

            const finalOdooId = product?.odoo_id || (!isNaN(numericProductId) ? numericProductId : 0);
            const finalName = product?.name || lineProductName || 'Returned Product';

            return {
              id: product?.id || `temp_${finalOdooId || Date.now()}`,
              odoo_id: finalOdooId,
              name: finalName,
              display_name: product?.display_name || finalName,
              lst_price: line.price_unit || product?.lst_price || 0,
              image_128: product?.image_128 || undefined,
              tracking: product?.tracking || 'none',
              qty_available: line.qty || product?.qty_available || 0,
              categ_id: product?.categ_id,
              originalQty: line.qty,
              originalPrice: line.originalPrice || line.price_unit,
              orderLineOdooId: line.odoo_id,
              originalDiscount: actualDiscount,
            };
          })
          .filter((p: Product | null): p is Product => p !== null);

        console.log('✅ Loaded products from order:', {
          productsCount: productList.length,
          productNames: productList.map((p: Product) => p.name),
        });

        setProducts(productList);
        setFilteredProducts(productList);
      } else {
        // Fallback: Load all products
        console.log('⚠️ No selected order, loading all products');
        const allProducts = await getAllProducts();
        const productList = allProducts
          .filter(product => product.odoo_id && product.name)
          .map(product => ({
            id: product.id,
            odoo_id: product.odoo_id!,
            name: product.name!,
            display_name: product.display_name || product.name!,
            lst_price: product.lst_price || 0,
            image_128: product.image_128 || undefined,
            tracking: product.tracking || 'none',
            qty_available: product.qty_available || 0,
            categ_id: product.categ_id,
          }));
        setProducts(productList);
        setFilteredProducts(productList);
      }
    } catch (error) {
      console.error('❌ Error loading products for refund:', error);
      Alert.alert('Error', 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  const handleProductSelect = (product: Product) => {
    console.log('🔍 Product selected in RefundProductModal:', {
      productId: product.odoo_id,
      productName: product.name,
      orderLineOdooId: product.orderLineOdooId,
      originalQty: product.originalQty,
      originalPrice: product.originalPrice,
    });

    // Check if we're using batch selection mode
    if (onConfirmSelection && selectedOrder) {
      // Open quantity modal for multi-select
      setCurrentProduct(product);
      setTempQuantity(product.originalQty?.toString() || '1');
      setTempReason(null);
      setShowQuantityModal(true);
    } else {
      // Single product selection mode (old behavior)
      onSelectProduct(product);
      onClose();
      setSearchQuery('');
    }
  };

  const handleQuantityConfirm = () => {
    if (!currentProduct) return;

    const quantity = parseFloat(tempQuantity);
    if (isNaN(quantity) || quantity <= 0) {
      Alert.alert('Invalid Quantity', 'Please enter a valid quantity');
      return;
    }

    setShowQuantityModal(false);
    setShowReasonModal(true);
  };

  const handleReasonConfirm = (reason: RefundReason) => {
    if (!currentProduct) return;

    const quantity = parseFloat(tempQuantity);
    setTempReason(reason);

    // Check if product already selected
    const existingIndex = selectedItems.findIndex(item => item.product.odoo_id === currentProduct.odoo_id);

    if (existingIndex >= 0) {
      const newItems = [...selectedItems];
      newItems[existingIndex] = {
        product: currentProduct,
        quantity,
        reason: reason,
      };
      setSelectedItems(newItems);
    } else {
      setSelectedItems([...selectedItems, {
        product: currentProduct,
        quantity,
        reason: reason,
      }]);
    }

    setShowReasonModal(false);
    setCurrentProduct(null);
    setTempQuantity('');
    setTempReason(null);
  };

  const handleRemoveItem = (productId: number) => {
    setSelectedItems(selectedItems.filter(item => item.product.odoo_id !== productId));
  };

  const handleConfirm = () => {
    if (selectedItems.length === 0) {
      Alert.alert('No Items Selected', 'Please select at least one item to refund');
      return;
    }

    if (onConfirmSelection) {
      onConfirmSelection(selectedItems);
    }

    setSelectedItems([]);
    setSearchQuery('');
    onClose();
  };

  const isProductSelected = (productId: number) => {
    return selectedItems.some(item => item.product.odoo_id === productId);
  };

  const getReasonLabel = (reason: RefundReason): string => {
    const reasonMap: Record<RefundReason, string> = {
      'expired': 'Expired',
      'factory_damage': 'Factory Damage',
      'finished_good': 'Finished Good',
      'transport_damage': 'Transport Damage',
    };
    return reasonMap[reason] || reason;
  };

  const renderProductItem = ({ item }: { item: Product }) => {
    const isSelected = isProductSelected(item.odoo_id);
    const selectedItem = selectedItems.find(si => si.product.odoo_id === item.odoo_id);

    // Calculate quantity already in the current order
    const inCartQty = (orderItems || [])
      .filter(ol => Number(ol.id || ol.productId) === Number(item.odoo_id))
      .reduce((sum, ol) => sum + (ol.quantity || 0), 0);

    // Adjusted available quantity
    const adjustedQty = Math.max(0, item.qty_available - inCartQty);

    return (
      <TouchableOpacity
        style={[styles.productItem, isSelected && styles.productItemSelected]}
        onPress={() => handleProductSelect(item)}
      >
        {isSelected && (
          <View style={styles.selectedBadge}>
            <Text style={styles.selectedBadgeText}>✓</Text>
          </View>
        )}
        <View style={styles.productImageContainer}>
          {item.image_128 ? (
            <Image
              source={{ uri: `data:image/png;base64,${item.image_128}` }}
              style={styles.productImage}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.placeholderImage}>
              <Text style={styles.placeholderText}>No Image</Text>
            </View>
          )}
        </View>
        <View style={styles.productDetails}>
          <Text style={styles.productName} numberOfLines={2}>
            {item.name}
          </Text>
          {selectedItem && (
            <Text style={styles.selectedQuantityText}>
              Qty: {selectedItem.quantity} • {getReasonLabel(selectedItem.reason)}
            </Text>
          )}
          {item.originalPrice !== undefined ? (
            <Text style={styles.productPrice}>
              Price: Rs.{item.originalPrice.toFixed(2)}
            </Text>
          ) : (
            <Text style={styles.productPrice}>
              Rs.{item.lst_price.toFixed(2)}
            </Text>
          )}
          {item.tracking && item.tracking !== 'none' && (
            <Text style={styles.trackingInfo}>
              Tracking: {item.tracking}
            </Text>
          )}
          {item.originalQty !== undefined ? (
            <View>
              <Text style={styles.originalQtyText}>
                Original Qty: {item.originalQty}
              </Text>
              {inCartQty > 0 && (
                <Text style={[styles.qtyAvailable, { color: '#C0394A' }]}>
                  In Order: {inCartQty} (Actual Available: {adjustedQty})
                </Text>
              )}
            </View>
          ) : (
            <Text style={styles.qtyAvailable}>
              Available: {adjustedQty} {inCartQty > 0 ? `(${inCartQty} in order)` : ''}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.backButton}>
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {selectedOrder
              ? `Refund from ${selectedOrder.posReference || selectedOrder.pos_reference || 'Order'}`
              : `Select Product for ${refundType === 'item' ? 'Item Refund' : 'Cash Refund'}`
            }
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <SearchIcon width={20} height={20} color="#6B7280" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search products..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
            />
          </View>
        </View>

        <View style={styles.content}>
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.loadingText}>Loading products...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredProducts}
              keyExtractor={(item) => item.id}
              renderItem={renderProductItem}
              showsVerticalScrollIndicator={false}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>
                    {searchQuery ? 'No products found' :
                      selectedOrder ? `No products in order ${selectedOrder.posReference || ''}` :
                        'No products available'}
                  </Text>
                  {selectedOrder && !searchQuery && (
                    <Text style={styles.emptySubText}>
                      Order Lines: {selectedOrder.orderLines?.length || 0}
                    </Text>
                  )}
                </View>
              }
            />
          )}
        </View>

        {/* Selected Items Footer */}
        {selectedItems.length > 0 && onConfirmSelection && (
          <View style={styles.selectedFooter}>
            <View style={styles.selectedHeader}>
              <Text style={styles.selectedHeaderText}>
                {selectedItems.length} Item(s) Selected
              </Text>
              <TouchableOpacity onPress={() => setSelectedItems([])}>
                <Text style={styles.clearAllText}>Clear All</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.confirmButton}
              onPress={handleConfirm}
            >
              <Text style={styles.confirmButtonText}>
                Confirm Refund ({selectedItems.length} items)
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Quantity Input Modal */}
      <Modal
        visible={showQuantityModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowQuantityModal(false)}
      >
        <View style={styles.quantityModalOverlay}>
          <View style={styles.quantityModalContainer}>
            <Text style={styles.quantityModalTitle}>
              {currentProduct?.name}
            </Text>

            <Text style={styles.inputLabel}>Quantity to Refund</Text>
            <TextInput
              style={styles.quantityInput}
              value={tempQuantity}
              onChangeText={(text) => setTempQuantity(text.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder="Enter quantity"
              autoFocus
            />

            <View style={styles.quantityModalButtons}>
              <TouchableOpacity
                style={styles.quantityModalCancelButton}
                onPress={() => {
                  setShowQuantityModal(false);
                  setCurrentProduct(null);
                  setTempQuantity('');
                }}
              >
                <Text style={styles.quantityModalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.quantityModalConfirmButton}
                onPress={handleQuantityConfirm}
              >
                <Text style={styles.quantityModalConfirmText}>Next</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Refund Reason Selection Modal */}
      <RefundReasonModal
        visible={showReasonModal}
        onClose={() => {
          setShowReasonModal(false);
          setCurrentProduct(null);
          setTempQuantity('');
        }}
        onConfirm={handleReasonConfirm}
        refundType={refundType}
        productName={currentProduct?.name}
      />
    </Modal>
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
    padding: 16,
    backgroundColor: '#875A7B',
    paddingTop: 50,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 40,
  },
  searchContainer: {
    padding: 16,
    backgroundColor: '#fff',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9FB',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 16,
    color: '#2F2F2F',
  },
  content: {
    flex: 1,
    backgroundColor: '#fff',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#6B7280',
  },
  productItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    backgroundColor: '#fff',
    position: 'relative',
  },
  productItemSelected: {
    backgroundColor: '#e8f5e9',
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  selectedBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#4F9D69',
    borderRadius: 18,
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  selectedBadgeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  selectedQuantityText: {
    fontSize: 13,
    color: '#4F9D69',
    fontWeight: '600',
    marginBottom: 4,
  },
  originalQtyText: {
    fontSize: 12,
    color: '#875A7B',
  },
  productImageContainer: {
    marginRight: 12,
  },
  productImage: {
    width: 60,
    height: 60,
    borderRadius: 14,
  },
  placeholderImage: {
    width: 60,
    height: 60,
    borderRadius: 14,
    backgroundColor: '#F3EEF2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    fontSize: 10,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  productDetails: {
    flex: 1,
  },
  productName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  productPrice: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#875A7B',
    marginBottom: 4,
  },
  trackingInfo: {
    fontSize: 12,
    color: '#875A7B',
    marginBottom: 2,
  },
  qtyAvailable: {
    fontSize: 12,
    color: '#6B7280',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 8,
  },
  selectedFooter: {
    backgroundColor: '#FAF9FB',
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
    padding: 16,
  },
  selectedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  selectedHeaderText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  clearAllText: {
    fontSize: 14,
    color: '#C0394A',
    fontWeight: '600',
  },
  confirmButton: {
    backgroundColor: '#875A7B',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  quantityModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quantityModalContainer: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 24,
    width: '80%',
    maxWidth: 400,
  },
  quantityModalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 16,
    textAlign: 'center',
  },
  inputLabel: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 8,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    marginBottom: 20,
  },
  quantityModalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  quantityModalCancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#E3DCE1',
    alignItems: 'center',
  },
  quantityModalCancelText: {
    color: '#2F2F2F',
    fontSize: 16,
    fontWeight: '600',
  },
  quantityModalConfirmButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#875A7B',
    alignItems: 'center',
  },
  quantityModalConfirmText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  footer: {
    padding: 16,
    backgroundColor: '#FAF9FB',
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  footerText: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    fontStyle: 'italic',
  },
});

export default RefundProductModal;



