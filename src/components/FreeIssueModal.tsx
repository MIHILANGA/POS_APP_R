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
  TextInput,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import database from '../database';
import {
  ArrowLeftIcon,
  GiftIcon,
  GridIcon,
  TagIcon,
  PackageIcon,
  CheckCircleIcon,
  CheckIcon,
  CloseIcon
} from './common/SvgIcons';

interface FreeIssueItem {
  id: number;
  name: string;
  image_128?: string;
  quantity: number;
  categ_id: [number, string];
  tracking?: string; // Add tracking field
  // Add lot information
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  pack_lot_ids?: Array<{
    lot_id: number;
    lot_name: string;
    quantity: number;
  }>;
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
  
  // Add lot selection states
  const [showLotModal, setShowLotModal] = useState(false);
  const [selectedFreeItem, setSelectedFreeItem] = useState<FreeIssueItem | null>(null);
  interface LotInfo {
    id: number;
    name: string;
    quantity: number;
    product_id?: number;
    expiration_date?: string | null;
  }
  const [availableLots, setAvailableLots] = useState<LotInfo[]>([]);
  const [selectedLot, setSelectedLot] = useState<LotInfo | null>(null);
  const [lotSelections, setLotSelections] = useState<{
    [itemId: number]: {
      lot_id: number;
      lot_name: string;
      lot_qty_available: number;
    }
  }>({});

