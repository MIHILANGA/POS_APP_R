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
import FreeIssueService from '../services/FreeIssueService';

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

interface FreeIssueRuleGroup {
  ruleId: number;
  ruleDescription: string;
  freeQty: number;
  products: FreeIssueItem[];
}

interface FreeIssueModalProps {
  visible: boolean;
  onClose: () => void;
  onApplyFreeItems: (items: FreeIssueItem[]) => void;
  orderLines: { productId: number; quantity: number }[];
}

interface SavedSelectionState {
  listId: string;
  selectedItems: { [categoryId: number]: number };
}

const FreeIssueModal = ({ visible, onClose, onApplyFreeItems, orderLines }: FreeIssueModalProps) => {
  const [loading, setLoading] = useState(false);
  const [freeIssueLists, setFreeIssueLists] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<number | null>(null);
  const [ruleGroups, setRuleGroups] = useState<FreeIssueRuleGroup[]>([]);
  const [selectedItems, setSelectedItems] = useState<{ [ruleId: number]: number }>({});
  const [allRules, setAllRules] = useState<any[]>([]);

  // Fetch all free issue lists and rules on modal open
  useEffect(() => {
    if (!visible) return;
    const fetchListsAndRules = async () => {
      setLoading(true);
      try {
        const { lists, rules } = await FreeIssueService.getFreeIssueDataWithFallback();
        setFreeIssueLists(lists);
        setSelectedListId(lists.length > 0 ? lists[0].id : null);
        // Store all rules for later use
        setAllRules(rules);
      } catch (error) {
        setFreeIssueLists([]);
        setSelectedListId(null);
        setAllRules([]);
      } finally {
        setLoading(false);
      }
    };
    fetchListsAndRules();
  }, [visible]);

  // Fetch rules for selected list and filter by orderLines
  useEffect(() => {
    if (!selectedListId || !visible) {
      setRuleGroups([]);
      return;
    }

    const fetchRulesAndProducts = async () => {
      setLoading(true);
      try {
        const safeOrderLines = Array.isArray(orderLines) ? orderLines : [];
        // Filter rules for selected list
        const rulesForList = allRules.filter((rule: any) => {
          const ruleListId = Array.isArray(rule.free_issue_id) ? rule.free_issue_id[0] : rule.free_issue_id;
          return ruleListId === selectedListId;
        });

        const qualifyingRules = rulesForList.map((line: any) => {
          const productIds = Array.isArray(line.product_ids) ? line.product_ids.map(Number) : [];
          const totalQty = safeOrderLines.filter(ol => productIds.includes(Number(ol.productId))).reduce((sum, ol) => sum + ol.quantity, 0);
          const timesSatisfied = Math.floor(totalQty / line.min_quantity);
          return { ...line, totalQty, timesSatisfied, totalFreeQty: timesSatisfied * line.free_quantity };
        })
        .filter((rule: any) =>
          rule.timesSatisfied > 0 &&
          safeOrderLines.some(ol => Array.isArray(rule.product_ids) && rule.product_ids.map(Number).includes(Number(ol.productId)))
        );

        // Get all product IDs from qualifying rules
        const allProductIds = qualifyingRules.flatMap((line: any) => 
          Array.isArray(line.product_ids) ? line.product_ids.map(Number) : []
        );

        if (allProductIds.length === 0) {
          setRuleGroups([]);
          setSelectedItems({});
          setLoading(false);
          return;
        }

        // Fetch product details using FreeIssueService
        const products = await FreeIssueService.getProductDetails(allProductIds);

        if (products.length > 0) {
          const ruleGroups: FreeIssueRuleGroup[] = qualifyingRules.map((line: any) => {
            const ruleProducts = products
              .filter((p: any) => Array.isArray(line.product_ids) && line.product_ids.map(Number).includes(Number(p.id)))
              .map((product: any) => ({
                id: product.id,
                name: product.name,
                image_128: product.image_128,
                quantity: line.totalFreeQty,
                categ_id: product.categ_id,
              }));

            return {
              ruleId: line.id,
              ruleDescription: line.description,
              freeQty: line.totalFreeQty,
              products: ruleProducts,
            };
          });

          setRuleGroups(ruleGroups);
          setSelectedItems({});
        }
      } catch (error) {
        console.error('Error processing rules:', error);
        setRuleGroups([]);
      } finally {
        setLoading(false);
      }
    };

    fetchRulesAndProducts();
  }, [selectedListId, visible, orderLines, allRules]);

  // Handler for list change
  const handleListChange = (itemValue: number) => {
    setSelectedListId(itemValue);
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
  };

  const handleApply = () => {
    const selectedItemsList = ruleGroups.flatMap(group => 
      group.products.filter(item => selectedItems[group.ruleId] === item.id)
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
                    selectedValue={selectedListId ?? undefined}
                    onValueChange={handleListChange}
                    style={styles.picker}
                  >
                    {freeIssueLists.map(list => (
                      <Picker.Item 
                        key={list.id} 
                        label={list.name} 
                        value={list.id} 
                      />
                    ))}
                  </Picker>
                </View>
              </View>

              <ScrollView style={styles.itemsContainer}>
                {ruleGroups.map(group => (
                  <View key={group.ruleId} style={styles.categorySection}>
                    <View style={styles.categoryTitleContainer}>
                      <TagIcon width={20} height={20} color="#875A7B" />
                      <Text style={styles.categoryTitle}>{group.ruleDescription}</Text>
                    </View>
                    <View style={styles.itemsGrid}>
                      {group.products.map(item => (
                        <TouchableOpacity
                          key={item.id}
                          style={[
                            styles.itemCard,
                            selectedItems[group.ruleId] === item.id && styles.selectedItemCard
                          ]}
                          onPress={() => handleItemSelect(item.id, group.ruleId)}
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
                          {selectedItems[group.ruleId] === item.id && (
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
                    Object.keys(selectedItems).length === 0 && !loading && ruleGroups.length === 0 && styles.disabledButton
                  ]}
                  onPress={handleApply}
                  disabled={Object.keys(selectedItems).length === 0 && !loading && ruleGroups.length > 0}
                >
                  <CheckIcon width={20} height={20} color="#fff" />
                  <Text style={styles.applyButtonText}>
                    {ruleGroups.length === 0 ? 'No Free Items Available' : 'Apply Selected Items'}
                  </Text>
                </TouchableOpacity>
              </View>

              {!loading && ruleGroups.length === 0 && (
                <View style={styles.noItemsContainer}>
                  <PackageIcon width={48} height={48} color="#ccc" />
                  <Text style={styles.noItemsText}>No free items available for your order.</Text>
                  <Text style={styles.noItemsSubText}>The selected products don't qualify for any free items.</Text>
                </View>
              )}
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
    backgroundColor: '#714B67',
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
  noItemsContainer: {
    alignItems: 'center',
    marginTop: 32,
    paddingHorizontal: 20,
  },
  noItemsText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '500',
    marginTop: 12,
    textAlign: 'center',
  },
  noItemsSubText: {
    color: '#999',
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
});

export default FreeIssueModal; 