import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  SafeAreaView,
  RefreshControl,
  Alert,
  Modal,
} from 'react-native';
import { CustomerPaymentService } from '../services/CustomerPaymentService';
import DirectPaymentService from '../services/DirectPaymentService';
import CustomerPayment from '../database/models/CustomerPayment';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  CloudOffIcon,
  SyncIcon,
  AddIcon,
  PaymentIcon,
  CheckCircleIcon,
  CancelIcon,
  PendingIcon,
  PersonIcon,
  PrintIcon,
} from '../components/common/SvgIcons';

import {
  appColors,
  appRadii,
  appShadows,
  appSpacing,
  appTypography,
} from '../theme/appTheme';
import { scale, moderateScale, verticalScale } from '../utils/responsive';

interface PaymentListScreenProps {
  navigation: any;
}

export const PaymentListScreen: React.FC<PaymentListScreenProps> = ({ navigation }) => {
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pmToJournalMap, setPmToJournalMap] = useState<Record<number, string>>({});

  const [filterDate, setFilterDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [showDateFilterModal, setShowDateFilterModal] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date());

  const loadPayments = useCallback(async (fetchFromServer = false) => {
    setIsLoading(true);
    try {
      // Pull from Odoo server first if online
      if (fetchFromServer && isOnline) {
        try {
          const upserted = await DirectPaymentService.fetchPaymentsFromServer();
          console.log(`📥 Server sync: ${upserted} new/updated payments`);
        } catch (fetchError) {
          console.warn('⚠️ Could not fetch payments from server:', fetchError);
        }
      }

      // Clean up any duplicate records left in the local DB from previous runs
      await DirectPaymentService.deduplicateLocalPayments();

      const userId = await AsyncStorage.getItem('user_id');
      const currentUserId = userId ? parseInt(userId, 10) : null;

      // Fetch all payments from the combined table, then filter by current user
      const allPayments = await DirectPaymentService.getAllPayments();

      const userPayments = currentUserId
        ? allPayments
          .filter(p => (p as any)._raw?.user_id === currentUserId || (p as any).userId === currentUserId)
          .sort((a, b) => {
            const dateA = (a as any)._raw?.payment_date ?? (a as any).paymentDate ?? 0;
            const dateB = (b as any)._raw?.payment_date ?? (b as any).paymentDate ?? 0;
            return dateB - dateA;
          })
        : allPayments;

      console.log(`📋 Loaded ${userPayments.length} payments for user ${currentUserId} (total in DB: ${allPayments.length})`);
      setPayments(userPayments);
    } catch (error) {
      console.error('Error loading payments:', error);
    } finally {
      setIsLoading(false);
    }
  }, [isOnline]);

  const syncPayments = useCallback(async () => {
    if (!isOnline) {
      Alert.alert('Offline', 'Cannot sync payments while offline');
      return;
    }

    try {
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();

        if (networkService.getManualOfflineMode()) {
          console.log('🔧 Manual offline mode active - blocking payment sync');
          Alert.alert(
            'Offline Mode Active',
            'Cannot sync payments while in offline mode. Please switch to Auto mode first.',
            [{ text: 'OK' }]
          );
          return;
        }
      } catch (error) {
        console.error('❌ Error checking manual offline mode:', error);
      }
      await Promise.all([
        CustomerPaymentService.syncPaymentsToOdoo(),
        DirectPaymentService.syncUnsyncedPayments(),
      ]);

      await loadPayments(true);
      Alert.alert('Success', 'Payments synced successfully');
    } catch (error) {
      console.error('Sync error:', error);
      Alert.alert('Sync Error', 'Failed to sync some payments');
    }
  }, [isOnline, loadPayments]);

  // Build paymentMethodOdooId → journalName lookup map from local DB
  useEffect(() => {
    const loadJournalMap = async () => {
      try {
        const methods = await DirectPaymentService.getAvailablePaymentMethods();
        const uniqueJournalIds = [...new Set(methods.map((m: any) => m.journalId).filter(Boolean))] as number[];
        const journalResults = await Promise.all(
          uniqueJournalIds.map((jId: number) => DirectPaymentService.getJournalById(jId))
        );
        const map: Record<number, string> = {};
        for (const pm of methods) {
          const jId: number = (pm as any).journalId;
          if (jId) {
            const journal = journalResults.find((j: any) => j?.odooId === jId);
            if (journal) {
              map[(pm as any).odooId] = (journal as any).name;
            }
          }
        }
        setPmToJournalMap(map);
      } catch (err) {
        console.warn('⚠️ Could not build journal map:', err);
      }
    };
    loadJournalMap();
  }, []);

  useEffect(() => {
    loadPayments(true);

    const unsubscribe = NetInfo.addEventListener(state => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online) {
        syncPayments();
      }
    });

    return () => unsubscribe();
  }, [loadPayments, syncPayments]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (isOnline) {
      await syncPayments();
    } else {
      await loadPayments(false);
    }
    setRefreshing(false);
  }, [isOnline, loadPayments, syncPayments]);

  // --- Helpers ---
  const isSameDay = (tsMs: number, date: Date): boolean => {
    const d = new Date(tsMs);
    return (
      d.getFullYear() === date.getFullYear() &&
      d.getMonth() === date.getMonth() &&
      d.getDate() === date.getDate()
    );
  };

  const formatFilterDate = (date: Date): string => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.getTime() === today.getTime()) return 'Today';
    if (date.getTime() === yesterday.getTime()) return 'Yesterday';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const shiftDay = (delta: number) => {
    const d = new Date(filterDate);
    d.setDate(d.getDate() + delta);
    d.setHours(0, 0, 0, 0);
    setFilterDate(d);
  };

  const isToday = (() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return filterDate.getTime() === t.getTime();
  })();

  // --- Filtered payments by selected date ---
  const filteredPayments = useMemo(() => {
    return payments.filter(p => {
      const ts: number = (p as any)._raw?.payment_date ?? (p as any).paymentDate ?? 0;
      // WatermelonDB stores timestamps in seconds, JS uses ms
      const tsMs = ts > 1e10 ? ts : ts * 1000;
      return isSameDay(tsMs, filterDate);
    });
  }, [payments, filterDate]);

  // --- Journal wise summary of filteredPayments (excludes cancelled) ---
  const paymentSummary = useMemo(() => {
    const active = filteredPayments.filter(p => {
      const status = (p as any)._raw?.status ?? (p as any).status ?? '';
      return status !== 'cancelled';
    });
    const journalMap: Record<string, number> = {};
    let grandTotal = 0;
    for (const p of active) {
      const pmId: number = (p as any)._raw?.payment_method_id ?? (p as any).paymentMethodId ?? 0;
      // Prefer journal name from map; fall back to stored paymentMethodName
      const journalName: string =
        (pmId && pmToJournalMap[pmId])
          ? pmToJournalMap[pmId]
          : ((p as any)._raw?.payment_method_name ?? (p as any).paymentMethodName ?? 'Unknown');
      const amount: number = (p as any)._raw?.amount ?? (p as any).amount ?? 0;
      journalMap[journalName] = (journalMap[journalName] ?? 0) + amount;
      grandTotal += amount;
    }
    return { methodMap: journalMap, grandTotal, count: active.length };
  }, [filteredPayments, pmToJournalMap]);

  const handlePaymentPress = (payment: CustomerPayment) => {
    navigation.navigate('PaymentValidation', { paymentId: payment.id });
  };

  const getStatusColor = (status: string): string => {
    switch (status) {
      case 'validated':
        return '#4F9D69';
      case 'cancelled':
        return '#F44336';
      default:
        return '#FF9800';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'validated':
        return CheckCircleIcon;
      case 'cancelled':
        return CancelIcon;
      default:
        return PendingIcon;
    }
  };

  const renderSummaryCard = () => (
    <View style={styles.summaryCard}>
      <View style={styles.summaryHeader}>
        <Text style={styles.summaryTitle}>Payment Summary</Text>
        <Text style={styles.summaryCount}>{paymentSummary.count} payments</Text>
      </View>
      <View style={styles.summaryDivider} />
      {Object.entries(paymentSummary.methodMap)
        .sort(([, a], [, b]) => b - a)
        .map(([method, total]) => (
          <View key={method} style={styles.summaryRow}>
            <Text style={styles.summaryMethodName} numberOfLines={2} ellipsizeMode="tail">
              {method}
            </Text>
            <Text style={styles.summaryAmount}>
              LKR {total.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
          </View>
        ))}
      <View style={styles.summaryDivider} />
      <View style={styles.summaryRow}>
        <Text style={styles.summaryTotalLabel}>Total Collected</Text>
        <Text style={styles.summaryTotalAmount}>
          LKR {paymentSummary.grandTotal.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </Text>
      </View>
    </View>
  );

  const renderPaymentItem = ({ item }: { item: CustomerPayment }) => {
    const formattedPayment = CustomerPaymentService.formatPaymentForDisplay(item);

    return (
      <TouchableOpacity
        style={styles.paymentCard}
        onPress={() => handlePaymentPress(item)}
      >
        <View style={styles.cardHeader}>
          <View style={styles.referenceContainer}>
            <Text style={styles.reference}>{formattedPayment.reference}</Text>
            {!formattedPayment.isSynced && (
              <View style={styles.unsyncedBadge}>
                <CloudOffIcon width={12} height={12} color="#fff" />
              </View>
            )}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(formattedPayment.status) }]}>
            {React.createElement(getStatusIcon(formattedPayment.status), { width: 14, height: 14, color: '#fff' })}
            <Text style={styles.statusText}>{formattedPayment.status.toUpperCase()}</Text>
          </View>
        </View>

        {formattedPayment.appPaymentId && (
          <Text style={styles.appPaymentId}>ID: {formattedPayment.appPaymentId}</Text>
        )}

        <View style={styles.cardBody}>
          <View style={styles.customerInfo}>
            <PersonIcon width={16} height={16} color="#6B7280" />
            <Text style={styles.customerName} numberOfLines={2} ellipsizeMode="tail">
              {formattedPayment.customerName}
            </Text>
          </View>

          <View style={styles.amountInfo}>
            <Text style={styles.amount}>LKR {formattedPayment.amount}</Text>
            <Text style={styles.paymentMethod}>{formattedPayment.paymentMethodName}</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.footerLeft}>
            <Text style={styles.date}>{formattedPayment.paymentDate}</Text>
            {formattedPayment.description && (
              <Text style={styles.description} numberOfLines={1}>
                {formattedPayment.description}
              </Text>
            )}
          </View>
          <TouchableOpacity
            style={styles.printButton}
            onPress={() => navigation.navigate('PaySlip', { paymentId: item.id })}
          >
            <PrintIcon width={16} height={16} color="#7E4A75" />
            <Text style={styles.printButtonText}>Print</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderEmptyState = () => (
    <View style={styles.emptyContainer}>
      <PaymentIcon width={64} height={64} color="#D0C6CC" />
      <Text style={styles.emptyTitle}>No Payments Yet</Text>
      <Text style={styles.emptySubtitle}>Create your first customer payment</Text>
      <TouchableOpacity
        style={styles.createFirstButton}
        onPress={() => navigation.navigate('PaymentValidation')}
      >
        <Text style={styles.createFirstButtonText}>Create Payment</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.title}>Customer Payments</Text>
        </View>

        <View style={styles.headerRight}>
          {!isOnline && (
            <View style={styles.offlineIndicator}>
              <CloudOffIcon width={20} height={20} color="#fff" />
            </View>
          )}
          <TouchableOpacity
            style={styles.syncButton}
            onPress={syncPayments}
            disabled={!isOnline}
          >
            <SyncIcon width={20} height={20} color={isOnline ? '#fff' : '#D0C6CC'} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Date filter bar */}
      <View style={styles.dateFilterBar}>
        <TouchableOpacity style={styles.dateNavBtn} onPress={() => shiftDay(-1)}>
          <ArrowLeftIcon width={20} height={20} color="#7E4A75" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.datePickerBtn} onPress={() => {
          setCalendarMonth(new Date(filterDate));
          setShowDateFilterModal(true);
        }}>
          <CalendarIcon width={16} height={16} color="#7E4A75" />
          <Text style={styles.datePickerText}>{formatFilterDate(filterDate)}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.dateNavBtn, isToday && styles.dateNavBtnDisabled]}
          onPress={() => !isToday && shiftDay(1)}
          disabled={isToday}
        >
          <ArrowRightIcon width={20} height={20} color={isToday ? '#D0C6CC' : '#7E4A75'} />
        </TouchableOpacity>
        {!isToday && (
          <TouchableOpacity style={styles.todayBtn} onPress={() => {
            const t = new Date();
            t.setHours(0, 0, 0, 0);
            setFilterDate(t);
          }}>
            <Text style={styles.todayBtnText}>Today</Text>
          </TouchableOpacity>
        )}
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <Text>Loading payments...</Text>
        </View>
      ) : filteredPayments.length > 0 ? (
        <FlatList
          data={filteredPayments}
          keyExtractor={(item) => item.id}
          renderItem={renderPaymentItem}
          ListHeaderComponent={renderSummaryCard}
          contentContainerStyle={styles.listContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#7E4A75']}
            />
          }
        />
      ) : (
        <View style={styles.emptyContainer}>
          <PaymentIcon width={48} height={48} color="#D0C6CC" />
          <Text style={styles.emptyTitle}>No Payments</Text>
          <Text style={styles.emptySubtitle}>
            No payments found for {formatFilterDate(filterDate)}
          </Text>
        </View>
      )}

      {/* Calendar date picker modal */}
      {showDateFilterModal && (
        <Modal
          visible={showDateFilterModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowDateFilterModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.calendarContainer}>
              {/* Month navigation */}
              <View style={styles.monthNavigation}>
                <TouchableOpacity style={styles.monthButton} onPress={() => {
                  const m = new Date(calendarMonth);
                  m.setMonth(m.getMonth() - 1);
                  setCalendarMonth(m);
                }}>
                  <Text style={styles.monthButtonText}>{'<'}</Text>
                </TouchableOpacity>
                <Text style={styles.monthTitle}>
                  {calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </Text>
                <TouchableOpacity style={styles.monthButton} onPress={() => {
                  const m = new Date(calendarMonth);
                  m.setMonth(m.getMonth() + 1);
                  setCalendarMonth(m);
                }}>
                  <Text style={styles.monthButtonText}>{'>'}</Text>
                </TouchableOpacity>
              </View>
              {/* Weekday headers */}
              <View style={styles.weekdayHeader}>
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
                  <View key={d} style={styles.weekdayCell}>
                    <Text style={styles.weekdayText}>{d}</Text>
                  </View>
                ))}
              </View>
              {/* Calendar grid */}
              <View style={styles.calendarGrid}>
                {(() => {
                  const year = calendarMonth.getFullYear();
                  const month = calendarMonth.getMonth();
                  const firstDay = new Date(year, month, 1).getDay();
                  const daysInMonth = new Date(year, month + 1, 0).getDate();
                  const today = new Date(); today.setHours(0, 0, 0, 0);
                  const cells: any[] = [];
                  for (let i = 0; i < firstDay; i++) {
                    cells.push(<View key={`e${i}`} style={styles.calendarCell} />);
                  }
                  for (let d = 1; d <= daysInMonth; d++) {
                    const cellDate = new Date(year, month, d);
                    const isSel = cellDate.getTime() === filterDate.getTime();
                    const isTod = cellDate.getTime() === today.getTime();
                    const isFuture = cellDate > today;
                    cells.push(
                      <TouchableOpacity
                        key={d}
                        style={[
                          styles.calendarCell,
                          isSel && styles.selectedCell,
                          !isSel && isTod && styles.todayCell,
                          isFuture && styles.pastCell,
                        ]}
                        onPress={() => {
                          if (isFuture) return;
                          cellDate.setHours(0, 0, 0, 0);
                          setFilterDate(cellDate);
                          setShowDateFilterModal(false);
                        }}
                        disabled={isFuture}
                      >
                        <Text style={[
                          styles.calendarDayText,
                          isSel && styles.selectedDayText,
                          isTod && !isSel && styles.todayDayText,
                          isFuture && styles.pastDayText,
                        ]}>{d}</Text>
                      </TouchableOpacity>
                    );
                  }
                  return cells;
                })()}
              </View>
              <TouchableOpacity
                style={styles.calendarCloseBtn}
                onPress={() => setShowDateFilterModal(false)}
              >
                <Text style={styles.calendarCloseBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('PaymentValidation')}
      >
        <AddIcon width={24} height={24} color="#fff" />
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F4FA',
  },
  header: {
    backgroundColor: '#7E4A75',
    padding: 15,
    paddingTop: 40,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    marginRight: 15,
    padding: 5,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },
  offlineIndicator: {
    marginRight: 10,
    padding: 5,
  },
  syncButton: {
    padding: 5,
  },
  listContainer: {
    padding: appSpacing.md,
  },
  paymentCard: {
    backgroundColor: appColors.surface,
    borderRadius: appRadii.lg,
    marginBottom: appSpacing.sm,
    padding: appSpacing.md,
    ...appShadows.card,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  referenceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reference: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  appPaymentId: {
    fontSize: 11,
    color: '#7E4A75',
    fontWeight: '600',
    marginTop: 2,
  },
  unsyncedBadge: {
    backgroundColor: '#FF9800',
    borderRadius: 16,
    padding: 2,
    marginLeft: 8,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
  },
  statusText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  cardBody: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: appSpacing.sm,
  },
  customerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1.5,
    marginRight: appSpacing.sm,
  },
  customerName: {
    fontSize: moderateScale(14),
    color: appColors.text,
    marginLeft: appSpacing.xxs,
    fontWeight: '600',
    flexShrink: 1,
  },
  amountInfo: {
    alignItems: 'flex-end',
    flex: 1,
  },
  amount: {
    fontSize: moderateScale(15),
    fontWeight: '800',
    color: appColors.text,
    textAlign: 'right',
  },
  paymentMethod: {
    fontSize: appTypography.caption,
    color: appColors.textMuted,
    fontWeight: '500',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLeft: {
    flex: 1,
  },
  date: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  description: {
    fontSize: 12,
    color: '#6B7280',
    fontStyle: 'italic',
    marginTop: 2,
  },
  printButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
    backgroundColor: '#F3EEF2',
    gap: 4,
  },
  printButtonText: {
    fontSize: 12,
    color: '#7E4A75',
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginTop: 20,
    marginBottom: 10,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 30,
  },
  createFirstButton: {
    backgroundColor: '#7E4A75',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 25,
  },
  createFirstButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
  },
  dateNavBtn: {
    padding: 8,
  },
  dateNavBtnDisabled: {
    opacity: 0.3,
  },
  datePickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#f3eaf6',
    borderRadius: 20,
    marginHorizontal: 6,
  },
  datePickerText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#7E4A75',
  },
  todayBtn: {
    marginLeft: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#7E4A75',
    borderRadius: 18,
  },
  todayBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  calendarContainer: {
    backgroundColor: '#fff',
    width: '90%',
    borderRadius: 15,
    overflow: 'hidden',
  },
  monthNavigation: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#f8f8f8',
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  monthButton: {
    padding: 8,
    width: 40,
    alignItems: 'center',
  },
  monthButtonText: {
    fontSize: 24,
    color: '#7E4A75',
    fontWeight: 'bold',
  },
  monthTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  weekdayHeader: {
    flexDirection: 'row',
    backgroundColor: '#f8f8f8',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 8,
  },
  calendarCell: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
  },
  selectedCell: {
    backgroundColor: '#7E4A75',
    borderRadius: 14,
  },
  todayCell: {
    backgroundColor: '#E8D4E1',
    borderRadius: 14,
  },
  pastCell: {
    opacity: 0.3,
  },
  calendarDayText: {
    fontSize: 15,
    color: '#2F2F2F',
    fontWeight: '500',
  },
  selectedDayText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  todayDayText: {
    color: '#7E4A75',
    fontWeight: 'bold',
  },
  pastDayText: {
    color: '#9CA3AF',
  },
  calendarCloseBtn: {
    margin: 12,
    padding: 12,
    backgroundColor: '#F7F5F8',
    borderRadius: 14,
    alignItems: 'center',
  },
  calendarCloseBtnText: {
    fontSize: 15,
    color: '#6B7280',
    fontWeight: '600',
  },
  summaryCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    marginBottom: 12,
    padding: 16,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#7E4A75',
  },
  summaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  summaryCount: {
    fontSize: 13,
    color: '#7E4A75',
    fontWeight: '600',
    backgroundColor: '#f3eaf6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 16,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#E3DCE1',
    marginVertical: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  summaryMethodName: {
    fontSize: moderateScale(12),
    color: '#6B7280',
    fontWeight: '500',
    flex: 2,
    marginRight: 8,
  },
  summaryAmount: {
    fontSize: 14,
    color: '#2F2F2F',
    fontWeight: '600',
  },
  summaryTotalLabel: {
    fontSize: 15,
    color: '#2F2F2F',
    fontWeight: 'bold',
    flex: 1,
  },
  summaryTotalAmount: {
    fontSize: moderateScale(16),
    color: '#7E4A75',
    fontWeight: 'bold',
    minWidth: scale(80),
    textAlign: 'right',
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#7E4A75',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
  },
});



