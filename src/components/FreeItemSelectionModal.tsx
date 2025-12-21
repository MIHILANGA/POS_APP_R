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
} from 'react-native';
import database from '../database';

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
}

interface FreeItemSelectionModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (selectedItems: SelectedFreeItem[]) => void;
  refundedProduct: Product | null;
  refundQuantity: number;
}

const FreeItemSelectionModal: React.FC<FreeItemSelectionModalProps> = ({
  visible,
  onClose,
  onConfirm,
  refundedProduct,
  refundQuantity,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [selectedItems, setSelectedItems] = useState<Map<number, SelectedFreeItem>>(new Map());
  const [loading, setLoading] = useState(false);
  const [categoryName, setCategoryName] = useState<string>('');

  const loadProductsFromCategory = useCallback(async () => {
    if (!refundedProduct) {
      return;
    }

    try {
      setLoading(true);
      const productsCollection = database.collections.get('products');
      
      // Parse category ID from refunded product
      let categoryId = null;
      let categName = '';
      if (refundedProduct.categ_id) {
        try {
          const categData = JSON.parse(refundedProduct.categ_id);
          categoryId = Array.isArray(categData) ? categData[0] : null;
          categName = Array.isArray(categData) && categData[1] ? categData[1] : 'Unknown Category';
        } catch (e) {
          console.warn('Failed to parse category:', e);
        }
      }

      console.log('🔍 Loading products from category:', categoryId, categName);
      setCategoryName(categName || 'All Products');

      // Get all products
      const allProducts = await productsCollection.query().fetch();

      let categoryProducts: Product[];

      // If no category found, show all products
      if (!categoryId) {
        console.warn('⚠️ Refunded product has no category - showing all products');
        categoryProducts = allProducts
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
      } else {
        // Filter by category - must match the refunded product's category ID
        console.log(`🔍 Filtering products with category ID: ${categoryId}`);
        categoryProducts = allProducts
          .filter((p: any) => {
            // First check pos_categ_ids (array of category IDs)
            if (p._raw.pos_categ_ids) {
              try {
                const posCategIds = JSON.parse(p._raw.pos_categ_ids);
                if (Array.isArray(posCategIds) && posCategIds.includes(categoryId)) {
                  return true;
                }
              } catch (e) {
                console.warn('Failed to parse pos_categ_ids:', e);
              }
            }
            
            // Then check categ_id (single category as [id, name])
            if (p._raw.categ_id) {
              try {
                const categData = JSON.parse(p._raw.categ_id);
                const pCategId = Array.isArray(categData) ? categData[0] : null;
                if (pCategId === categoryId) {
                  return true;
                }
              } catch (e) {
                console.warn('Failed to parse categ_id:', e);
              }
            }
            
            return false;
          })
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
          .filter(p => p.odoo_id && p.name && p.qty_available > 0); // Only products with stock
        
        console.log(`✅ Found ${categoryProducts.length} products in category "${categName}" (ID: ${categoryId})`);
      }

      setProducts(categoryProducts);
      setFilteredProducts(categoryProducts);
    } catch (error) {
      console.error('Error loading category products:', error);
      Alert.alert('Error', 'Failed to load products from category');
    } finally {
      setLoading(false);
    }
  }, [refundedProduct]);

  // Load products from same category when modal becomes visible
  useEffect(() => {
    if (visible && refundedProduct) {
      loadProductsFromCategory();
    }
  }, [visible, refundedProduct, loadProductsFromCategory]);

  // Filter products based on search query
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
    
    // Add refunded product at the top if it matches search and has stock
    if (refundedProduct && refundedProduct.qty_available > 0) {
      const matchesSearch = searchQuery.trim() === '' ||
        refundedProduct.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        refundedProduct.display_name.toLowerCase().includes(searchQuery.toLowerCase());
      
      if (matchesSearch) {
        // Remove refunded product from list if already there to avoid duplicates
        filtered = filtered.filter(p => p.odoo_id !== refundedProduct.odoo_id);
        // Add at the top
        filtered = [refundedProduct, ...filtered];
      }
    }
    
    setFilteredProducts(filtered);
  }, [searchQuery, products, refundedProduct]);

  const handleQuantityChange = (product: Product, change: number) => {
    const newSelectedItems = new Map(selectedItems);
    const currentItem = newSelectedItems.get(product.odoo_id);
    
    if (currentItem) {
      const newQuantity = Math.max(0, Math.min(product.qty_available, currentItem.quantity + change));
      
      if (newQuantity === 0) {
        newSelectedItems.delete(product.odoo_id);
      } else {
        newSelectedItems.set(product.odoo_id, { product, quantity: newQuantity });
      }
    } else if (change > 0) {
      newSelectedItems.set(product.odoo_id, { product, quantity: 1 });
    }
    
    setSelectedItems(newSelectedItems);
  };

  const handleConfirm = () => {
    if (selectedItems.size === 0) {
      Alert.alert('No Items Selected', 'Please select at least one free item or skip this step.');
      return;
    }

    // Allow any quantity selection - no validation needed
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
              Stock: {item.qty_available}
            </Text>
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
                  const qty = parseInt(text, 10) || 0;
                  if (qty >= 0 && qty <= item.qty_available) {
                    const newSelectedItems = new Map(selectedItems);
                    if (qty === 0) {
                      newSelectedItems.delete(item.odoo_id);
                    } else {
                      newSelectedItems.set(item.odoo_id, { product: item, quantity: qty });
                    }
                    setSelectedItems(newSelectedItems);
                  }
                }}
                keyboardType="numeric"
                maxLength={3}
              />
            ) : (
              <Text style={styles.quantityText}>{selectedQty}</Text>
            )}
            <TouchableOpacity
              style={[
                styles.quantityButton,
                selectedQty >= item.qty_available && styles.quantityButtonDisabled,
              ]}
              onPress={() => handleQuantityChange(item, 1)}
              disabled={selectedQty >= item.qty_available}
            >
              <Text style={[
                styles.quantityButtonText,
                selectedQty >= item.qty_available && styles.quantityButtonTextDisabled,
              ]}>+</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => handleQuantityChange(item, 1)}
          >
            <Text style={styles.addButtonText}>Add</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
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

        {/* Refunded Item Display */}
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
            <ActivityIndicator size="large" color="#007AFF" />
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
    backgroundColor: '#fff',
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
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
    color: '#666',
    marginTop: 2,
  },
  searchContainer: {
    backgroundColor: '#fff',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  searchInput: {
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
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
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  productItemSelected: {
    borderColor: '#C77BAD',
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
    borderRadius: 8,
    marginRight: 12,
  },
  placeholderImage: {
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e0e0e0',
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
    color: '#333',
    marginBottom: 4,
  },
  productPrice: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: '600',
  },
  productStock: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  quantityControls: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    padding: 4,
  },
  quantityButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#875A7B',
    borderRadius: 6,
  },
  quantityButtonText: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },
  quantityButtonDisabled: {
    backgroundColor: '#ccc',
  },
  quantityButtonTextDisabled: {
    color: '#999',
  },
  quantityText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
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
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: '#FFF',
    color: '#333',
  },
  addButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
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
    color: '#999',
    textAlign: 'center',
  },
  footer: {
    backgroundColor: '#fff',
    padding: 15,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  summaryContainer: {
    marginBottom: 10,
  },
  summaryText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    textAlign: 'center',
  },
  summarySubtext: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginTop: 4,
  },
  confirmButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  confirmButtonDisabled: {
    backgroundColor: '#ccc',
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
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C77BAD',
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
    color: '#333',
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
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#C77BAD',
    minWidth: 40,
    textAlign: 'center',
  },
  refundedBadge: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  refundedBadgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
});

export default FreeItemSelectionModal;
