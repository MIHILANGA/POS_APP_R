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
  categ_id?: string; // Category information for filtering free items
  originalQty?: number; // Original quantity from order line
  originalPrice?: number; // Original price from order line
  orderLineOdooId?: number; // Critical: Odoo ID of the original order line
}

interface RefundProductModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
  onConfirmSelection?: (selections: Array<{product: Product, quantity: number, reason: string}>) => void; // New: batch selection
  refundType: 'item' | 'cash';
  selectedOrder?: any; // The order selected for refund with its order lines
}

const RefundProductModal: React.FC<RefundProductModalProps> = ({
  visible,
  onClose,
  onSelectProduct,
  onConfirmSelection,
  refundType,
  selectedOrder,
}) => {
  // 🔍 Debug: Log what prop we receive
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
  const [showQuantityModal, setShowQuantityModal]= useState(false);
  const [showReasonModal, setShowReasonModal] = useState(false);
  const [currentProduct, setCurrentProduct] = useState<Product | null>(null);
  const [tempQuantity, setTempQuantity] = useState('');
  const [tempReason, setTempReason] = useState<RefundReason | null>(null);

  // Load products when modal becomes visible
  useEffect(() => {
    if (visible && selectedOrder) {
      loadProducts();
    }
  }, [visible]);

  // Reset state only when modal closes (not when selectedOrder changes)
  useEffect(() => {
    if (!visible) {
      // Small delay to ensure modal is fully closed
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

  // Filter products based on search query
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
      
      // � Debug log to check selectedOrder prop
      console.log('🔍 RefundProductModal loadProducts called:', {
        hasSelectedOrder: !!selectedOrder,
        selectedOrderId: selectedOrder?.id,
        selectedOrderOdooId: selectedOrder?.odooId,
        orderLinesCount: selectedOrder?.orderLines?.length,
        orderLines: selectedOrder?.orderLines,
      });
      
      // �🔄 If we have a selected order, show only its products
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
        
        // Create a map of odoo_id to product for quick lookup
        const productMap = new Map(
          allProducts
            .filter(p => p.odoo_id)
            .map(p => [p.odoo_id, p])
        );
        
        // Map order lines to product objects
        const productList = selectedOrder.orderLines
          .map((line: any) => {
            const product = productMap.get(line.product_id);
            if (product) {
              console.log('🔍 Mapping order line to product:', {
                lineProductId: line.product_id,
                lineOdooId: line.odoo_id,
                lineOdooIdType: typeof line.odoo_id,
                lineQty: line.qty,
                linePriceUnit: line.price_unit,
                lineDiscount: line.discount, // 🔥 LOG THE DISCOUNT
                lineDiscountType: typeof line.discount,
                lineDiscountPercentage: line.lineDiscountPercentage,
                productFound: !!product,
                productName: product.name,
              });
              
              // 🔥 Capture the actual discount value
              const actualDiscount = line.discount ?? line.lineDiscountPercentage ?? null;
              console.log('🔥 Captured discount for', line.product_name || 'product', ':', actualDiscount);
              
              return {
                id: product.id,
                odoo_id: product.odoo_id!,
                name: product.name || line.product_name || 'Unknown Product',
                display_name: product.display_name || product.name || line.product_name || 'Unknown Product',
                lst_price: line.price_unit || product.lst_price || 0,
                image_128: product.image_128 || undefined,
                tracking: product.tracking || 'none',
                qty_available: line.qty || product.qty_available || 0,
                categ_id: product.categ_id,
                // Include original order line data
                originalQty: line.qty,
                originalPrice: line.originalPrice || line.price_unit,
                orderLineOdooId: line.odoo_id, // This is critical!
                originalDiscount: actualDiscount, // 🔥 Use null instead of 0 when no discount
              };
            } else {
              console.warn('⚠️ Product not found in local database:', {
                lineProductId: line.product_id,
                lineProductName: line.product_name,
                lineOdooId: line.odoo_id,
                lineQty: line.qty,
                availableProductIds: Array.from(productMap.keys()).slice(0, 5),
              });
            }
            return null;
          })
          .filter((p): p is Product => p !== null);
        
        console.log('✅ Loaded products from order:', {
          productsCount: productList.length,
          productNames: productList.map(p => p.name),
          productsWithOdooIds: productList.map(p => ({
            name: p.name,
            odoo_id: p.odoo_id,
            orderLineOdooId: p.orderLineOdooId,
            hasOrderLineOdooId: !!p.orderLineOdooId,
          })),
        });
        
        setProducts(productList);
        setFilteredProducts(productList);
      } else {
        // Fallback: Load all products (original behavior)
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
    
    // Open quantity modal for multi-select
    setCurrentProduct(product);
    setTempQuantity(product.originalQty?.toString() || '1');
    setTempReason(null);
    setShowQuantityModal(true);
  };

  const handleQuantityConfirm = () => {
    if (!currentProduct) return;
    
    const quantity = parseFloat(tempQuantity);
    if (isNaN(quantity) || quantity <= 0) {
      Alert.alert('Invalid Quantity', 'Please enter a valid quantity');
      return;
    }
    
    // Close quantity modal and open reason modal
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
      // Update existing selection
      const newItems = [...selectedItems];
      newItems[existingIndex] = {
        product: currentProduct,
        quantity,
        reason: reason,
      };
      setSelectedItems(newItems);
    } else {
      // Add new selection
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
    
    // Reset state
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
            <Text style={styles.originalQtyText}>
              Original Qty: {item.originalQty}
            </Text>
          ) : (
            <Text style={styles.qtyAvailable}>
              Available: {item.qty_available}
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
        {/* Header */}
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

        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <SearchIcon width={20} height={20} color="#666" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search products..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
            />
          </View>
        </View>

        {/* Products List */}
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
        {selectedItems.length > 0 && (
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
              onChangeText={setTempQuantity}
              keyboardType="numeric"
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
    backgroundColor: '#f5f5f5',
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
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 16,
    color: '#333',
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
    color: '#666',
  },
  productItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    backgroundColor: '#fff',
  },
  productImageContainer: {
    marginRight: 12,
  },
  productImage: {
    width: 60,
    height: 60,
    borderRadius: 8,
  },
  placeholderImage: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    fontSize: 10,
    color: '#999',
    textAlign: 'center',
  },
  productDetails: {
    flex: 1,
  },
  productName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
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
    color: '#007bff',
    marginBottom: 2,
  },
  qtyAvailable: {
    fontSize: 12,
    color: '#666',
  },
  originalQtyText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#28a745',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 14,
    color: '#aaa',
    textAlign: 'center',
    marginTop: 8,
  },
  footer: {
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderTopWidth: 1,
    borderTopColor: '#dee2e6',
  },
  footerText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    fontStyle: 'italic',
  },
  productItemSelected: {
    backgroundColor: '#e8f5e9',
    borderLeftWidth: 4,
    borderLeftColor: '#4caf50',
  },
  selectedBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#4caf50',
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  selectedBadgeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  selectedQuantityText: {
    fontSize: 12,
    color: '#4caf50',
    fontWeight: '600',
    marginTop: 2,
  },
  selectedFooter: {
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#dee2e6',
    padding: 16,
  },
  selectedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  selectedHeaderText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#212529',
  },
  clearAllText: {
    fontSize: 14,
    color: '#dc3545',
    fontWeight: '500',
  },
  confirmButton: {
    backgroundColor: '#875A7B',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  quantityModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quantityModalContainer: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 24,
    width: '85%',
    maxWidth: 400,
  },
  quantityModalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212529',
    marginBottom: 20,
    textAlign: 'center',
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#212529',
    marginBottom: 8,
    marginTop: 8,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
    marginBottom: 12,
  },
  reasonInput: {
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
    height: 80,
    textAlignVertical: 'top',
  },
  quantityModalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  quantityModalCancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ced4da',
    alignItems: 'center',
  },
  quantityModalCancelText: {
    fontSize: 15,
    color: '#666',
    fontWeight: '500',
  },
  quantityModalConfirmButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#875A7B',
    alignItems: 'center',
  },
  quantityModalConfirmText: {
    fontSize: 15,
    color: '#fff',
    fontWeight: '600',
  },
});

export default RefundProductModal;
