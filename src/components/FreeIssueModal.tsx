import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { 
  ArrowLeftIcon,
  GiftIcon,
  GridIcon,
  TagIcon,
  PackageIcon,
  CheckCircleIcon,
  CheckIcon
} from './common/SvgIcons';

interface FreeIssueItem {
  id: number;
  name: string;
  image_128?: string;
  quantity: number;
  categ_id: [number, string];
}

interface Category {
  id: number;
  name: string;
  items: FreeIssueItem[];
}

interface FreeIssueList {
  id: number;
  name: string;
  line_ids: number[];
}

interface FreeIssueModalProps {
  visible: boolean;
  onClose: () => void;
  onApplyFreeItems: (items: FreeIssueItem[]) => void;
}

interface SavedSelectionState {
  listId: string;
  selectedItems: { [categoryId: number]: number };
}

const FreeIssueModal = ({ visible, onClose, onApplyFreeItems }: FreeIssueModalProps) => {
  const [loading, setLoading] = useState(false);
  const [freeIssueLists, setFreeIssueLists] = useState<FreeIssueList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedItems, setSelectedItems] = useState<{ [categoryId: number]: number }>({});

  useEffect(() => {
    if (visible) {
      fetchFreeIssueLists();
      loadSavedSelection();
    }
  }, [visible]);

  const fetchFreeIssueLists = async () => {
    setLoading(true);
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'free.issue',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'line_ids'],
            domain: [['active', '=', true]],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue/search_read`, {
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
        setFreeIssueLists(data.result);
        if (data.result.length > 0) {
          setSelectedListId(data.result[0].id.toString());
          fetchFreeItems(data.result[0].id);
        }
      }
    } catch (error) {
      console.error('Error fetching free issue lists:', error);
      Alert.alert('Error', 'Failed to load free issue lists');
    } finally {
      setLoading(false);
    }
  };

  const fetchFreeItems = async (listId: number) => {
    setLoading(true);
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'free.issue.line',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'description', 'product_ids', 'min_quantity', 'free_quantity'],
            domain: [['free_issue_id', '=', listId]],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`, {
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
        // Fetch product details for each line
        const productIds = data.result.flatMap((line: any) => line.product_ids);
        const productPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.product',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'image_128', 'categ_id'],
              domain: [['id', 'in', productIds]],
            },
          },
          id: new Date().getTime(),
        };

        const productResponse = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(productPayload),
          credentials: 'include',
        });

        const productData = await productResponse.json();
        if (productData.result) {
          // Group products by category
          const groupedProducts: { [key: number]: Category } = {};
          
          productData.result.forEach((product: any) => {
            const item: FreeIssueItem = {
              id: product.id,
              name: product.name,
              image_128: product.image_128,
              quantity: data.result.find((line: any) => 
                line.product_ids.includes(product.id)
              )?.free_quantity || 0,
              categ_id: product.categ_id,
            };

            const categId = product.categ_id[0];
            if (!groupedProducts[categId]) {
              groupedProducts[categId] = {
                id: categId,
                name: product.categ_id[1],
                items: [],
              };
            }
            groupedProducts[categId].items.push(item);
          });

          setCategories(Object.values(groupedProducts));
          setSelectedItems({});
        }
      }
    } catch (error) {
      console.error('Error fetching free items:', error);
      Alert.alert('Error', 'Failed to load free items');
    } finally {
      setLoading(false);
    }
  };

  const loadSavedSelection = async () => {
    try {
      const savedSelection = await AsyncStorage.getItem('freeItemSelection');
      if (savedSelection) {
        const { listId, selectedItems: savedItems } = JSON.parse(savedSelection) as SavedSelectionState;
        setSelectedListId(listId);
        setSelectedItems(savedItems);
        if (listId) {
          fetchFreeItems(parseInt(listId));
        }
      }
    } catch (error) {
      console.error('Error loading saved selection:', error);
    }
  };

  const saveSelection = async (listId: string, items: { [categoryId: number]: number }) => {
    try {
      const selectionState: SavedSelectionState = {
        listId,
        selectedItems: items
      };
      await AsyncStorage.setItem('freeItemSelection', JSON.stringify(selectionState));
    } catch (error) {
      console.error('Error saving selection:', error);
    }
  };

  const handleListChange = (itemValue: string) => {
    setSelectedListId(itemValue);
    setSelectedItems({});
    saveSelection(itemValue, {});
    fetchFreeItems(parseInt(itemValue));
  };

  const handleItemSelect = (itemId: number, categoryId: number) => {
    const newSelectedItems = { ...selectedItems };
    
    // If this item is already selected, unselect it
    if (selectedItems[categoryId] === itemId) {
      delete newSelectedItems[categoryId];
    } else {
      // Select this item for this category
      newSelectedItems[categoryId] = itemId;
    }
    
    setSelectedItems(newSelectedItems);
    saveSelection(selectedListId, newSelectedItems);
  };

  const handleApply = () => {
    const selectedItemsList = categories.flatMap(category => 
      category.items.filter(item => selectedItems[category.id] === item.id)
    );
    
    if (selectedItemsList.length === 0) {
      Alert.alert('Error', 'Please select at least one free item');
      return;
    }
    onApplyFreeItems(selectedItemsList);
    AsyncStorage.removeItem('freeItemSelection');
    onClose();
  };

  const handleClose = () => {
    if (Object.keys(selectedItems).length === 0) {
      AsyncStorage.removeItem('freeItemSelection');
    }
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.backButton}>
              <ArrowLeftIcon width={24} height={24} color="#000" />
            </TouchableOpacity>
            <View style={styles.titleContainer}>
              <GiftIcon width={24} height={24} color="#875A7B" />
              <Text style={styles.title}>Free Items Available</Text>
            </View>
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#875A7B" style={styles.loader} />
          ) : (
            <>
              <View style={styles.pickerContainer}>
                <View style={styles.labelContainer}>
                  <GridIcon width={20} height={20} color="#666" />
                  <Text style={styles.label}>Select Free Issue List:</Text>
                </View>
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={selectedListId}
                    onValueChange={handleListChange}
                    style={styles.picker}
                  >
                    {freeIssueLists.map(list => (
                      <Picker.Item 
                        key={list.id} 
                        label={list.name} 
                        value={list.id.toString()} 
                      />
                    ))}
                  </Picker>
                </View>
              </View>

              <ScrollView style={styles.itemsContainer}>
                {categories.map(category => (
                  <View key={category.id} style={styles.categorySection}>
                    <View style={styles.categoryTitleContainer}>
                      <TagIcon width={20} height={20} color="#875A7B" />
                      <Text style={styles.categoryTitle}>{category.name}</Text>
                    </View>
                    <View style={styles.itemsGrid}>
                      {category.items.map(item => (
                        <TouchableOpacity
                          key={item.id}
                          style={[
                            styles.itemCard,
                            selectedItems[category.id] === item.id && styles.selectedItemCard
                          ]}
                          onPress={() => handleItemSelect(item.id, category.id)}
                        >
                          {item.image_128 ? (
                            <Image
                              source={{ uri: `data:image/png;base64,${item.image_128}` }}
                              style={styles.itemImage}
                            />
                          ) : (
                            <View style={styles.placeholderImage}>
                              <PackageIcon width={40} height={40} color="#ccc" />
                            </View>
                          )}
                          <Text style={styles.itemName} numberOfLines={2}>
                            {item.name}
                          </Text>
                          <Text style={styles.freeQty}>
                            Free Qty - {item.quantity}
                          </Text>
                          {selectedItems[category.id] === item.id && (
                            <View style={styles.selectedOverlay}>
                              <CheckCircleIcon width={24} height={24} color="#fff" />
                            </View>
                          )}
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ))}
              </ScrollView>

              <View style={styles.footer}>
                <TouchableOpacity
                  style={[
                    styles.applyButton,
                    Object.keys(selectedItems).length === 0 && styles.disabledButton
                  ]}
                  onPress={handleApply}
                  disabled={Object.keys(selectedItems).length === 0}
                >
                  <CheckIcon width={20} height={20} color="#fff" />
                  <Text style={styles.applyButtonText}>Apply Selected Items</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    flex: 1,
    backgroundColor: '#fff',
    marginTop: 50,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: {
    padding: 8,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 8,
    color: '#2c3e50',
  },
  pickerContainer: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 16,
    fontWeight: '500',
    marginLeft: 8,
    color: '#2c3e50',
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    backgroundColor: '#f9f9f9',
  },
  picker: {
    height: 50,
  },
  itemsContainer: {
    flex: 1,
    padding: 16,
  },
  categorySection: {
    marginBottom: 20,
  },
  categoryTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 12,
  },
  categoryTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#875A7B',
    marginLeft: 8,
  },
  itemsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
  },
  itemCard: {
    width: '30%',
    marginHorizontal: '1.5%',
    marginBottom: 12,
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dee2e6',
    position: 'relative',
  },
  selectedItemCard: {
    borderColor: '#875A7B',
    backgroundColor: '#f8f4f8',
  },
  itemImage: {
    width: 80,
    height: 80,
    borderRadius: 4,
    marginBottom: 8,
  },
  placeholderImage: {
    width: 80,
    height: 80,
    borderRadius: 4,
    backgroundColor: '#f8f9fa',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  itemName: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 4,
  },
  freeQty: {
    fontSize: 12,
    color: '#875A7B',
    fontWeight: '500',
  },
  selectedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(135, 90, 123, 0.3)',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  footer: {
    padding: 16,
    backgroundColor: 'rgba(135, 90, 123, 0.8)',
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  applyButton: {
    padding: 12,
    borderRadius: 4,
    backgroundColor: '#875A7B',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  applyButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '500',
    marginLeft: 8,
  },
  disabledButton: {
    backgroundColor: '#ccc',
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
  },
});

export default FreeIssueModal; 