  // Fetch all free issue lists and rules on modal open
  useEffect(() => {
    if (!visible) return;
    const fetchListsAndRules = async () => {
      setLoading(true);
      try {
        const serverAddress = await AsyncStorage.getItem('lastServerAddress');
        const session_id = await AsyncStorage.getItem('session_id');
        // Fetch all free.issue lists
        const listPayload = {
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
        const listResponse = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(listPayload),
          credentials: 'include',
        });
        const listData = await listResponse.json();
        let allRules = [];
        if (listData.result && listData.result.length > 0) {
          setFreeIssueLists(listData.result);
          setSelectedListId(listData.result[0].id);
          // Fetch all rules for all lists
          const allListIds = listData.result.map((l: any) => l.id);
          const rulePayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'free.issue.line',
              method: 'search_read',
              args: [],
              kwargs: {
                fields: ['id', 'description', 'product_ids', 'min_quantity', 'free_quantity', 'free_issue_id'],
                domain: [['free_issue_id', 'in', allListIds]],
              },
            },
            id: new Date().getTime(),
          };
          const ruleResponse = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Cookie': `session_id=${session_id}`,
            },
            body: JSON.stringify(rulePayload),
            credentials: 'include',
          });
          const ruleData = await ruleResponse.json();
          allRules = ruleData.result || [];
        }
        // Debug log: group rules by promotion name
        console.log('--- Free Issue Promotions and Rules ---');
        for (const promo of listData.result || []) {
          const rulesForPromo = allRules.filter((rule: any) =>
            rule.free_issue_id && (
              (Array.isArray(rule.free_issue_id) ? rule.free_issue_id[0] : rule.free_issue_id) === promo.id
            )
          );
          console.log(`Promotion: ${promo.name}`);
          for (const rule of rulesForPromo) {
            console.log({
              description: rule.description,
              product_ids: rule.product_ids,
              min_quantity: rule.min_quantity,
              free_quantity: rule.free_quantity
            });
          }
        }
        console.log('--- End of Free Issue Promotions ---');
      } catch (error) {
        setFreeIssueLists([]);
        setSelectedListId(null);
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
    const fetchRules = async () => {
      setLoading(true);
      try {
        const serverAddress = await AsyncStorage.getItem('lastServerAddress');
        const session_id = await AsyncStorage.getItem('session_id');
        // Fetch rules for selected list
        const rulePayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'free.issue.line',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'description', 'product_ids', 'min_quantity', 'free_quantity'],
              domain: [['free_issue_id', '=', selectedListId]],
            },
          },
          id: new Date().getTime(),
        };
        const ruleResponse = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(rulePayload),
          credentials: 'include',
        });
        const ruleData = await ruleResponse.json();
        const safeOrderLines = Array.isArray(orderLines) ? orderLines : [];
        // Filter rules by orderLines
        const qualifyingRules = (ruleData.result || []).map((line: any) => {
          const productIds = Array.isArray(line.product_ids) ? line.product_ids.map(Number) : [];
          const totalQty = safeOrderLines.filter(ol => productIds.includes(Number(ol.productId))).reduce((sum, ol) => sum + ol.quantity, 0);
          const timesSatisfied = Math.floor(totalQty / line.min_quantity);
          return { ...line, totalQty, timesSatisfied, totalFreeQty: timesSatisfied * line.free_quantity };
        })
          // Only show rules where the order contains a product in product_ids
          .filter((rule: any) =>
            rule.timesSatisfied > 0 &&
            safeOrderLines.some(ol => Array.isArray(rule.product_ids) && rule.product_ids.map(Number).includes(Number(ol.productId)))
          );
        // Fetch product details for all products in qualifying rules
        const allProductIds = qualifyingRules.flatMap((line: any) => Array.isArray(line.product_ids) ? line.product_ids.map(Number) : []);
        if (allProductIds.length === 0) {
          setRuleGroups([]);
          setSelectedItems({});
          setLoading(false);
          return;
        }
        const productPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.product',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'image_128', 'categ_id', 'tracking'], // Add tracking
              domain: [['id', 'in', allProductIds]],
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
          const ruleGroups: FreeIssueRuleGroup[] = qualifyingRules.map((line: any) => {
            const products = productData.result.filter((p: any) => Array.isArray(line.product_ids) && line.product_ids.map(Number).includes(Number(p.id))).map((product: any) => ({
              id: product.id,
              name: product.name,
              image_128: product.image_128,
              quantity: line.totalFreeQty,
              categ_id: product.categ_id,
              tracking: product.tracking, // Add tracking field
            }));
            return {
              ruleId: line.id,
              ruleDescription: line.description,
              freeQty: line.totalFreeQty,
              products,
            };
          });
          setRuleGroups(ruleGroups);
          setSelectedItems({});
        }
      } catch (error) {
        setRuleGroups([]);
      } finally {
        setLoading(false);
      }
    };
    fetchRules();
  }, [selectedListId, visible, orderLines]);

  // Handler for list change
  const handleListChange = (itemValue: number) => {
    setSelectedListId(itemValue);
  };

  // Fetch lots for a specific product
  const fetchLotsForProduct = async (productId: number) => {
    try {
      const lotsCollection = database.collections.get('product_lots');
      const allLots = await lotsCollection.query().fetch();
      
      const productLots = allLots.filter((lot: any) => {
        const lotProductId = lot._raw.product_id;
        const hasQuantity = (lot._raw.quantity || 0) > 0;
        return lotProductId === productId && hasQuantity;
      });

      if (productLots.length > 0) {
        const formattedLots = productLots.map(lot => ({
          id: lot._raw.odoo_id,
          name: lot._raw.name,
          quantity: lot._raw.quantity || 0,
          product_id: lot._raw.product_id,
          expiration_date: lot._raw.expiration_date || null,
        }));
        
        setAvailableLots(formattedLots);
        setSelectedLot(formattedLots[0]);
        console.log('✅ Found lots for free item:', formattedLots);
      } else {
        Alert.alert('No Lots Available', 'No lots/serial numbers available for this product.');
        setAvailableLots([]);
        setSelectedLot(null);
      }
    } catch (error) {
      console.error('Error fetching lots for free item:', error);
      setAvailableLots([]);
      setSelectedLot(null);
    }
  };

  // Update the product fetching to include tracking field
  const fetchProductDetails = async (allProductIds: number[]) => {
    const productPayload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'product.product',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: ['id', 'name', 'image_128', 'categ_id', 'tracking'], // Add tracking
          domain: [['id', 'in', allProductIds]],
        },
      },
      id: new Date().getTime(),
    };

    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');

    const productResponse = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(productPayload),
      credentials: 'include',
    });

    return await productResponse.json();
  };

  // Update the handleItemSelect function
  const handleItemSelect = async (item: FreeIssueItem, groupId: number) => {
    // Check if this product requires lot/serial tracking
    if (item.tracking === 'lot' || item.tracking === 'serial') {
      setSelectedFreeItem(item);
      await fetchLotsForProduct(item.id);
      setShowLotModal(true);
    } else {
      // Original selection logic for non-lot items
      const newSelectedItems = { ...selectedItems };

      if (selectedItems[groupId] === item.id) {
        delete newSelectedItems[groupId];
      } else {
        newSelectedItems[groupId] = item.id;
      }

      setSelectedItems(newSelectedItems);
    }
  };

  // Handle lot confirmation
  const handleLotConfirm = () => {
    if (!selectedFreeItem || !selectedLot) return;

    // Find which group this item belongs to
    const parentGroup = ruleGroups.find(group => 
      group.products.some(p => p.id === selectedFreeItem.id)
    );
    
    if (parentGroup) {
      // Store the item selection
      const newSelectedItems = { ...selectedItems };
      newSelectedItems[parentGroup.ruleId] = selectedFreeItem.id;
      setSelectedItems(newSelectedItems);
      
      // Store lot info for this selection
      const newLotSelections = { ...lotSelections };
      newLotSelections[selectedFreeItem.id] = {
        lot_id: selectedLot.id,
        lot_name: selectedLot.name,
        lot_qty_available: selectedLot.quantity,
      };
      setLotSelections(newLotSelections);

      console.log('✅ Selected free item with lot:', {
        product: selectedFreeItem.name,
        lot: selectedLot.name,
        quantity: selectedFreeItem.quantity
      });
    }

    setShowLotModal(false);
    setSelectedFreeItem(null);
    setSelectedLot(null);
    setAvailableLots([]);
  };

  // Update the handleApply function to include lot information
  const handleApply = () => {
    const selectedItemsList = ruleGroups.flatMap(group => {
      const selectedItemId = selectedItems[group.ruleId];
      if (!selectedItemId) return [];
      
      const item = group.products.find(p => p.id === selectedItemId);
      if (!item) return [];
      
      // Check if this item has lot selection
      const lotInfo = lotSelections[item.id];
      
      return [{
        ...item,
        lot_id: lotInfo?.lot_id || null,
        lot_name: lotInfo?.lot_name || null,
        lot_qty_available: lotInfo?.lot_qty_available || null,
        pack_lot_ids: lotInfo ? [{
          lot_id: lotInfo.lot_id,
          lot_name: lotInfo.lot_name,
          quantity: item.quantity,
        }] : [],
      }];
    });

    if (selectedItemsList.length === 0) {
      Alert.alert('Error', 'Please select at least one free item');
      return;
    }
    
    console.log('🎁 Applying free items with lot info:', selectedItemsList.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      lot_id: item.lot_id,
      lot_name: item.lot_name,
      pack_lot_ids: item.pack_lot_ids
    })));
    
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
    <>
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
                            onPress={() => handleItemSelect(item, group.ruleId)}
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
                            {/* Show lot indicator */}
                            {item.tracking === 'lot' && (
                              <Text style={styles.lotRequiredText}>Lot Required</Text>
                            )}
                            {/* Show selected lot info */}
                            {selectedItems[group.ruleId] === item.id && lotSelections[item.id] && (
                              <Text style={styles.selectedLotInfo}>
                                Lot: {lotSelections[item.id].lot_name}
                              </Text>
                            )}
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
                      Object.keys(selectedItems).length === 0 && styles.disabledButton
                    ]}
                    onPress={handleApply}
                    disabled={Object.keys(selectedItems).length === 0}
                  >
                    <CheckIcon width={20} height={20} color="#fff" />
                    <Text style={styles.applyButtonText}>Apply Selected Items</Text>
                  </TouchableOpacity>
                </View>

                {!loading && ruleGroups.length === 0 && (
                  <View style={{ alignItems: 'center', marginTop: 32 }}>
                    <Text style={{ color: '#666', fontSize: 16 }}>No free items available for your order.</Text>
                  </View>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Lot Selection Modal */}
      <LotSelectionModal
        visible={showLotModal}
        onClose={() => {
          setShowLotModal(false);
          setSelectedFreeItem(null);
          setSelectedLot(null);
          setAvailableLots([]);
        }}
        product={selectedFreeItem}
        availableLots={availableLots}
        selectedLot={selectedLot}
        onLotSelect={setSelectedLot}
        onConfirm={handleLotConfirm}
      />
    </>
  );
};

const LotSelectionModal = ({
  visible,
  onClose,
  product,
  availableLots,
  selectedLot,
  onLotSelect,
  onConfirm
}: {
  visible: boolean;
  onClose: () => void;
  product: FreeIssueItem | null;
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
              <CloseIcon width={24} height={24} color="#666" />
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
                  name={showLotDropdown ? "keyboard-arrow-up" : "keyboard-arrow-down"}
                  size={24}
                  color="#666"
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
                          index === availableLots.length - 1 && { borderBottomWidth: 0 }
                        ]}
                        onPress={() => {
                          onLotSelect(lot);
                          setShowLotDropdown(false);
                        }}
                      >
                        <View style={styles.lotItemContent}>
                          <Text style={[
                            styles.lotName,
                            selectedLot?.id === lot.id && styles.selectedLotText
                          ]}>
                            {lot.name}
                          </Text>
                          <Text style={[
                            styles.lotQuantity,
                            selectedLot?.id === lot.id && styles.selectedLotText
                          ]}>
                            Available: {lot.quantity}
                          </Text>
                          {lot.expiration_date && (
                            <Text style={[
                              styles.lotExpiry,
                              selectedLot?.id === lot.id && styles.selectedLotText
                            ]}>
                              Exp: {new Date(lot.expiration_date).toLocaleDateString()}
                            </Text>
                          )}
                        </View>
                        {selectedLot?.id === lot.id && (
                          <CheckIcon width={20} height={20} color="#C77BAD" />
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
                !selectedLot && { opacity: 0.5 }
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
  lotModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lotModalContent: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    width: '90%',
    maxHeight: '70%',
  },
  lotModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  lotModalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  lotCloseButton: {
    padding: 4,
  },
  productNameInLotModal: {
    fontSize: 16,
    color: '#666',
    marginBottom: 16,
    textAlign: 'center',
  },
  lotSelectionContainer: {
    marginBottom: 16,
  },
  lotSerialLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 8,
    color: '#333',
  },
  dropdownButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dropdownButtonText: {
    fontSize: 16,
    color: '#333',
    flex: 1,
  },
  dropdownContent: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    maxHeight: 200,
  },
  dropdownItem: {
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  selectedDropdownItem: {
    backgroundColor: '#f8f4ff',
    borderColor: '#C77BAD',
  },
  lotItemContent: {
    flex: 1,
  },
  lotName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 2,
  },
  lotQuantity: {
    fontSize: 12,
    color: '#666',
    marginBottom: 1,
  },
  lotExpiry: {
    fontSize: 11,
    color: '#999',
  },
  selectedLotText: {
    color: '#C77BAD',
  },
  noLotsText: {
    textAlign: 'center',
    color: '#666',
    fontStyle: 'italic',
    marginVertical: 20,
  },
  lotModalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  lotCancelButton: {
    flex: 1,
    backgroundColor: '#6c757d',
    padding: 12,
    borderRadius: 8,
    marginRight: 8,
  },
  lotCancelButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: 'bold',
  },
  lotConfirmButton: {
    flex: 1,
    backgroundColor: '#C77BAD',
    padding: 12,
    borderRadius: 8,
    marginLeft: 8,
  },
  lotConfirmButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: 'bold',
  },
  lotRequiredText: {
    fontSize: 11,
    color: '#C77BAD',
    fontStyle: 'italic',
    marginTop: 2,
  },
  selectedLotInfo: {
    fontSize: 11,
    color: '#875A7B',
    fontWeight: '500',
    marginTop: 2,
  },

  // ... rest of your existing styles
});

export default FreeIssueModal;