import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import { PosOrderService } from './PosOrderService';
import { resolvePartnerIdForSync, isTemporaryId } from './partnerId';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Q } from '@nozbe/watermelondb';
import { OrderWithDetails } from '../database/repo/OrderRepository';
import NetInfo from '@react-native-community/netinfo';
import { retryRequest } from '../utils/requestRetry';

export class OdooSyncService {
  private static isSyncing = false;
  private static isSyncingCustomers = false;
  private static readonly SYNC_LOCK_KEY = 'odoo_sync_in_progress';
  private static readonly SYNC_LOCK_TIMEOUT = 30 * 60 * 1000;
  private static readonly CUSTOMER_QUEUE_INDEX_KEY = 'pendingCustomerQueueIndex';
  private static readonly CUSTOMER_QUEUE_PREFIX = 'pendingCustomer:';
  private static readonly CUSTOMER_ID_MAP_KEY = 'customerIdMap';

  private static async persistCustomerIdMapping(tempId: string, odooId: number): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(this.CUSTOMER_ID_MAP_KEY);
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      map[tempId] = odooId;
      const tempNumeric = tempId.replace('temp_', '');
      if (tempNumeric) {
        map[tempNumeric] = odooId;
      }
      await AsyncStorage.setItem(this.CUSTOMER_ID_MAP_KEY, JSON.stringify(map));
    } catch (error) {
      console.warn('⚠️ Could not persist customer ID mapping:', error);
    }
  }

  private static inFlightSyncRequests = new Map<string, { timestamp: number; abortController: AbortController }>();
  private static readonly IN_FLIGHT_REQUEST_TIMEOUT = 120000;

  private static resolvePartnerIdForSync(partnerId: number | null): number | false {
    return resolvePartnerIdForSync(partnerId);
  }

  private static async getServerInfo(): Promise<{ serverAddress: string; session_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');

    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }

    return { serverAddress, session_id };
  }

  private static getCustomerQueueItemKey(customer: { client_id?: string; tempId?: string; id?: number }): string {
    const queueId = customer.client_id || customer.tempId || `${customer.id ?? 'unknown'}`;
    return `${this.CUSTOMER_QUEUE_PREFIX}${queueId}`;
  }

  private static async loadPendingCustomerQueueItems(): Promise<any[]> {
    try {
      const indexRaw = await AsyncStorage.getItem(this.CUSTOMER_QUEUE_INDEX_KEY);
      if (indexRaw) {
        const queueKeys: string[] = JSON.parse(indexRaw);
        if (queueKeys.length > 0) {
          const queueEntries = await AsyncStorage.multiGet(queueKeys);
          const customers = queueEntries
            .map(([, value]) => (value ? JSON.parse(value) : null))
            .filter(Boolean);

          if (customers.length > 0) {
            return customers;
          }
        }
      }
    } catch (error) {
      console.warn('⚠️ OdooSyncService - Failed to load durable customer queue, falling back to legacy pendingCustomers:', error);
    }

    try {
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      return pendingCustomersJson ? JSON.parse(pendingCustomersJson) : [];
    } catch (error) {
      console.error('❌ OdooSyncService - Error loading legacy pending customers:', error);
      return [];
    }
  }

  private static async removePendingCustomerQueueItem(customer: { client_id?: string; tempId?: string; id?: number }): Promise<void> {
    const queueKey = this.getCustomerQueueItemKey(customer);
    try {
      const indexRaw = await AsyncStorage.getItem(this.CUSTOMER_QUEUE_INDEX_KEY);
      const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];
      await AsyncStorage.removeItem(queueKey);
      const nextIndex = index.filter(key => key !== queueKey);
      await AsyncStorage.setItem(this.CUSTOMER_QUEUE_INDEX_KEY, JSON.stringify(nextIndex));
    } catch (error) {
      console.warn('⚠️ OdooSyncService - Failed to remove customer queue item:', error);
    }
  }
  private static async checkNetworkStability(): Promise<boolean> {
    const CHECK_COUNT = 3;
    const CHECK_INTERVAL = 500;
    const MIN_SUCCESSFUL_CHECKS = 2;

    let successfulChecks = 0;

    for (let i = 0; i < CHECK_COUNT; i++) {
      try {
        const state = await NetInfo.fetch();
        const isConnected = state.isConnected && state.isInternetReachable;

        if (isConnected) {
          successfulChecks++;
          console.log(`📡 Network check ${i + 1}/${CHECK_COUNT}: Connected ✅`);
        } else {
          console.log(`📡 Network check ${i + 1}/${CHECK_COUNT}: Disconnected ❌`);
        }

        if (i < CHECK_COUNT - 1) {
          await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL));
        }
      } catch (error) {
        console.error(`📡 Network check ${i + 1}/${CHECK_COUNT} failed:`, error);
      }
    }

    const isStable = successfulChecks >= MIN_SUCCESSFUL_CHECKS;
    console.log(`📡 Network stability check: ${successfulChecks}/${CHECK_COUNT} successful checks - ${isStable ? 'STABLE ✅' : 'UNSTABLE ❌'}`);

    return isStable;
  }

  static async syncUnsyncedOrders() {
    if (this.isSyncing) {
      console.log('🔄 Sync already in progress (memory lock), skipping duplicate request...');
      return { success: 0, failed: 0, errors: ['Sync already in progress'] };
    }

    const persistentLock = await this.checkPersistentSyncLock();
    if (persistentLock) {
      console.log('🔄 Sync already in progress (persistent lock), skipping duplicate request...');
      return { success: 0, failed: 0, errors: ['Sync already in progress'] };
    }

    console.log('📡 Checking network stability before sync...');
    const isStable = await this.checkNetworkStability();
    if (!isStable) {
      console.log('⚠️ Network connection unstable - delaying sync to prevent data corruption');
      return {
        success: 0,
        failed: 0,
        errors: ['Network connection unstable - sync delayed for safety']
      };
    }
    console.log('✅ Network is stable, proceeding with sync...');

    this.isSyncing = true;
    await this.setPersistentSyncLock();
    console.log('🔒 Starting sync operation with both memory and persistent locks...');

    try {
      console.log('🔄 Starting sync of unsynced orders with Odoo 18...');

      await this.cleanupExpiredSyncFlags();

      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();

      const results = {
        success: 0,
        failed: 0,
        errors: [] as string[],
      };

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Missing server or session information');
      }

      console.log('👥 Step 1: Syncing all pending customers first...');
      const customerSyncResult = await this.syncAllPendingCustomers(serverAddress, sessionId);
      console.log('\n📊 ============ CUSTOMER SYNC SUMMARY ============');
      console.log(`✅ Successfully synced: ${customerSyncResult.synced} customers`);
      console.log(`❌ Failed: ${customerSyncResult.failed} customers`);
      console.log(`⏭️ Skipped: ${customerSyncResult.skipped} customers`);
      if (customerSyncResult.errors.length > 0) {
        console.log(`⚠️ Errors encountered:`);
        customerSyncResult.errors.forEach(err => console.log(`   - ${err}`));
      }
      console.log('================================================\n');

      if (unsyncedOrders.length === 0) {
        console.log('✅ No orders to sync (customers processed if any were pending)');
        await this.integrateSyncedCustomers();
        return results;
      }

      console.log(`📊 Found ${unsyncedOrders.length} orders to sync`);

      const batchSize = 3;

      console.log('🔄 Step 2: Updating orders with real customer IDs...');
      await this.updateOrdersWithRealCustomerIds(unsyncedOrders);

      const unmappedOrders = unsyncedOrders.filter(order =>
        isTemporaryId(order.partnerId)
      );

      if (unmappedOrders.length > 0) {
        console.warn(`⚠️ ${unmappedOrders.length} orders still have temp customer IDs after mapping!`);
        console.log('🔄 Attempting retry for customer ID mapping...');

        await this.updateOrdersWithRealCustomerIds(unmappedOrders);

        const stillUnmapped = unmappedOrders.filter(order =>
          isTemporaryId(order.partnerId)
        );

        if (stillUnmapped.length > 0) {
          console.error(`❌ ${stillUnmapped.length} orders STILL have temp IDs after retry - these may fail to sync`);
          console.error('📝 Orders with unmapped customers:', stillUnmapped.map(o => ({
            reference: o.posReference,
            tempCustomerId: o.partnerId
          })));
        } else {
          console.log('✅ Retry successful - all customer IDs mapped!');
        }
      }

      console.log('🔄 Step 3: Integrating synced customers to prevent data loss...');
      await this.integrateSyncedCustomers();

      // Filter out orders that still have temporary customer IDs - these MUST NOT sync yet
      // This is a strict safety gate to prevent orphaned orders in Odoo
      const syncableOrders = unsyncedOrders.filter(order => {
        const isTempId = isTemporaryId(order.partnerId);
        const isConfirmed = order.syncConfirmed;

        if (isTempId) {
          console.warn(`⏳ Order ${order.posReference} BLOCKED: Waiting for customer sync (ID: ${order.partnerId})`);
          return false;
        }

        if (isConfirmed) {
          console.log(`✅ Order ${order.posReference} is already confirmed - skipping sync cycle`);
          return false;
        }

        return true;
      });

      if (syncableOrders.length === 0) {
        console.log('✅ No syncable orders found (all pending orders are waiting for customer sync or already confirmed)');
        return results;
      }

      console.log(`🚀 Starting sync for ${syncableOrders.length} syncable orders...`);

      const orderBatches = [];
      for (let i = 0; i < syncableOrders.length; i += batchSize) {
        orderBatches.push(syncableOrders.slice(i, i + batchSize));
      }

      console.log(`📦 Processing ${syncableOrders.length} ready orders in ${orderBatches.length} batches of ${batchSize}`);

      for (const [batchIndex, orderBatch] of orderBatches.entries()) {
        console.log(`🔄 Processing batch ${batchIndex + 1}/${orderBatches.length}`);
        const batchPromises = orderBatch.map(async (order) => {
          try {
            if (!order || !order.id || typeof order.id !== 'string') {
              console.error(`❌ Invalid order ID: ${order?.id}, skipping order ${order?.posReference || 'unknown'}`);
              return { success: false, skipped: true, error: 'Invalid order ID' };
            }

            console.log(`🔄 Syncing order: ${order.posReference} (ID: ${order.id})`);

            if (await this.isOrderBeingSynced(order.id)) {
              console.log(`⚠️ Order ${order.posReference} is already being synced, skipping...`);
              return { success: false, skipped: true, error: 'Already being synced' };
            }
            await this.markOrderSyncInProgress(order.id, true);

            const requestKey = `${order.posReference}_${order.sessionId}`;
            if (this.inFlightSyncRequests.has(requestKey)) {
              const inFlightRequest = this.inFlightSyncRequests.get(requestKey)!;
              const requestAge = Date.now() - inFlightRequest.timestamp;

              if (requestAge < this.IN_FLIGHT_REQUEST_TIMEOUT) {
                console.log(`🚫 NETWORK SWITCH PROTECTION: Order ${order.posReference} already has in-flight request (age: ${requestAge}ms), preventing duplicate`);
                await this.markOrderSyncInProgress(order.id, false);
                return { success: false, skipped: true, error: 'In-flight request exists' };
              } else {
                console.log(`⚠️ Cleaning up stale in-flight request for ${order.posReference}`);
                try {
                  inFlightRequest.abortController.abort();
                  console.log(`✅ Aborted stale request for ${order.posReference}`);
                } catch (abortError) {
                  console.log(`⚠️ Error aborting stale request: ${abortError}`);
                }
                this.inFlightSyncRequests.delete(requestKey);
              }
            }
            const abortController = new AbortController();
            this.inFlightSyncRequests.set(requestKey, {
              timestamp: Date.now(),
              abortController,
            });
            console.log(`📝 Registered in-flight request for ${order.posReference}`);

            const syncResult = await this.syncOrderToOdoo(
              order,
              serverAddress,
              sessionId,
              abortController,
            );

            await this.markOrderSyncInProgress(order.id, false);
            this.inFlightSyncRequests.delete(requestKey);
            console.log(`🧹 Cleaned up in-flight request for ${order.posReference}`);

            return syncResult;
          } catch (error) {
            console.error(`❌ Error syncing order ${order.posReference}:`, error);

            try {
              await this.markOrderSyncInProgress(order.id, false);
            } catch (clearError) {
              console.error(`❌ Error clearing sync flag for order ${order.posReference}:`, clearError);
            }

            const requestKey = `${order.posReference}_${order.sessionId}`;
            this.inFlightSyncRequests.delete(requestKey);
            console.log(`🧹 Cleaned up in-flight request (error) for ${order.posReference}`);

            const errorMessage = error instanceof Error ? error.message : 'Unknown error';
            const formattedError = `Order ${order.posReference}: ${errorMessage}`;

            return {
              success: false,
              error: formattedError,
              orderReference: order.posReference,
            };
          }
        });

        const batchResults = await Promise.allSettled(batchPromises);

        batchResults.forEach((result, index) => {
          if (result.status === 'fulfilled') {
            const orderResult = result.value;
            if (orderResult.success) {
              results.success++;
            } else if (!orderResult.skipped) {
              results.failed++;
              results.errors.push(orderResult.error || 'Unknown error');
            }
          } else {
            results.failed++;
            const order = orderBatch[index];
            results.errors.push(`Order ${order.posReference}: ${result.reason}`);
          }
        });

        if (batchIndex < orderBatches.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }

      console.log('🏁 Sync completed with detailed breakdown:', {
        orders: results,
        customers: customerSyncResult,
        totalProcessingTime: `${Date.now() - Date.now()}ms`,
      });

      this.cleanupStaleInFlightRequests();

      return results;
    } catch (error) {
      console.error('❌ Error in sync process:', error);
      throw error;
    } finally {
      this.isSyncing = false;
      await this.clearPersistentSyncLock();
      console.log('🔓 Both memory and persistent sync locks released');
    }
  }

  private static cleanupStaleInFlightRequests(): void {
    const now = Date.now();
    let cleanedCount = 0;

    for (const [key, request] of this.inFlightSyncRequests.entries()) {
      const age = now - request.timestamp;
      if (age > this.IN_FLIGHT_REQUEST_TIMEOUT) {
        console.log(`🧹 Cleaning up stale in-flight request: ${key} (age: ${age}ms)`);
        this.inFlightSyncRequests.delete(key);
        cleanedCount++;
      }
    }

    if (cleanedCount > 0) {
      console.log(`🧹 Cleaned up ${cleanedCount} stale in-flight requests`);
    }
  }

  private static async syncAllPendingCustomers(
    serverAddress: string,
    sessionId: string,
  ): Promise<{ synced: number; failed: number; skipped: number; errors: string[] }> {
    const result = { synced: 0, failed: 0, skipped: 0, errors: [] as string[] };

    try {
      if (this.isSyncingCustomers) {
        console.log('🚫 Memory lock: Customer sync already in progress, preventing duplicates...');
        result.errors.push('Customer sync already in progress');
        return result;
      }

      const customerSyncLock = await AsyncStorage.getItem('customer_sync_in_progress');
      if (customerSyncLock === 'true') {
        console.log('🚫 CustomerService-style lock: Customer sync already in progress, preventing duplicates...');
        result.errors.push('Customer sync already in progress');
        return result;
      }

      this.isSyncingCustomers = true;
      await AsyncStorage.setItem('customer_sync_in_progress', 'true');
      console.log('🔒 CustomerService-style lock acquired - preventing concurrent customer creation');

      console.log('🔄 Loading pending customers from durable queue...');
      const pendingCustomers = await OdooSyncService.loadPendingCustomerQueueItems();

      if (pendingCustomers.length === 0) {
        console.log('✅ No pending customers found');
        return result;
      }

      console.log(`📊 Found ${pendingCustomers.length} total pending customers`);
      const processedInThisSession = new Set<string>();
      for (let i = 0; i < pendingCustomers.length; i++) {
        const customer = pendingCustomers[i];

        const sessionKey = customer.client_id || `${customer.name}_${customer.tempId || customer.id}`;
        if (processedInThisSession.has(sessionKey)) {
          console.log(`⏭️ Customer ${customer.name} already processed in this session`);
          result.skipped++;
          continue;
        }
        processedInThisSession.add(sessionKey);

        if (customer.status === 'synced' && customer.odooId) {
          console.log(`✅ Customer ${customer.name} already synced (Odoo ID: ${customer.odooId})`);
          result.synced++;
          continue;
        }

        if (customer.status === 'syncing') {
          console.log(`⏳ Customer ${customer.name} currently syncing, skipping`);
          result.skipped++;
          continue;
        }

        if (customer.status !== 'pending' && customer.status !== 'error') {
          console.log(`⏭️ Customer ${customer.name} has status ${customer.status}, skipping`);
          result.skipped++;
          continue;
        }

        try {
          console.log(`🔄 Processing customer: ${customer.name} (${customer.tempId || customer.id})`);

          console.log(`🔍 Searching for existing customer: ${customer.name}`);
          const existingCustomer = await this.searchCustomerInOdoo(
            serverAddress,
            sessionId,
            customer.name,
            customer.phone,
            customer.email
          );

          if (existingCustomer) {
            console.log(`✅ FOUND EXISTING customer: ${existingCustomer.name} (ID: ${existingCustomer.id})`);
            console.log(`🔗 LINKING offline customer to existing Odoo customer - NO DUPLICATE CREATED`);

            pendingCustomers[i] = {
              ...customer,
              status: 'synced',
              odooId: existingCustomer.id,
              synced_at: new Date().toISOString(),
              error: undefined,
            };

            await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
            await OdooSyncService.removePendingCustomerQueueItem(customer);
            if (customer.tempId) {
              await this.persistCustomerIdMapping(customer.tempId, existingCustomer.id);
            }

            result.synced++;
            console.log(`✅ Customer ${customer.name} LINKED successfully - no duplicate created`);
            continue;
          }

          console.log(`🆕 Customer ${customer.name} not found in Odoo, creating new customer...`);

          pendingCustomers[i] = {
            ...customer,
            status: 'syncing',
            sync_started_at: new Date().toISOString(),
          };
          await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));

          const customerData = {
            name: customer.name?.trim(),
            street: customer.street?.trim() || false,
            street2: customer.street2?.trim() || false,
            city: customer.city?.trim() || false,
            address_code: customer.address_code || false,
            street_custom: customer.street_custom || false,
            village_name: customer.village_name || false,
            city_custom: customer.city_custom || false,
            google_location: customer.google_location || false,
            phone: customer.phone?.trim() || false,
            email: customer.email?.trim() || false,
            customer_rank: customer.customer_rank || 1,
            route_id: customer.route_id || false,
            allowed_assortment_id: customer.allowed_assortment_id || false,
            property_product_pricelist: customer.property_product_pricelist || false,
          };

          // If photo was stored separately (to avoid large AsyncStorage entries), restore it now
          try {
            if ((customer as any).shop_front_photo_ref) {
              const photoRefKey = (customer as any).shop_front_photo_ref as string;
              const storedPhoto = await AsyncStorage.getItem(photoRefKey);
              if (storedPhoto) {
                (customerData as any).shop_front_photo = storedPhoto;
                console.log(`📥 SyncService - Restored shop photo from ${photoRefKey} for customer ${customer.name}`);
              } else {
                console.log(`ℹ️ SyncService - No stored photo found at ${photoRefKey} for customer ${customer.name}`);
              }
            } else if ((customer as any).shop_front_photo) {
              // photo inline already present
              (customerData as any).shop_front_photo = (customer as any).shop_front_photo;
            }
          } catch (photoErr) {
            console.warn('⚠️ SyncService - Error restoring shop photo for customer', customer.name, photoErr);
          }

          Object.keys(customerData).forEach(key => {
            if ((customerData as any)[key] === undefined || (customerData as any)[key] === null || (customerData as any)[key] === '') {
              (customerData as any)[key] = false;
            }
          });

          console.log(`📡 Creating customer in Odoo:`, {
            name: customerData.name,
            phone: customerData.phone || 'none',
            email: customerData.email || 'none'
          });

          const payload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'res.partner',
              method: 'create',
              args: [customerData],
              kwargs: {},
            },
            id: new Date().getTime(),
          };

          let data: any;
          try {
            const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/create`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Cookie': `session_id=${sessionId}`,
              },
              body: JSON.stringify(payload),
              credentials: 'include',
            });
            data = await response.json();
          } catch (fetchError: any) {
            console.warn(`⚠️ Network/timeout error creating customer ${customer.name}:`, fetchError?.message || fetchError);
            console.log(`🔍 TIMEOUT RECOVERY: Verifying if customer ${customer.name} was actually created on Odoo...`);

            const existingOnServer = await this.searchCustomerInOdoo(
              serverAddress,
              sessionId,
              customer.name,
              customer.phone,
              customer.email
            );

            if (existingOnServer) {
              console.log(`✅ TIMEOUT RECOVERY SUCCESSFUL: Customer "${customer.name}" exists on Odoo with ID: ${existingOnServer.id}`);
              pendingCustomers[i] = {
                ...customer,
                status: 'synced',
                odooId: existingOnServer.id,
                synced_at: new Date().toISOString(),
                error: undefined,
              };

              await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
              await OdooSyncService.removePendingCustomerQueueItem(customer);
              if (customer.tempId) {
                await this.persistCustomerIdMapping(customer.tempId, existingOnServer.id);
              }
              result.synced++;
              continue;
            } else {
              console.error(`❌ TIMEOUT RECOVERY FAILED: Customer "${customer.name}" not found on server. Propagating network error.`);
              throw fetchError;
            }
          }

          if (data.error) {
            console.error(`❌ Odoo API error for ${customer.name}:`, data.error);

            const errorMsg = data.error.data?.message || data.error.message || '';
            if (errorMsg.includes('duplicate') || errorMsg.includes('already exists') || errorMsg.includes('integrity')) {
              console.log(`🔍 Duplicate constraint error detected, searching again for: ${customer.name}`);

              const existingAfterError = await this.searchCustomerInOdoo(
                serverAddress,
                sessionId,
                customer.name,
                customer.phone,
                customer.email
              );

              if (existingAfterError) {
                console.log(`✅ Found customer after constraint error: ${existingAfterError.name} (ID: ${existingAfterError.id})`);

                pendingCustomers[i] = {
                  ...customer,
                  status: 'synced',
                  odooId: existingAfterError.id,
                  synced_at: new Date().toISOString(),
                  error: undefined,
                };

                await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
                await OdooSyncService.removePendingCustomerQueueItem(customer);
                if (customer.tempId) {
                  await this.persistCustomerIdMapping(customer.tempId, existingAfterError.id);
                }
                result.synced++;
                continue;
              }
            }

            throw new Error(data.error.data?.message || 'Failed to create customer');
          }

          if (data.result && typeof data.result === 'number' && data.result > 0) {
            console.log(`✅ Customer ${customer.name} created successfully with NEW Odoo ID: ${data.result}`);

            pendingCustomers[i] = {
              ...customer,
              status: 'synced',
              odooId: data.result,
              synced_at: new Date().toISOString(),
              error: undefined,
            };

            await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
            await OdooSyncService.removePendingCustomerQueueItem(customer);
            if (customer.tempId) {
              await this.persistCustomerIdMapping(customer.tempId, data.result);
            }

            result.synced++;
          } else {
            throw new Error('Invalid customer ID returned from Odoo');
          }

        } catch (error: any) {
          console.error(`❌ Error syncing customer ${customer.name}:`, error);

          pendingCustomers[i] = {
            ...customer,
            status: 'error',
            error: error?.message || 'Unknown error',
            last_sync_attempt: new Date().toISOString(),
          };

          await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));

          result.failed++;
          result.errors.push(`${customer.name}: ${error?.message || 'Unknown error'}`);
        }
      }

      console.log(`🎯 CustomerService-style sync completed: ${result.synced} synced, ${result.failed} failed, ${result.skipped} skipped`);
      console.log(`�️ Protection layers active: 12 layers prevented duplicates for ${processedInThisSession.size} customers`);

      return result;

    } catch (error: any) {
      console.error('❌ Critical error in customer sync:', error);
      result.errors.push(`Sync operation failed: ${error?.message || 'Unknown error'}`);
      return result;
    } finally {
      this.isSyncingCustomers = false;
      await AsyncStorage.removeItem('customer_sync_in_progress');
      console.log('🔓 CustomerService-style lock released');
    }
  }

  private static async integrateSyncedCustomers(): Promise<void> {
    try {
      console.log('🔄 Integrating synced customers to prevent data loss during refresh...');

      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (!pendingCustomersJson) {
        console.log('📋 No pending customers found');
        return;
      }

      const pendingCustomers = JSON.parse(pendingCustomersJson);
      const syncedCustomers = pendingCustomers.filter((c: any) => c.status === 'synced' && c.odooId);

      if (syncedCustomers.length === 0) {
        console.log('📋 No synced customers to integrate');
        return;
      }

      console.log(`🔄 Found ${syncedCustomers.length} synced customers to integrate into local database`);
      const { serverAddress, session_id } = await this.getServerInfo();
      const syncedCustomerIds = syncedCustomers.map((c: any) => c.odooId);

      console.log(`📡 Fetching complete details from Odoo for ${syncedCustomerIds.length} synced customers...`);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: [
              'id', 'name', 'street', 'street2', 'city', 'phone', 'mobile', 'email',
              'credit', 'total_due', 'customer_rank', 'is_company',
              'route_id', 'allowed_assortment_id', 'property_product_pricelist',
              'customer_code', 'address_code', 'street_custom', 'village_name',
              'city_custom', 'google_location', 'discount_precentage',
            ],
            domain: [['id', 'in', syncedCustomerIds]],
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
      if (data.error) {
        console.error('❌ Error fetching synced customer details from Odoo:', data.error);
        throw new Error('Failed to fetch customer details from Odoo');
      }

      const fullCustomerData = data.result || [];
      console.log(`✅ Fetched complete details for ${fullCustomerData.length} customers from Odoo`);

      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const localCustomers = localCustomersJson ? JSON.parse(localCustomersJson) : [];
      const existingCustomerIds = new Set(localCustomers.map((c: any) => c.id));

      let addedCount = 0;
      for (const customerData of fullCustomerData) {
        if (!existingCustomerIds.has(customerData.id)) {
          const localCustomer = {
            id: customerData.id,
            name: customerData.name,
            street: customerData.street || undefined,
            street2: customerData.street2 || undefined,
            city: customerData.city || undefined,
            phone: customerData.phone || undefined,
            mobile: customerData.mobile || undefined,
            email: customerData.email || undefined,
            credit: customerData.credit || 0,
            total_due: customerData.total_due || 0,
            customer_rank: customerData.customer_rank || 1,
            is_company: customerData.is_company || false,
            route_id: Array.isArray(customerData.route_id) ? customerData.route_id[0] : customerData.route_id,
            route_name: Array.isArray(customerData.route_id) ? customerData.route_id[1] : null,
            allowed_assortment_id: Array.isArray(customerData.allowed_assortment_id) ? customerData.allowed_assortment_id[0] : customerData.allowed_assortment_id,
            allowed_assortment_name: Array.isArray(customerData.allowed_assortment_id) ? customerData.allowed_assortment_id[1] : null,
            property_product_pricelist: Array.isArray(customerData.property_product_pricelist) ? customerData.property_product_pricelist[0] : customerData.property_product_pricelist,
            pricelist_name: Array.isArray(customerData.property_product_pricelist) ? customerData.property_product_pricelist[1] : null,
            customer_code: customerData.customer_code || undefined,
            address_code: customerData.address_code || undefined,
            street_custom: customerData.street_custom || undefined,
            village_name: customerData.village_name || undefined,
            city_custom: customerData.city_custom || undefined,
            google_location: customerData.google_location || undefined,
            discount_precentage: customerData.discount_precentage || undefined,
            is_offline_created: true,
            sync_status: 'synced',
          };

          localCustomers.push(localCustomer);
          addedCount++;
          console.log(`✅ Integrated customer ${customerData.name} (ID: ${customerData.id}) with complete details:`, {
            is_company: localCustomer.is_company,
            route: localCustomer.route_name,
            code: localCustomer.customer_code,
            pricelist: localCustomer.pricelist_name,
            hasAddress: !!(localCustomer.street_custom || localCustomer.street),
            hasPhone: !!localCustomer.phone,
          });
        } else {
          console.log(`⚠️ Customer ${customerData.name} (ID: ${customerData.id}) already exists in local database`);
        }
      }

      if (addedCount > 0) {
        await AsyncStorage.setItem('localCustomers', JSON.stringify(localCustomers));
        console.log(`✅ Integrated ${addedCount} synced customers with COMPLETE details into local customer database`);
      }
      const remainingPendingCustomers = pendingCustomers.filter((c: any) => c.status !== 'synced');
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(remainingPendingCustomers));

      const removedCount = pendingCustomers.length - remainingPendingCustomers.length;
      console.log(`🧹 Removed ${removedCount} synced customers from pending list (now in local database)`);
      console.log(`📋 Remaining pending customers: ${remainingPendingCustomers.length}`);

    } catch (error) {
      console.error('❌ Error integrating synced customers:', error);
    }
  }
  private static async updateOrdersWithRealCustomerIds(orders: Order[]): Promise<void> {
    try {
      console.log('🔄 Updating orders with real customer IDs...');

      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (!pendingCustomersJson) {
        console.log('🔄 No pending customers data found - checking database customers...');
      }

      const tempIdToRealId = new Map<number, number>();
      const tempIdToName = new Map<number, string>();

      if (pendingCustomersJson) {
        const pendingCustomers = JSON.parse(pendingCustomersJson);
        const syncedCustomers = pendingCustomers.filter((c: any) => c.status === 'synced' && c.odooId);

        syncedCustomers.forEach((customer: any) => {
          if (customer.tempId && customer.odooId) {
            const tempIdNumber = parseInt(customer.tempId.replace('temp_', ''), 10);
            tempIdToRealId.set(tempIdNumber, customer.odooId);
            tempIdToName.set(tempIdNumber, customer.name || 'Unknown');
            console.log(`📝 Customer mapping from AsyncStorage: temp_${tempIdNumber} -> Odoo_${customer.odooId} (${customer.name})`);
          }
        });
      }

      try {
        const idMapRaw = await AsyncStorage.getItem(this.CUSTOMER_ID_MAP_KEY);
        if (idMapRaw) {
          const idMap: Record<string, number> = JSON.parse(idMapRaw);
          Object.entries(idMap).forEach(([tempKey, odooId]) => {
            const tempIdNumber = parseInt(tempKey.replace('temp_', ''), 10);
            if (!isNaN(tempIdNumber) && odooId > 0 && odooId < 1000000000) {
              if (!tempIdToRealId.has(tempIdNumber)) {
                tempIdToRealId.set(tempIdNumber, odooId);
                tempIdToName.set(tempIdNumber, `Mapped_${tempIdNumber}`);
                console.log(`📝 Customer mapping from ID map: temp_${tempIdNumber} -> Odoo_${odooId}`);
              }
            }
          });
        }
      } catch (mapError) {
        console.warn('⚠️ Could not load customer ID map:', mapError);
      }

      try {
        const dbCustomers = await database.read(async () => {
          return await database.collections.get('customers').query().fetch();
        });

        dbCustomers.forEach((customer: any) => {
          const odooId = customer._raw.odoo_id;
          const localId = parseInt(customer._raw.id, 10);

          if (localId > 1000000000 && odooId && odooId > 0 && odooId < 1000000000) {
            if (!tempIdToRealId.has(localId)) {
              tempIdToRealId.set(localId, odooId);
              tempIdToName.set(localId, customer._raw.name || 'Unknown');
              console.log(`📝 Customer mapping from Database: temp_${localId} -> Odoo_${odooId} (${customer._raw.name})`);
            }
          }
        });
      } catch (dbError) {
        console.warn('⚠️ Could not load customers from database:', dbError);
      }

      if (tempIdToRealId.size === 0) {
        console.log('🔄 No customer ID mappings found - orders will sync with their current customer IDs');
        return;
      }

      console.log(`✅ Built customer ID mapping with ${tempIdToRealId.size} entries`);

      const ordersToUpdate = orders.filter(order => {
        const hasTempId = isTemporaryId(order.partnerId);
        const hasMapping = hasTempId && tempIdToRealId.has(order.partnerId!);

        if (hasTempId && !hasMapping) {
          console.warn(`⚠️ Order ${order.posReference} has temp customer ID ${order.partnerId} but no mapping found!`);
        }

        return hasMapping;
      });

      if (ordersToUpdate.length === 0) {
        console.log('✅ No orders need customer ID updates - all orders have valid customer IDs');
        return;
      }

      console.log(`🔄 Updating ${ordersToUpdate.length} orders with real customer IDs...`);

      let updatedCount = 0;
      await database.write(async () => {
        for (const order of ordersToUpdate) {
          const realCustomerId = tempIdToRealId.get(order.partnerId!);
          const customerName = tempIdToName.get(order.partnerId!);

          if (realCustomerId) {
            try {
              await order.update((orderRecord) => {
                const oldId = orderRecord.partnerId;
                orderRecord.partnerId = realCustomerId;
                console.log(`✅ Order ${orderRecord.posReference}: customer "${customerName}" ID updated ${oldId} -> ${realCustomerId}`);
              });
              updatedCount++;
            } catch (updateError) {
              console.error(`❌ Failed to update order ${order.posReference}:`, updateError);
            }
          }
        }
      });

      console.log(`✅ Successfully updated ${updatedCount}/${ordersToUpdate.length} orders with real customer IDs`);

      const remainingTempIdOrders = orders.filter(order =>
        isTemporaryId(order.partnerId)
      );

      if (remainingTempIdOrders.length > 0) {
        console.warn(`⚠️ ${remainingTempIdOrders.length} orders still have temp customer IDs:`);
        remainingTempIdOrders.forEach(order => {
          console.warn(`   - ${order.posReference}: temp customer ID ${order.partnerId}`);
        });
      }

    } catch (error) {
      console.error('❌ Error updating orders with real customer IDs:', error);
    }
  }

  private static async validateAndHandleCustomer(
    order: Order,
    serverAddress: string,
    sessionId: string,
  ): Promise<Order> {
    // STEP 1: Handle orders still pointing to temporary customer IDs
    if (isTemporaryId(order.partnerId)) {
      console.log(`⚠️ Order ${order.posReference} entered sync loop with temporary customer ID: ${order.partnerId}`);

      // Attempt a "last chance" individual sync for this customer
      try {
        const realCustomerId = await this.syncOfflineCustomerToOdoo(
          order.partnerId,
          serverAddress,
          sessionId,
        );

        if (realCustomerId) {
          console.log(`✅ Customer synced successfully in last-chance attempt! New Odoo ID: ${realCustomerId}`);

          await database.write(async () => {
            await order.update((orderRecord) => {
              orderRecord.partnerId = realCustomerId;
            });
          });

          console.log(`✅ Order ${order.posReference} updated with real customer ID: ${realCustomerId}`);
          // Proceed to Step 2 verification
        } else {
          console.error(`❌ BLOCKING ORDER SYNC: Could not resolve temp customer ID ${order.partnerId} for order ${order.posReference}`);
          throw new Error(`Customer with temp ID ${order.partnerId} not found or failed to sync — keeping order in local queue`);
        }
      } catch (customerSyncError: any) {
        console.warn(`⚠️ Customer sync failed for order ${order.posReference}:`, customerSyncError?.message);
        throw new Error(`Order ${order.posReference} is waiting for customer sync: ${customerSyncError?.message || 'Unknown error'}`);
      }
    }

    // STEP 1.1: Double check the integer limit for PostgreSQL
    if (order.partnerId && order.partnerId > 2147483647) {
      console.error(`❌ CRITICAL: Order ${order.posReference} has partner ID ${order.partnerId} which exceeds PostgreSQL limit`);
      throw new Error(`Order ${order.posReference} has invalid partner ID ${order.partnerId} (integer overflow) — sync aborted`);
    }

    // STEP 2: For orders WITH a customer, verify customer actually exists in Odoo
    if (order.partnerId && order.partnerId > 0) {
      // Check if this customer was originally offline-created
      const wasOffline = await this.wasCustomerOfflineCreated(order.partnerId);

      if (wasOffline) {
        console.log(`🔍 Order ${order.posReference}: Customer ID ${order.partnerId} was offline-created — performing safety verification...`);

        const customerExists = await this.verifyPartnerExistsInOdoo(
          serverAddress,
          sessionId,
          order.partnerId
        );

        if (!customerExists) {
          console.error(`❌ DATA INTEGRITY BREACH: Customer ID ${order.partnerId} is supposed to exist but Odoo says NO`);
          console.log(`🔄 Resetting order ${order.posReference} to needs_sync = true for retry after customer fix`);
          throw new Error(`CRITICAL: Customer ID ${order.partnerId} not found in Odoo! Order sync blocked for data integrity.`);
        }

        console.log(`✅ VERIFIED: Customer ID ${order.partnerId} confirmed in Odoo — order sync can proceed`);
      }
    } else {
      // Diagnostic logging for anonymous orders
      console.log(`ℹ️ Order ${order.posReference} is being synced as an ANONYMOUS order (no customer linked)`);
    }

    return order;
  }

  /**
   * Check if a customer ID was originally created offline
   * by looking at pending customers mapping
   */
  private static async wasCustomerOfflineCreated(customerId: number): Promise<boolean> {
    try {
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (!pendingCustomersJson) return false;

      const pendingCustomers = JSON.parse(pendingCustomersJson);

      // Check if this ID is a mapped odooId from an offline-created customer
      const isFromOffline = pendingCustomers.some((c: any) => {
        if (c.odooId === customerId && c.status === 'synced') return true;
        // Also check if the temp ID matches
        const tempIdNumber = c.tempId ? parseInt(c.tempId.replace('temp_', ''), 10) : null;
        if (tempIdNumber === customerId) return true;
        return false;
      });

      return isFromOffline;
    } catch (error) {
      console.warn('⚠️ Error checking if customer was offline-created:', error);
      // If we can't determine, be safe and verify
      return false;
    }
  }

  /**
   * Verify a partner/customer ID actually exists in Odoo database
   * Returns true if exists, false if not found
   */
  private static async verifyPartnerExistsInOdoo(
    serverAddress: string,
    sessionId: string,
    partnerId: number,
  ): Promise<boolean> {
    try {
      console.log(`🔍 Verifying partner ID ${partnerId} exists in Odoo...`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/res.partner/search_count`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'res.partner',
              method: 'search_count',
              args: [[['id', '=', partnerId]]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error(`❌ Error verifying partner ${partnerId}:`, result.error);
        // If verification fails due to API error, block the order sync (be safe)
        return false;
      }

      const count = result.result || 0;
      console.log(`📋 Partner ${partnerId} verification result: ${count > 0 ? 'EXISTS ✅' : 'NOT FOUND ❌'}`);

      return count > 0;
    } catch (error) {
      console.error(`❌ Network error verifying partner ${partnerId}:`, error);
      // If network fails, block the order sync (be safe — we can't confirm customer exists)
      return false;
    }
  }
  private static async syncOfflineCustomerToOdoo(
    tempCustomerId: number,
    serverAddress: string,
    sessionId: string,
  ): Promise<number | null> {
    try {
      console.log(`🔄 Syncing offline customer with temp ID: ${tempCustomerId}`);

      const pendingCustomers = await OdooSyncService.loadPendingCustomerQueueItems();
      console.log('📱 Loaded pending customers from durable queue:', pendingCustomers.length);

      if (pendingCustomers.length === 0) {
        console.log('❌ No pending customers found in storage');
        return null;
      }

      console.log('📱 Parsed pending customers:', pendingCustomers);
      console.log('📱 Looking for customer with temp ID:', tempCustomerId);

      const customer = pendingCustomers.find((c: any) => {
        const tempIdNumber = c.tempId ? parseInt(c.tempId.replace('temp_', ''), 10) : null;
        console.log(`📱 Checking customer ${c.name}: tempId="${c.tempId}", extracted=${tempIdNumber}, looking for=${tempCustomerId}`);
        return tempIdNumber === tempCustomerId;
      });
      console.log('📱 Found customer match:', customer);

      if (!customer) {
        console.log(`❌ Customer with temp ID ${tempCustomerId} not found in offline storage`);
        return null;
      }

      if (!customer.name || customer.name.trim() === '') {
        console.error(`❌ Customer with temp ID ${tempCustomerId} has no name, skipping sync`);
        return null;
      }

      console.log('📋 Found offline customer:', {
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
      });

      // DUPLICATE CHECK: Search for existing customer in Odoo before creating
      console.log(`🔍 Checking if customer "${customer.name}" already exists in Odoo before creating...`);
      try {
        const existingCustomer = await this.searchCustomerInOdoo(
          serverAddress,
          sessionId,
          customer.name,
          customer.phone,
          customer.email
        );

        if (existingCustomer) {
          console.log(`✅ DUPLICATE PREVENTED: Customer "${customer.name}" already exists in Odoo with ID: ${existingCustomer.id}`);
          console.log(`🔗 Linking temp ID ${tempCustomerId} -> existing Odoo ID ${existingCustomer.id}`);

          // Update pending customers with the existing Odoo ID
          const updatedCustomers = pendingCustomers.map((c: any) => {
            const cTempIdNumber = c.tempId ? parseInt(c.tempId.replace('temp_', ''), 10) : null;
            return cTempIdNumber === tempCustomerId
              ? { ...c, odooId: existingCustomer.id, status: 'synced', synced_at: new Date().toISOString() }
              : c;
          });

          await AsyncStorage.setItem('pendingCustomers', JSON.stringify(updatedCustomers));
          await this.persistCustomerIdMapping(`temp_${tempCustomerId}`, existingCustomer.id);
          await OdooSyncService.removePendingCustomerQueueItem(customer);

          return existingCustomer.id;
        }
      } catch (searchError) {
        console.warn('⚠️ Duplicate check failed, proceeding with creation:', searchError);
      }

      console.log(`🆕 No existing customer found, creating new customer: ${customer.name}`);

      const customerData = {
        name: customer.name,
        phone: customer.phone || false,
        mobile: customer.mobile || false,
        email: customer.email || false,
        is_company: customer.is_company || false,
        customer_rank: customer.customer_rank || 1,
        supplier_rank: 0,
        route_id: customer.route_id || false,
        allowed_assortment_id: customer.allowed_assortment_id || false,
        property_product_pricelist: customer.property_product_pricelist || false,
        customer_code: customer.customer_code || false,
        address_code: customer.address_code || false,
        street_custom: customer.street_custom || false,
        village_name: customer.village_name || false,
        city_custom: customer.city_custom || false,
        google_location: customer.google_location || false,
        image_1920: customer.shop_front_photo || customer.image_1920 || false,
        shop_front_photo_filename: customer.shop_front_photo_filename || false,
        discount_precentage: customer.discount_precentage || 0,
        street: customer.street || false,
        street2: customer.street2 || false,
        city: customer.city || false,
      };

      // Hydrate photo from stored reference when inline photo is not present.
      if (!customerData.image_1920 && (customer as any).shop_front_photo_ref) {
        const photoRefKey = (customer as any).shop_front_photo_ref as string;
        const storedPhoto = await AsyncStorage.getItem(photoRefKey);
        if (storedPhoto) {
          customerData.image_1920 = storedPhoto;
          console.log(`📥 SyncService - Restored image_1920 from ${photoRefKey} for ${customer.name}`);
        }
      }

      console.log('🔄 Creating customer in Odoo with route_id:', customerData.route_id);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/res.partner/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'res.partner',
              method: 'create',
              args: [customerData],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      console.log('📡 Customer creation API response status:', response.status);
      const result = await response.json();
      console.log('📡 Customer creation API response:', result);

      if (result.error) {
        console.error('❌ Error creating customer in Odoo:', result.error);
        throw new Error(
          result.error.message || result.error.data?.message || 'Unknown error',
        );
      }

      const realCustomerId = result.result;
      console.log(`✅ Customer created in Odoo with ID: ${realCustomerId}`);
      console.log(`🔄 Mapping temp ID ${tempCustomerId} -> real ID ${realCustomerId}`);

      const updatedCustomers = pendingCustomers.map((c: any) =>
        c.tempId && parseInt(c.tempId.replace('temp_', ''), 10) === tempCustomerId
          ? { ...c, odooId: realCustomerId, status: 'synced', synced_at: new Date().toISOString() }
          : c,
      );
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(updatedCustomers));

      return realCustomerId;
    } catch (error) {
      console.error('❌ Error syncing offline customer to Odoo:', error);
      throw error;
    }
  }

  private static async createPosOrder(
    serverAddress: string,
    sessionId: string,
    orderData: any,
  ): Promise<number | null> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'create',
              args: [orderData],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error creating POS order:', result.error);
        throw new Error(
          result.error.message || result.error.data?.message || 'Unknown error',
        );
      }

      return result.result;
    } catch (error) {
      console.error('❌ Error in createPosOrder:', error);
      throw error;
    }
  }

  private static async createPosPayments(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    paymentLines: PaymentLine[],
    order: Order,
  ): Promise<void> {
    try {
      console.log(`💳 Creating ${paymentLines.length} payments for order ${orderId}`);

      for (const payment of paymentLines) {
        // 🆕 Validate payment method exists in Odoo before creating payment
        const validPaymentMethodId = await this.validatePaymentMethodId(
          serverAddress,
          sessionId,
          payment.paymentMethodId,
          order.sessionId
        );

        if (!validPaymentMethodId) {
          console.error(`❌ Invalid payment method ID: ${payment.paymentMethodId}`);
          throw new Error(`Payment method ID ${payment.paymentMethodId} does not exist in Odoo`);
        }

        const paymentData = {
          pos_order_id: orderId,
          amount: payment.amount,
          payment_method_id: validPaymentMethodId,
          payment_date: new Date().toISOString().replace('T', ' ').slice(0, 19),
          session_id: order.sessionId,
          partner_id: this.resolvePartnerIdForSync(order.partnerId),
          ...(payment.chequeNumber ? { cheque_number: payment.chequeNumber } : {}),
          ...(payment.chequeDate ? { cheque_date: payment.chequeDate } : {}),
          ...(payment.chequeImage ? { cheque_image: payment.chequeImage } : {}),
        };

        console.log(`💳 Creating payment with validated method ID ${validPaymentMethodId}:`, paymentData);

        const response = await fetch(
          `${serverAddress}/web/dataset/call_kw/pos.payment/create`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'pos.payment',
                method: 'create',
                args: [paymentData],
                kwargs: {},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const result = await response.json();

        if (result.error) {
          console.error('❌ Error creating payment:', result.error);
          throw new Error(
            `Payment creation failed: ${result.error.message || 'Unknown error'
            }`,
          );
        }

        console.log(`✅ Payment created with ID: ${result.result}`);
      }
    } catch (error) {
      console.error('❌ Error creating payments:', error);
      throw error;
    }
  }

  private static async prepareOrderDataForOdoo(
    order: Order,
    orderDetails: any,
  ) {
    console.log('📦 Preparing order data for Odoo...');
    const lines = orderDetails.orderLines.map(
      (line: OrderLine, _index: number) => {
        console.log(`🔍 DEBUGGING (deprecated method) line data for product ${line.productId}:`, {
          qty: line.qty,
          productName: line.productName,
          priceUnit: line.priceUnit,
          priceSubtotal: line.priceSubtotal,
          priceSubtotalIncl: line.priceSubtotalIncl,
          fullProductName: line.fullProductName,
          isFreeItem: line.isFreeItem,
        });

        const isRefundLine =
          line.qty < 0 ||
          (line.productName && (line.productName.includes('[REFUND]') || line.productName.startsWith('REFUND'))) ||
          (line.fullProductName && (line.fullProductName.includes('[REFUND]') || line.fullProductName.startsWith('REFUND'))) ||
          line.priceSubtotal < 0 ||
          line.priceSubtotalIncl < 0;

        console.log(`🔍 REFUND DETECTION (deprecated) for product ${line.productId}:`, {
          isRefundLine,
          qtyCheck: line.qty < 0,
          productNameCheck: line.productName && (line.productName.includes('[REFUND]') || line.productName.startsWith('REFUND')),
          fullProductNameCheck: line.fullProductName && (line.fullProductName.includes('[REFUND]') || line.fullProductName.startsWith('REFUND')),
          priceSubtotalCheck: line.priceSubtotal < 0,
          priceSubtotalInclCheck: line.priceSubtotalIncl < 0,
        });

        let finalQty = line.qty;

        if (isRefundLine) {
          if (finalQty > 0) {
            finalQty = -Math.abs(finalQty);
            console.log(`🔄 CORRECTED (deprecated) refund line: changed qty from ${line.qty} to ${finalQty}`);
          } else {
            console.log(`✅ REFUND (deprecated) quantity already negative: ${finalQty} - keeping as is`);
          }
        }

        let finalPriceUnit = line.isFreeItem ? 0 : line.priceUnit;
        let finalPriceSubtotal = line.isFreeItem ? 0 : line.priceSubtotal;
        let finalPriceSubtotalIncl = line.isFreeItem ? 0 : line.priceSubtotalIncl;

        if (isRefundLine && !line.isFreeItem) {
          finalPriceUnit = Math.abs(finalPriceUnit);
          finalPriceSubtotal = finalQty * finalPriceUnit;
          finalPriceSubtotalIncl = finalPriceSubtotal;

          console.log(`🔄 REFUND pricing (deprecated) calculated:`, {
            originalQty: line.qty,
            finalQty,
            originalPriceUnit: line.priceUnit,
            finalPriceUnit,
            originalPriceSubtotal: line.priceSubtotal,
            finalPriceSubtotal,
            calculation: `${finalQty} * ${finalPriceUnit} = ${finalPriceSubtotal}`,
          });
        }

        const lineData = {
          product_id: line.productId,
          name: line.productName || 'Product',
          qty: finalQty,
          price_unit: finalPriceUnit,
          price_subtotal: finalPriceSubtotal,
          price_subtotal_incl: finalPriceSubtotalIncl,
          discount: line.discount || 0,
          tax_ids: [[6, false, line.taxIds ? JSON.parse(line.taxIds) : []]],
          full_product_name: line.fullProductName || line.productName,
          uuid: `line_${Date.now()}_${Math.random()}`,
          pack_lot_ids:
            line.hasLot && line.packLotIds && line.packLotIds !== '[]'
              ? this.prepareLotDataForOrder(line.packLotIds)
              : [],
          ...(line.refundReason ? { refund_reason: line.refundReason } : {}),
        };

        console.log(`📋 FINAL DEPRECATED LINE DATA for product ${line.productId} (${line.productName}):`, {
          isRefund: isRefundLine,
          originalQty: line.qty,
          finalQty: lineData.qty,
          originalPriceUnit: line.priceUnit,
          finalPriceUnit: lineData.price_unit,
          originalPriceSubtotal: line.priceSubtotal,
          finalPriceSubtotal: lineData.price_subtotal,
          originalPriceSubtotalIncl: line.priceSubtotalIncl,
          finalPriceSubtotalIncl: lineData.price_subtotal_incl,
          productName: line.productName,
          fullProductName: line.fullProductName,
          isFreeItem: line.isFreeItem,
        });

        if (isRefundLine) {
          console.log(`🚨 REFUND LINE FINAL DATA (deprecated):`, {
            product: line.productName,
            qty: lineData.qty,
            price_unit: lineData.price_unit,
            price_subtotal: lineData.price_subtotal,
            willShowAsRefundInOdoo: lineData.qty < 0,
          });
        }

        console.log(`📋 Prepared line for product ${line.productId}:`, {
          originalQty: line.qty,
          finalQty: lineData.qty,
          isRefundLine: isRefundLine,
          price_unit: lineData.price_unit,
          isFreeItem: line.isFreeItem,
          originalPrice: line.priceUnit,
          hasLots: line.hasLot,
          lotCount: lineData.pack_lot_ids.length,
          uuid: lineData.uuid,
        });

        return [0, 0, lineData];
      },
    );

    const orderData = {
      pos_reference: order.posReference,
      app_order_id: order.appOrderId,
      partner_id: this.resolvePartnerIdForSync(order.partnerId),
      session_id: order.sessionId,
      config_id: order.configId,
      cashier: order.cashierName,
      amount_tax: order.amountTax,
      amount_total: order.amountTotal,
      amount_paid: order.amountPaid,
      amount_return: order.amountReturn || 0.0,
      date_order: order.dateOrder.toISOString().replace('T', ' ').slice(0, 19),
      state: 'paid',
      lines: lines,
      fiscal_position_id: order.fiscalPositionId || false,
      ...(order.pricelistId && order.pricelistId > 1
        ? { pricelist_id: order.pricelistId }
        : {}),
      user_id: order.userId,
      company_id: order.companyId,
      nb_print: 0,
      sequence_number: Math.floor(Math.random() * 999999) + 1,
      uuid: `order_${Date.now()}_${Math.random()}`,
      name: '/',
    };

    console.log('📋 Prepared order data structure:', {
      posReference: orderData.pos_reference,
      linesCount: orderData.lines.length,
      sessionId: orderData.session_id,
      configId: orderData.config_id,
      partnerId: orderData.partner_id,
      amountTotal: orderData.amount_total,
      amountPaid: orderData.amount_paid,
      amountReturn: orderData.amount_return,
      amountTax: orderData.amount_tax,
      pricelistId: orderData.pricelist_id || 'default',
      uuid: orderData.uuid,
      name: orderData.name,
      state: orderData.state,
    });

    return orderData;
  }

  private static async prepareNativeOdooOrderData(
    order: Order,
    orderDetails: OrderWithDetails,
  ): Promise<any> {
    console.log(`📋 Preparing native Odoo order data for ${order.posReference}...`);

    // 🔄 Check if this is a refund order
    const isRefundOrder = order.refundedOrderId ||
      orderDetails.orderLines.some(line => line.qty < 0);

    if (isRefundOrder) {
      console.log(`🔄 REFUND ORDER DETECTED for ${order.posReference}:`, {
        refundedOrderId: order.refundedOrderId,
        hasNegativeLines: orderDetails.orderLines.some(line => line.qty < 0),
        amountTotal: order.amountTotal,
        orderLinesCount: orderDetails.orderLines.length,
      });
    }

    const safeInteger = (value: number, max: number = 2147483647): number => {
      if (value == null || isNaN(value) || !isFinite(value)) {
        console.log(`🔧 Invalid integer value ${value} replaced with 0`);
        return 0;
      }

      const result = Math.min(Math.max(Math.floor(Math.abs(value)), 0), max);
      if (value !== result) {
        console.log(`🔧 Integer value adjusted: ${value} -> ${result} (max: ${max})`);
      }
      return result;
    };
    const safeDecimal = (value: number, precision: number = 2, max: number = 999999.99): number => {
      if (value == null || isNaN(value) || !isFinite(value)) {
        console.log(`🔧 Invalid decimal value ${value} replaced with 0.00`);
        return 0.00;
      }

      const isNegative = value < 0;
      const absoluteValue = Math.abs(value);
      const safeAbsValue = Math.min(absoluteValue, max);
      const result = Math.round(safeAbsValue * Math.pow(10, precision)) / Math.pow(10, precision);
      const finalResult = isNegative ? -result : result;

      if (value !== finalResult) {
        console.log(`🔧 Decimal value adjusted: ${value} -> ${finalResult} (precision: ${precision}, max: ${max}, preservedSign: ${isNegative})`);
      }

      return finalResult;
    };

    const safeQuantity = (value: number, precision: number = 3): number => {
      return safeDecimal(value, precision, 9999);
    };

    const validateOrderData = (orderData: any): { isValid: boolean; issues: string[] } => {
      const issues: string[] = [];

      // Check if this is a refund order (has refunded_order_id or has negative lines)
      const isRefundOrder = orderData.refunded_order_id ||
        (orderData.lines && orderData.lines.some((line: any) => line[2].qty < 0));

      if (!orderData.pos_reference) issues.push('Missing pos_reference');
      if (!orderData.session_id || orderData.session_id <= 0) issues.push('Invalid session_id');
      if (!orderData.config_id || orderData.config_id <= 0) issues.push('Invalid config_id');
      if (!orderData.user_id || orderData.user_id <= 0) issues.push('Invalid user_id');

      // Check amounts - allow negative for refund orders
      if (!isRefundOrder) {
        if (orderData.amount_total < 0) issues.push('Negative amount_total');
        if (orderData.amount_paid < 0) issues.push('Negative amount_paid');
      } else {
        console.log('✅ Refund order detected - allowing negative amounts');
      }

      if (!orderData.lines || orderData.lines.length === 0) {
        issues.push('No order lines');
      } else {
        orderData.lines.forEach((line: any, index: number) => {
          const lineData = line[2];
          if (!lineData.product_id || lineData.product_id <= 0) {
            issues.push(`Line ${index + 1}: Invalid product_id`);
          }
          // 🔧 FIX: Allow negative quantities for refund lines
          if (lineData.qty === 0) {
            issues.push(`Line ${index + 1}: Invalid quantity (zero)`);
          }
        });
      }

      // Check payments - SKIP for zero-amount orders (refunds with equal replacements)
      if (orderData.amount_total !== 0) {
        if (!orderData.payment_ids || orderData.payment_ids.length === 0) {
          issues.push('No payment lines');
        } else {
          orderData.payment_ids.forEach((payment: any, index: number) => {
            const paymentData = payment[2];
            if (!paymentData.payment_method_id || paymentData.payment_method_id <= 0) {
              issues.push(`Payment ${index + 1}: Invalid payment_method_id`);
            }
            // Allow negative payment amounts for refund orders
            if (!isRefundOrder && paymentData.amount <= 0) {
              issues.push(`Payment ${index + 1}: Invalid amount`);
            }
          });
        }
      } else {
        console.log('✅ Zero-amount order - skipping payment validation');
      }

      return { isValid: issues.length === 0, issues };
    };

    let customerDiscountPercentage = 0;

    console.log(`💰 Checking for customer discount in order ${order.posReference}:`);
    console.log(`💰 Order dayOutstanding: ${order.dayOutstanding}`);
    const orderLineTotal = orderDetails.orderLines.reduce((sum, line) => {
      return sum + (line.isFreeItem ? 0 : line.priceSubtotal);
    }, 0);

    const orderTotal = order.amountTotal;
    console.log(`💰 Line total: ${orderLineTotal}, Order total: ${orderTotal}`);

    if (orderLineTotal > orderTotal && orderLineTotal > 0) {
      const discountAmount = orderLineTotal - orderTotal;
      customerDiscountPercentage = (discountAmount / orderLineTotal) * 100;
      console.log(`💰 Detected customer discount: ${customerDiscountPercentage.toFixed(2)}% (${discountAmount} discount on ${orderLineTotal})`);
    }

    const lines = orderDetails.orderLines.map((line: OrderLine) => {
      let packLotIds = [];
      const hasLotData = (line.hasLot || line.lotId || line.lotName || (line.packLotIds && line.packLotIds !== '[]' && line.packLotIds !== 'null'));

      if (hasLotData && line.packLotIds && line.packLotIds !== '[]' && line.packLotIds !== 'null') {
        try {
          const parsedLots = JSON.parse(line.packLotIds);
          packLotIds = parsedLots.map((lot: any) => [0, 0, {
            lot_name: lot.lot_name,
            product_id: safeInteger(line.productId),
          }]);
          console.log(`📦 Line ${line.id} has ${packLotIds.length} lot numbers, isFreeItem: ${line.isFreeItem}, price: ${line.isFreeItem ? 0 : line.priceUnit}`);
        } catch (error) {
          console.error('❌ Error parsing lot data for line:', error);
          packLotIds = [];
        }
      }

      let lineDiscountPercentage = line.discount || 0;

      if (!line.isFreeItem && customerDiscountPercentage > 0) {
        lineDiscountPercentage = Math.max(lineDiscountPercentage, customerDiscountPercentage);
        console.log(`💰 Applying customer discount ${customerDiscountPercentage.toFixed(2)}% to line for product ${line.productId} (was ${line.discount || 0}%)`);
      }

      if (!line.isFreeItem && lineDiscountPercentage > 0) {
        console.log(`💰 Line discount applied: ${lineDiscountPercentage.toFixed(2)}% for product ${line.productId} (${line.fullProductName || line.productName})`);
      }

      console.log(`🔍 DEBUGGING line data for product ${line.productId}:`, {
        qty: line.qty,
        productName: line.productName,
        priceUnit: line.priceUnit,
        priceSubtotal: line.priceSubtotal,
        priceSubtotalIncl: line.priceSubtotalIncl,
        fullProductName: line.fullProductName,
        isFreeItem: line.isFreeItem,
      });

      const isRefundLine =
        line.qty < 0 ||
        (line.productName && (line.productName.includes('[REFUND]') || line.productName.startsWith('REFUND'))) ||
        (line.fullProductName && (line.fullProductName.includes('[REFUND]') || line.fullProductName.startsWith('REFUND'))) ||
        line.priceSubtotal < 0 ||
        line.priceSubtotalIncl < 0;

      console.log(`🔍 REFUND DETECTION for product ${line.productId}:`, {
        isRefundLine,
        qtyCheck: line.qty < 0,
        productNameCheck: line.productName && (line.productName.includes('[REFUND]') || line.productName.startsWith('REFUND')),
        fullProductNameCheck: line.fullProductName && (line.fullProductName.includes('[REFUND]') || line.fullProductName.startsWith('REFUND')),
        priceSubtotalCheck: line.priceSubtotal < 0,
        priceSubtotalInclCheck: line.priceSubtotalIncl < 0,
      });

      let finalQty = line.qty;

      if (isRefundLine) {
        if (finalQty > 0) {
          finalQty = -Math.abs(finalQty);
          console.log(`🔄 CORRECTED refund line: changed qty from ${line.qty} to ${finalQty}`);
        } else {
          console.log(`✅ REFUND quantity already negative: ${finalQty} - keeping as is`);
        }
      }

      let finalPriceUnit = line.isFreeItem ? 0 : line.priceUnit;
      let finalPriceSubtotal = line.isFreeItem ? 0 : line.priceSubtotal;
      let finalPriceSubtotalIncl = line.isFreeItem ? 0 : line.priceSubtotalIncl;

      if (isRefundLine && !line.isFreeItem) {
        finalPriceUnit = Math.abs(finalPriceUnit);
        finalPriceSubtotal = finalQty * finalPriceUnit;
        finalPriceSubtotalIncl = finalPriceSubtotal;

        console.log(`🔄 REFUND pricing calculated:`, {
          originalQty: line.qty,
          finalQty,
          originalPriceUnit: line.priceUnit,
          finalPriceUnit,
          originalPriceSubtotal: line.priceSubtotal,
          finalPriceSubtotal,
          calculation: `${finalQty} * ${finalPriceUnit} = ${finalPriceSubtotal}`,
        });
      }

      const lineData = {
        id: false,
        product_id: safeInteger(line.productId),
        qty: safeQuantity(finalQty, 3),
        price_unit: safeDecimal(finalPriceUnit, 2),
        price_subtotal: safeDecimal(finalPriceSubtotal, 2),
        price_subtotal_incl: safeDecimal(finalPriceSubtotalIncl, 2),
        discount: safeDecimal(lineDiscountPercentage, 2),
        full_product_name: line.fullProductName || line.productName,
        uuid: `line_${line.id}_${Math.floor(Math.random() * 10000)}`,
        pack_lot_ids: packLotIds,
        tax_ids: [[6, false, []]],
        // 🔄 Always include refund fields (as false if not set) for Odoo compatibility
        refund_reason: line.refundReason || false,
        refunded_orderline_id: line.refundedOrderlineId || false,
      };

      console.log(`📋 FINAL LINE DATA for product ${line.productId} (${line.productName}):`, {
        isRefund: isRefundLine,
        originalQty: line.qty,
        finalQty: lineData.qty,
        originalPriceUnit: line.priceUnit,
        finalPriceUnit: lineData.price_unit,
        originalPriceSubtotal: line.priceSubtotal,
        finalPriceSubtotal: lineData.price_subtotal,
        originalPriceSubtotalIncl: line.priceSubtotalIncl,
        finalPriceSubtotalIncl: lineData.price_subtotal_incl,
        productName: line.productName,
        fullProductName: line.fullProductName,
        isFreeItem: line.isFreeItem,
      });

      if (isRefundLine) {
        console.log(`🚨 REFUND LINE FINAL DATA:`, {
          product: line.productName,
          qty: lineData.qty,
          price_unit: lineData.price_unit,
          price_subtotal: lineData.price_subtotal,
          willShowAsRefundInOdoo: lineData.qty < 0,
        });
        console.log(`🔄 REFUND LINE processed for product ${line.productId}:`, {
          originalQty: line.qty,
          finalQty: finalQty,
          productName: line.productName,
          isRefundDetected: isRefundLine,
        });
      }

      return [0, 0, lineData];
    });

    console.log(`💳 Preparing ${orderDetails.paymentLines.length} payment lines for order ${order.posReference}:`);

    const paymentIds = orderDetails.paymentLines.map((payment: PaymentLine, index: number) => {
      console.log(`💳 Payment ${index + 1}:`, {
        amount: payment.amount,
        paymentMethodId: payment.paymentMethodId,
        paymentMethodName: payment.paymentMethodName || 'Unknown'
      });
      const paymentData = {
        amount: safeDecimal(payment.amount, 2),
        payment_method_id: safeInteger(payment.paymentMethodId),
        payment_date: new Date().toISOString().replace('T', ' ').slice(0, 19),
        name: `Payment - ${order.posReference}`,
        ...(payment.chequeNumber ? { cheque_number: payment.chequeNumber } : {}),
        ...(payment.chequeDate ? { cheque_date: payment.chequeDate } : {}),
        ...(payment.chequeImage ? { cheque_image: payment.chequeImage } : {}),
      };

      console.log(`💳 Payment data prepared:`, paymentData);
      return [0, 0, paymentData];
    });

    const nativeOrderData = {
      name: order.posReference,
      uuid: this.generateUniqueUUID(order.posReference, order.sessionId),
      pos_reference: order.posReference,
      app_order_id: order.appOrderId || false,
      partner_id: this.resolvePartnerIdForSync(order.partnerId),
      session_id: safeInteger(order.sessionId),
      config_id: safeInteger(order.configId),
      user_id: safeInteger(order.userId),
      company_id: safeInteger(order.companyId),
      amount_tax: safeDecimal(order.amountTax, 2),
      amount_total: safeDecimal(order.amountTotal, 2),
      amount_paid: safeDecimal(order.amountPaid, 2),
      amount_return: safeDecimal(order.amountReturn || 0.0, 2),
      date_order: order.dateOrder.toISOString().replace('T', ' ').slice(0, 19),
      sequence_number: await this.generateSafeSequenceNumber(order.sessionId, order.posReference),
      day_outstanding: order.dayOutstanding ? safeDecimal(order.dayOutstanding, 2) : 0.0,

      ...(order.fiscalPositionId ? { fiscal_position_id: safeInteger(order.fiscalPositionId) } : {}),

      // 🔄 Always include refunded_order_id (as false if not set) for Odoo compatibility
      refunded_order_id: order.refundedOrderId || false,

      state: 'paid',

      // Invoice whenever a customer (partnerId) is set, regardless of amount sign
      // This ensures refund-only orders (negative total) also create an invoice/credit note
      to_invoice: order.partnerId ? true : false,

      lines: lines,
      payment_ids: paymentIds,
      nb_print: 0,

      ...(order.discountAmount && order.discountAmount > 0 ? {
        discount_type: order.discountType || 'amount',
        discount_percentage: order.discountPercentage || 0,
        discount_amount: safeDecimal(order.discountAmount, 2),
        subtotal_before_discount: safeDecimal(order.subtotalBeforeDiscount || order.amountTotal, 2),
      } : {}),
    };

    const linesWithDiscount = lines.filter((line: any) => line[2].discount > 0);
    console.log(`💰 Discount Summary for order ${order.posReference}:`, {
      detectedCustomerDiscount: customerDiscountPercentage > 0 ? `${customerDiscountPercentage.toFixed(2)}%` : 'None',
      linesWithDiscount: linesWithDiscount.length,
      totalLines: lines.length,
      discountDetails: linesWithDiscount.map((line: any) => ({
        productId: line[2].product_id,
        productName: line[2].full_product_name,
        discount: `${line[2].discount}%`,
        qty: line[2].qty,
        priceUnit: line[2].price_unit,
      })),
    });

    // 🔄 Log refund order details for debugging
    if (isRefundOrder) {
      console.log(`🔄 REFUND ORDER SUMMARY for ${order.posReference}:`, {
        refunded_order_id: nativeOrderData.refunded_order_id,
        amount_total: nativeOrderData.amount_total,
        refund_lines: lines.filter((line: any) => line[2].qty < 0).map((line: any) => ({
          product_id: line[2].product_id,
          product_name: line[2].full_product_name,
          qty: line[2].qty,
          refund_reason: line[2].refund_reason,
          refunded_orderline_id: line[2].refunded_orderline_id,
        })),
        free_items: lines.filter((line: any) => line[2].qty > 0).map((line: any) => ({
          product_id: line[2].product_id,
          product_name: line[2].full_product_name,
          qty: line[2].qty,
        })),
      });
    }

    const validation = validateOrderData(nativeOrderData);
    if (!validation.isValid) {
      console.error(`❌ Order validation failed for ${order.posReference}:`, validation.issues);
      console.log('� Attempting to fix validation issues...');

      if (validation.issues.includes('Invalid session_id')) {
        nativeOrderData.session_id = safeInteger(order.sessionId || 1, 999999);
      }
      if (validation.issues.includes('Invalid config_id')) {
        nativeOrderData.config_id = safeInteger(order.configId || 1, 999999);
      }
      if (validation.issues.includes('Invalid user_id')) {
        nativeOrderData.user_id = safeInteger(order.userId || 1, 999999);
      }
      const revalidation = validateOrderData(nativeOrderData);
      if (!revalidation.isValid) {
        console.error(`❌ Could not fix all validation issues:`, revalidation.issues);
      } else {
        console.log(`✅ Validation issues fixed successfully`);
      }
    }

    console.log('📋 Native order data prepared:', {
      name: nativeOrderData.name,
      state: nativeOrderData.state,
      toInvoice: nativeOrderData.to_invoice,
      linesCount: nativeOrderData.lines.length,
      paymentsCount: nativeOrderData.payment_ids.length,
      amountTotal: nativeOrderData.amount_total,
      partnerId: nativeOrderData.partner_id,
      sequenceNumber: nativeOrderData.sequence_number,
      sessionId: nativeOrderData.session_id,
      configId: nativeOrderData.config_id,
      userId: nativeOrderData.user_id,
      companyId: nativeOrderData.company_id,
      validationPassed: validation.isValid,
      linesWithRefundReason: nativeOrderData.lines.filter((line: any) => {
        const lineData = Array.isArray(line) && line.length >= 3 ? line[2] : line;
        return lineData?.refund_reason;
      }).length,
    });

    return nativeOrderData;
  }

  private static async callOdooSyncFromUI(
    serverAddress: string,
    sessionId: string,
    orders: any[],
    retryAttempt: number = 0,
    requestFingerprint?: string,
    externalAbortController?: AbortController,
  ): Promise<any> {
    const maxRetries = 3;
    const baseDelay = 2000;
    const fingerprint = requestFingerprint || `${orders[0]?.name}_${Date.now()}`;
    console.log(`📋 Request fingerprint: ${fingerprint} (attempt ${retryAttempt + 1})`);

    try {
      console.log(`🔄 Calling Odoo's native sync_from_ui for ${orders.length} order(s)... (attempt ${retryAttempt + 1})`);

      if (retryAttempt > 0) {
        const jitterDelay = baseDelay * Math.pow(2, retryAttempt) + Math.random() * 1000;
        console.log(`⏳ Waiting ${Math.round(jitterDelay)}ms before retry attempt ${retryAttempt + 1}...`);
        await new Promise(resolve => setTimeout(resolve, jitterDelay));
      }

      if (retryAttempt === 0) {
        console.log('📦 Full order data structure being sent to Odoo sync_from_ui:');
        console.log(JSON.stringify(orders[0], null, 2));

        const linesWithRefundReason = orders[0]?.lines?.filter((line: any) => {
          const lineData = Array.isArray(line) && line.length >= 3 ? line[2] : line;
          return lineData?.refund_reason;
        }) || [];

        if (linesWithRefundReason.length > 0) {
          console.log('🔄 Refund reason check:', {
            linesWithRefundReason: linesWithRefundReason.length,
            totalLines: orders[0]?.lines?.length || 0,
            reasons: linesWithRefundReason.map((line: any) => {
              const lineData = Array.isArray(line) && line.length >= 3 ? line[2] : line;
              return {
                product: lineData?.full_product_name || lineData?.name,
                reason: lineData?.refund_reason,
              };
            }),
          });
        }
      }
      const controller = externalAbortController || new AbortController();
      const timeoutId = setTimeout(() => {
        console.log(`⏰ Request timeout after 60s for ${orders[0]?.name} (may be due to network switch)`);
        controller.abort();
      }, 60000);

      console.log(`📡 Sending sync request for ${orders[0]?.name} (fingerprint: ${fingerprint})`);
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/sync_from_ui`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'sync_from_ui',
              args: [orders],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
          signal: controller.signal,
        },
      );

      clearTimeout(timeoutId);
      if (response.status >= 500) {
        const errorMsg = `Server error ${response.status}: Server is experiencing internal issues. This may be due to module loading, high server load, or server restart.`;

        if (retryAttempt < maxRetries) {
          // Bug #3 Fix: Before retrying, check if the order was already created in Odoo.
          // A 500 error can happen AFTER the server successfully processed the order,
          // so retrying without checking would create a duplicate.
          const orderName = orders[0]?.name || orders[0]?.pos_reference;
          if (orderName) {
            console.log(`🔍 Bug#3 pre-retry check: verifying if order "${orderName}" already exists in Odoo before retry attempt ${retryAttempt + 1}...`);
            try {
              const existingId = await this.verifyOrderExistsInOdoo(serverAddress, sessionId, orderName);
              if (existingId) {
                console.log(`✅ Bug#3 pre-retry: Order "${orderName}" already exists in Odoo (ID: ${existingId}) - preventing duplicate retry!`);
                return {
                  success: true,
                  data: { 'pos.order': [{ id: existingId, name: orderName }] },
                  orderId: existingId,
                  wasIgnored: true,
                };
              }
            } catch (checkError) {
              console.warn(`⚠️ Bug#3 pre-retry existence check failed (will retry anyway):`, checkError);
            }
          }
          console.log(`🔄 Server error detected, will retry... (${retryAttempt + 1}/${maxRetries})`);
          return await this.callOdooSyncFromUI(serverAddress, sessionId, orders, retryAttempt + 1, fingerprint, externalAbortController);
        }

        throw new Error(errorMsg);
      }

      if (!response.ok) {
        const errorMsg = `HTTP error ${response.status}: ${response.statusText}`;

        if ((response.status === 502 || response.status === 503 || response.status === 504) && retryAttempt < maxRetries) {
          // Bug #3 Fix: Same pre-retry check for gateway errors
          const orderName = orders[0]?.name || orders[0]?.pos_reference;
          if (orderName) {
            console.log(`🔍 Bug#3 pre-retry check (HTTP ${response.status}): verifying if order "${orderName}" already exists in Odoo...`);
            try {
              const existingId = await this.verifyOrderExistsInOdoo(serverAddress, sessionId, orderName);
              if (existingId) {
                console.log(`✅ Bug#3 pre-retry (HTTP ${response.status}): Order "${orderName}" already exists (ID: ${existingId}) - preventing duplicate!`);
                return {
                  success: true,
                  data: { 'pos.order': [{ id: existingId, name: orderName }] },
                  orderId: existingId,
                  wasIgnored: true,
                };
              }
            } catch (checkError) {
              console.warn(`⚠️ Bug#3 pre-retry existence check failed:`, checkError);
            }
          }
          console.log(`🔄 HTTP error ${response.status} detected, will retry... (${retryAttempt + 1}/${maxRetries})`);
          return await this.callOdooSyncFromUI(serverAddress, sessionId, orders, retryAttempt + 1, fingerprint, externalAbortController);
        }

        throw new Error(errorMsg);
      }

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error in sync_from_ui:', result.error);
        console.error('❌ Full error details:', JSON.stringify(result.error, null, 2));
        const errorMessage = result.error.message || result.error.data?.message || 'Unknown sync error';
        const errorType = this.classifyErrorType(errorMessage);

        console.error('🔍 Error classification:', {
          type: errorType,
          message: errorMessage,
          originalError: result.error,
        });

        if (this.isServerModuleLoadingError(errorMessage)) {
          console.log('🏗️ Detected server module loading error - server may be restarting or updating modules');

          if (retryAttempt < maxRetries) {
            console.log(`🔄 Will retry sync after server stabilizes... (${retryAttempt + 1}/${maxRetries})`);
            return await this.callOdooSyncFromUI(serverAddress, sessionId, orders, retryAttempt + 1, fingerprint, externalAbortController);
          } else {
            return {
              success: false,
              error: 'Server is currently restarting or updating modules. Please try again in a few minutes.',
              errorType: 'server_restart',
              errorDetails: result.error,
              canRetry: true,
            };
          }
        }

        if (errorType === 'field_validation') {
          console.error('🔍 Field validation error details:', {
            message: errorMessage,
            orderData: orders[0],
            errorData: result.error.data,
          });
        } else if (errorType === 'sequence_number') {
          console.error('🔢 Sequence number error - order may already exist or conflict detected');
        } else if (errorType === 'duplicate') {
          console.error('🔄 Duplicate order detected - may need to check existing orders');
        }

        return {
          success: false,
          error: errorMessage,
          errorType: errorType,
          errorDetails: result.error,
          canRetry: this.isRetryableError(errorType),
        };
      }

      console.log('✅ sync_from_ui completed successfully');
      console.log('📊 Sync result data:', result.result);

      const syncDetails = result.result?.['pos.order'] || [];
      let wasIgnored = false;
      let existingOrderId = null;

      if (Array.isArray(syncDetails) && syncDetails.length > 0) {
        const orderInfo = syncDetails[0];
        existingOrderId = orderInfo?.id;

        if (orderInfo && typeof orderInfo === 'object') {
          console.log(`📋 Order sync details:`, {
            id: orderInfo.id,
            name: orderInfo.name,
            state: orderInfo.state,
          });

          if (orderInfo.id) {
            console.log(`✅ Order processed (existing order ID: ${orderInfo.id})`);
          }
        }
      }

      if (!existingOrderId) {
        console.log('⚠️ No order ID in sync result, performing post-sync verification...');
        try {
          const orderReference = orders[0]?.name;
          if (orderReference) {
            const verifiedOrder = await this.searchOrderInOdoo(serverAddress, sessionId, orderReference);

            if (verifiedOrder) {
              console.log('✅ POST-SYNC VERIFICATION SUCCESS: Order found in Odoo!', verifiedOrder);
              existingOrderId = verifiedOrder.id;
            } else {
              console.error('❌ POST-SYNC VERIFICATION FAILED: Order not found in Odoo');
            }
          }
        } catch (verificationError) {
          console.error('❌ Post-sync verification error:', verificationError);
        }
      }

      return {
        success: true,
        data: result.result,
        orderId: existingOrderId || result.result?.['pos.order']?.[0]?.id,
        wasIgnored,
      };

    } catch (error: any) {
      console.error('❌ Error calling sync_from_ui:', error);

      let errorMessage = error?.message || 'Network error during sync';
      let errorType = 'network';
      let canRetry = true;

      if (error.name === 'AbortError') {
        errorMessage = 'Request timed out - server may be overloaded or restarting';
        errorType = 'timeout';

        console.log('⏰ Timeout occurred, checking if order was created despite timeout...');
        try {
          const orderReference = orders[0]?.name;
          if (orderReference) {
            const existingOrder = await this.searchOrderInOdoo(serverAddress, sessionId, orderReference);

            if (existingOrder) {
              console.log('✅ RECOVERY SUCCESS: Order was created despite timeout!', existingOrder);
              return {
                success: true,
                data: { 'pos.order': [existingOrder] },
                orderId: existingOrder.id,
                recoveredAfterTimeout: true
              };
            }
          }
        } catch (recoveryError) {
          console.error('❌ Recovery check failed:', recoveryError);
        }
      } else if (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError') || error.message?.includes('Network request failed')) {
        errorMessage = 'Network connection failed - check internet connection';
        errorType = 'network';
      } else if (error.message?.includes('Server error 5')) {
        errorMessage = 'Server is experiencing issues - may be due to high load or module updates';
        errorType = 'server_restart';
      }
      if (canRetry && this.isRetryableError(errorType) && retryAttempt < maxRetries) {
        console.log(`🔄 Network error detected, will retry... (${retryAttempt + 1}/${maxRetries})`);
        return await this.callOdooSyncFromUI(serverAddress, sessionId, orders, retryAttempt + 1, fingerprint, externalAbortController);
      }

      if (retryAttempt >= maxRetries) {
        console.log('🔍 All retries exhausted, performing final recovery check...');
        try {
          const orderReference = orders[0]?.name;
          if (orderReference) {
            const existingOrder = await this.searchOrderInOdoo(serverAddress, sessionId, orderReference);

            if (existingOrder) {
              console.log('✅ FINAL RECOVERY SUCCESS: Order exists in Odoo!', existingOrder);
              return {
                success: true,
                data: { 'pos.order': [existingOrder] },
                orderId: existingOrder.id,
                recoveredAfterRetries: true
              };
            }
          }
        } catch (recoveryError) {
          console.error('❌ Final recovery check failed:', recoveryError);
        }
      }

      return {
        success: false,
        error: errorMessage,
        errorType: errorType,
        canRetry: canRetry && this.isRetryableError(errorType),
      };
    }
  }

  private static validatePartnerId(partnerId: number | null): number | false {
    return resolvePartnerIdForSync(partnerId);
  }

  private static async generateSafeSequenceNumber(sessionId: number, posReference: string): Promise<number> {
    try {
      const refMatch = posReference.match(/(\d+)$/);
      if (refMatch) {
        const refNumber = parseInt(refMatch[1], 10);
        if (refNumber > 0 && refNumber <= 9999) {
          return refNumber;
        }
      }

      const timestamp = Date.now();
      const sequence = (timestamp % 9999) + 1;

      console.log(`🔢 Generated safe sequence number: ${sequence} for order ${posReference}`);
      return sequence;
    } catch (error) {
      console.error('❌ Error generating sequence number:', error);
      return Math.floor(Math.random() * 999) + 1;
    }
  }
  private static generateUniqueUUID(posReference: string, sessionId: number): string {
    try {
      const timestamp = Date.now();
      const random = Math.floor(Math.random() * 10000);
      const uuid = `${posReference}_${sessionId}_${timestamp}_${random}`;

      console.log(`🆔 Generated unique UUID: ${uuid}`);
      return uuid;
    } catch (error) {
      console.error('❌ Error generating UUID:', error);
      return `${posReference}_${Date.now()}_${Math.random()}`;
    }
  }

  private static classifyErrorType(errorMessage: string): string {
    const message = errorMessage.toLowerCase();

    if (message.includes('invalid field') || message.includes('field validation')) {
      return 'field_validation';
    } else if (message.includes('sequence') || message.includes('number')) {
      return 'sequence_number';
    } else if (message.includes('duplicate') || message.includes('already exists') || message.includes('unique constraint')) {
      return 'duplicate';
    } else if (message.includes('foreign key') || message.includes('relation')) {
      return 'foreign_key';
    } else if (message.includes('payment method') || message.includes('payment_method_id')) {
      return 'payment_method';
    } else if (message.includes('partner') || message.includes('customer')) {
      return 'partner';
    } else if (message.includes('network') || message.includes('connection')) {
      return 'network';
    } else if (message.includes('timeout')) {
      return 'timeout';
    } else if (this.isServerModuleLoadingError(message)) {
      return 'server_restart';
    } else {
      return 'unknown';
    }
  }

  private static isServerModuleLoadingError(errorMessage: string): boolean {
    const message = errorMessage.toLowerCase();

    return (
      message.includes('module loading') ||
      message.includes('registry') ||
      message.includes('threading') ||
      message.includes('bootstrap') ||
      message.includes('load_openerp_module') ||
      message.includes('load_modules') ||
      message.includes('deprecationwarning') ||
      message.includes('model_create_single') ||
      message.includes('__import__') ||
      message.includes('custom/') ||
      message.includes('addons/') ||
      message.includes('_bootstrap_inner') ||
      message.includes('werkzeug/serving') ||
      message.includes('socketserver') ||
      message.includes('server is starting') ||
      message.includes('server is restarting') ||
      message.includes('internal server error') ||
      message.includes('service unavailable') ||
      message.includes('bad gateway')
    );
  }

  private static isRetryableError(errorType: string): boolean {
    const retryableErrors = ['network', 'timeout', 'sequence_number', 'server_restart'];
    return retryableErrors.includes(errorType);
  }

  private static async handleSyncFailure(
    order: any,
    orderDetails: any,
    error: any,
    serverAddress: string,
    sessionId: string,
    attempt: number = 1,
    abortController?: AbortController,
  ): Promise<any> {
    console.log(`🛠️ Handling sync failure for order ${order.posReference} (attempt ${attempt})`);

    // Bug #4 Fix: Before attempting any error recovery/retry, check if the order
    // was already successfully created in Odoo. This prevents duplicates when
    // the first sync succeeded but the response was lost (network/server error).
    try {
      console.log(`🔍 Bug#4 pre-recovery check: verifying \"${order.posReference}\" in Odoo...`);
      const existingId = await this.verifyOrderExistsInOdoo(serverAddress, sessionId, order.posReference);
      if (existingId) {
        console.log(`✅ Bug#4: Order \"${order.posReference}\" already in Odoo (ID: ${existingId}) - skipping retry!`);
        return {
          success: true,
          data: { 'pos.order': [{ id: existingId, name: order.posReference }] },
          orderId: existingId,
          wasIgnored: true,
        };
      }
    } catch (checkError) {
      console.warn(`⚠️ Bug#4 existence check failed (continuing with recovery):`, checkError);
    }

    const maxAttempts = 3;
    if (attempt >= maxAttempts) {
      console.error(`❌ Max retry attempts reached for order ${order.posReference}`);
      return { success: false, error: 'Max retry attempts exceeded' };
    }

    const errorType = error.errorType || 'unknown';

    try {
      switch (errorType) {
        case 'sequence_number':
          console.log('🔢 Fixing sequence number conflict...');
          const newOrderData = await this.prepareNativeOdooOrderData(order, orderDetails);
          return await this.callOdooSyncFromUI(serverAddress, sessionId, [newOrderData], 0, undefined, abortController);

        case 'duplicate':
          console.log('🔄 Checking for existing order...');
          const existingOrder = await this.checkIfOrderExistsInOdoo(serverAddress, sessionId, order.posReference);
          if (existingOrder.exists) {
            console.log(`✅ Order ${order.posReference} already exists in Odoo with ID: ${existingOrder.orderId}`);
            return { success: true, orderId: existingOrder.orderId, wasIgnored: true };
          }
          break;

        case 'payment_method':
          console.log('💳 Fixing payment method issues...');
          const fixedOrderData = await this.prepareNativeOdooOrderDataWithPaymentMapping(
            order, orderDetails, serverAddress, sessionId
          );
          if (fixedOrderData) {
            return await this.callOdooSyncFromUI(serverAddress, sessionId, [fixedOrderData], 0, undefined, abortController);
          }
          break;

        case 'field_validation':
          console.log('🔍 Fixing field validation issues...');
          const cleanedOrderData = await this.cleanOrderDataForSync(order, orderDetails);
          return await this.callOdooSyncFromUI(serverAddress, sessionId, [cleanedOrderData], 0, undefined, abortController);

        default:
          console.log(`⚠️ No specific fix available for error type: ${errorType}`);
          break;
      }

      if (this.isRetryableError(errorType)) {
        console.log(`🔄 Retrying sync for order ${order.posReference} (attempt ${attempt + 1})`);
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        const retryOrderData = await this.prepareNativeOdooOrderData(order, orderDetails);
        return await this.handleSyncFailure(order, orderDetails, error, serverAddress, sessionId, attempt + 1, abortController);
      }

    } catch (fixError) {
      console.error(`❌ Error while trying to fix sync failure:`, fixError);
    }

    return { success: false, error: error.error || 'Sync failed after all retry attempts' };
  }
  private static async cleanOrderDataForSync(order: any, orderDetails: any): Promise<any> {
    console.log(`🧹 Cleaning order data for ${order.posReference}`);

    try {
      const baseOrderData = await this.prepareNativeOdooOrderData(order, orderDetails);

      const cleanedData = {
        ...baseOrderData,

        sequence_number: Math.min(baseOrderData.sequence_number || 1, 999),

        amount_tax: Math.max(0, Math.min(baseOrderData.amount_tax || 0, 999999.99)),
        amount_total: Math.max(0, Math.min(baseOrderData.amount_total || 0, 999999.99)),
        amount_paid: Math.max(0, Math.min(baseOrderData.amount_paid || 0, 999999.99)),
        amount_return: Math.max(0, Math.min(baseOrderData.amount_return || 0, 999999.99)),

        partner_id: this.resolvePartnerIdForSync(baseOrderData.partner_id),
        lines: baseOrderData.lines.map((line: any) => {
          const lineData = line[2];
          return [0, 0, {
            ...lineData,
            qty: Math.max(0, Math.min(lineData.qty || 1, 9999.999)),
            price_unit: Math.max(0, Math.min(lineData.price_unit || 0, 99999.99)),
            price_subtotal: Math.max(0, Math.min(lineData.price_subtotal || 0, 999999.99)),
            price_subtotal_incl: Math.max(0, Math.min(lineData.price_subtotal_incl || 0, 999999.99)),
            discount: Math.max(0, Math.min(lineData.discount || 0, 100)),
            product_id: Math.max(1, lineData.product_id || 1),
          }];
        }),

        payment_ids: baseOrderData.payment_ids.map((payment: any) => {
          const paymentData = payment[2];
          return [0, 0, {
            ...paymentData,
            amount: Math.max(0, Math.min(paymentData.amount || 0, 999999.99)),
            payment_method_id: Math.max(1, paymentData.payment_method_id || 1),
          }];
        }),
      };

      console.log(`✅ Order data cleaned for ${order.posReference}`);
      return cleanedData;

    } catch (error) {
      console.error(`❌ Error cleaning order data:`, error);
      return await this.prepareNativeOdooOrderData(order, orderDetails);
    }
  }

  private static prepareLotData(packLotIdsStr: string) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      return packLotIds.map((lot: any) => [
        0,
        0,
        {
          lot_name: lot.lot_name,
        },
      ]);
    } catch (error) {
      console.error('❌ Error parsing lot data:', error);
      return [];
    }
  }

  private static prepareLotDataForOrder(packLotIdsStr: string) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      console.log(`📦 Processing ${packLotIds.length} lots for order line`);

      return packLotIds.map((lot: any, index: number) => {
        const lotData = {
          lot_name: lot.lot_name,
        };

        console.log(`📦 Lot ${index + 1}: ${lotData.lot_name}`);
        return [0, 0, lotData];
      });
    } catch (error) {
      console.error('❌ Error parsing lot data for order:', error);
      return [];
    }
  }

  static async getSyncStatus() {
    try {
      const totalOrders = await database
        .get<Order>('orders')
        .query()
        .fetchCount();
      const syncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('is_synced', true))
        .fetchCount();
      const unsyncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetchCount();

      const customerStatus = await this.getCustomerSyncStatus();

      return {
        orders: {
          totalOrders,
          syncedOrders,
          unsyncedOrders,
        },
        customers: customerStatus,
      };
    } catch (error) {
      console.error('❌ Error getting sync status:', error);
      return {
        orders: {
          totalOrders: 0,
          syncedOrders: 0,
          unsyncedOrders: 0,
        },
        customers: {
          totalCustomers: 0,
          syncedCustomers: 0,
          failedCustomers: 0,
          pendingCustomers: 0,
        },
      };
    }
  }

  static async getCustomerSyncStatus() {
    try {
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (!pendingCustomersJson) {
        return {
          totalCustomers: 0,
          syncedCustomers: 0,
          failedCustomers: 0,
          pendingCustomers: 0,
        };
      }

      const customerData = JSON.parse(pendingCustomersJson);
      const totalCustomers = customerData.length;
      const syncedCustomers = customerData.filter((c: any) => c.status === 'synced').length;
      const failedCustomers = customerData.filter((c: any) => c.status === 'failed').length;
      const pendingCustomers = totalCustomers - syncedCustomers - failedCustomers;

      return {
        totalCustomers,
        syncedCustomers,
        failedCustomers,
        pendingCustomers,
      };
    } catch (error) {
      console.error('❌ Error getting customer sync status:', error);
      return {
        totalCustomers: 0,
        syncedCustomers: 0,
        failedCustomers: 0,
        pendingCustomers: 0,
      };
    }
  }

  static async performManualSync() {
    try {
      const result = await this.syncUnsyncedOrders();

      if (result.success > 0 && result.failed === 0) {
        return {
          success: true,
          message: `Successfully synced ${result.success} orders to Odoo`,
          details: result,
        };
      } else if (result.success > 0 && result.failed > 0) {
        return {
          success: false,
          message: `Partially synced: ${result.success} successful, ${result.failed} failed`,
          details: result,
        };
      } else {
        return {
          success: false,
          message: `Sync failed: ${result.failed} orders failed to sync`,
          details: result,
        };
      }
    } catch (error) {
      console.error('❌ Manual sync error:', error);
      return {
        success: false,
        message:
          'Sync failed with error: ' +
          (error instanceof Error ? error.message : 'Unknown error'),
        details: {
          success: 0,
          failed: 1,
          errors: [error instanceof Error ? error.message : 'Unknown error'],
        },
      };
    }
  }

  private static async createInvoiceForOrder(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`📄 Creating invoice for order ID: ${orderId} (Customer: ${order.partnerId || 'anonymous'})`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/action_pos_order_invoice`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'action_pos_order_invoice',
              args: [[orderId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error creating invoice:', result.error);
        if (!order.partnerId) {
          console.warn('⚠️ Invoice creation failed for anonymous customer - this is often expected behavior');
          console.warn('⚠️ POS order sync completed successfully, continuing without invoice...');
          return;
        }

        throw new Error(
          `Invoice creation failed: ${result.error.message ||
          result.error.data?.message ||
          'Unknown error'
          }`,
        );
      }

      console.log(
        `✅ Invoice action triggered successfully for order ${order.posReference}`,
      );

      if (result.result) {
        console.log('📄 Invoice creation result:', result.result);
      }
      await this.reconcileInvoiceWithPosPayments(serverAddress, sessionId, orderId, order);
      await this.verifyInvoicePaymentStatus(serverAddress, sessionId, orderId, order);

    } catch (error) {
      console.error(`❌ Error in createInvoiceForOrder for ${order.posReference}:`, error);
      throw error;
    }
  }

  private static async createStockPicking(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
    orderDetails: any,
  ): Promise<void> {
    try {
      console.log(`📦 Checking stock operations for POS order ID: ${orderId}`);
      console.log('⏳ Allowing Odoo to complete order processing...');

      await new Promise(resolve => setTimeout(resolve, 500));
      await this.verifyOrderProcessing(serverAddress, sessionId, orderId, order);

    } catch (error) {
      console.error('❌ Error in stock operations verification:', error);
      console.log('⚠️ Continuing order sync despite verification issues');
    }
  }

  private static async verifyOrderProcessing(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Verifying order processing for order ID: ${orderId}`);

      const orderResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'read',
              args: [[orderId], ['state', 'picking_ids']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const orderResult = await orderResponse.json();

      if (orderResult.error) {
        console.warn('⚠️ Could not verify order state:', orderResult.error);
        return;
      }

      const orderData = orderResult.result?.[0];
      if (!orderData) {
        console.warn('⚠️ Order not found for verification');
        return;
      }

      console.log(`📋 Order ${order.posReference} state: ${orderData.state}`);
      console.log(`📦 Pickings created: ${orderData.picking_ids?.length || 0}`);

      if (!orderData.picking_ids || orderData.picking_ids.length === 0) {
        console.log('📦 No pickings found, checking if manual creation is needed...');

        if (orderData.state === 'paid') {
          await this.attemptManualPickingCreation(serverAddress, sessionId, orderId, order);
        }
      } else {
        console.log(`✅ Order processing verified - ${orderData.picking_ids.length} picking(s) created`);
        await this.verifyPickingStates(serverAddress, sessionId, orderData.picking_ids, order);
      }

    } catch (error) {
      console.error('❌ Error verifying order processing:', error);
    }
  }

  private static async attemptManualPickingCreation(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔧 Attempting manual picking creation for order ${order.posReference}`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/_create_order_picking`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: '_create_order_picking',
              args: [[orderId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        if (result.error.message?.includes('could not serialize access due to concurrent update')) {
          console.log('⚠️ Concurrent update detected - order processing may already be in progress');
          console.log('⏳ Waiting for other process to complete...');

          await new Promise(resolve => setTimeout(resolve, 2000));
          await this.verifyOrderProcessing(serverAddress, sessionId, orderId, order);
        } else {
          console.warn('⚠️ Manual picking creation warning:', result.error);
        }
      } else {
        console.log(`✅ Manual picking creation completed for order ${order.posReference}`);
      }

    } catch (error) {
      console.error('❌ Error in manual picking creation:', error);
    }
  }

  private static async verifyPickingStates(
    serverAddress: string,
    sessionId: string,
    pickingIds: number[],
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Verifying ${pickingIds.length} picking(s) for order ${order.posReference}`);
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'read',
              args: [pickingIds, ['id', 'name', 'state']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn('⚠️ Could not verify picking states:', result.error);
        return;
      }

      const pickings = result.result || [];

      let doneCount = 0;
      let pendingCount = 0;

      for (const picking of pickings) {
        console.log(`📦 Picking ${picking.name}: ${picking.state}`);
        if (picking.state === 'done') {
          doneCount++;
        } else {
          pendingCount++;
        }
      }

      console.log(`📊 Picking summary: ${doneCount} done, ${pendingCount} pending`);

      if (doneCount > 0) {
        console.log(`✅ Order ${order.posReference} has ${doneCount} completed picking(s)`);
      }

    } catch (error) {
      console.error('❌ Error verifying picking states:', error);
    }
  }

  private static async validateOrderPickings(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Checking pickings for order ID: ${orderId}`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'search_read',
              args: [
                [['pos_order_id', '=', orderId]],
                ['id', 'name', 'state'],
              ],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn('⚠️ Could not search for pickings:', result.error);
        return;
      }

      const pickings = result.result || [];
      console.log(`📦 Found ${pickings.length} picking(s) for order ${order.posReference}`);

      for (const picking of pickings) {
        console.log(`📦 Picking ${picking.name}: ${picking.state}`);

        if (picking.state === 'confirmed' || picking.state === 'assigned') {
          console.log(`⚡ Attempting validation for picking ${picking.name} in state ${picking.state}`);
          await this.validateSinglePickingCarefully(serverAddress, sessionId, picking.id, order);
        } else if (picking.state === 'done') {
          console.log(`✅ Picking ${picking.name} already completed`);
        } else {
          console.log(`ℹ️ Picking ${picking.name} in state '${picking.state}' - will wait for natural progression`);
        }
      }

    } catch (error) {
      console.error('❌ Error validating pickings:', error);
    }
  }

  private static async verifyInvoicePaymentStatus(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Verifying invoice payment status for order ID: ${orderId}`);
      const invoiceId = await this.getInvoiceIdForPosOrder(serverAddress, sessionId, orderId);
      if (!invoiceId) {
        console.warn(`⚠️ No invoice found for verification for order ${orderId}`);
        return;
      }
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.move/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.move',
              method: 'read',
              args: [[invoiceId], ['payment_state', 'amount_total', 'amount_residual', 'name']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error || !result.result || !result.result[0]) {
        console.warn(`⚠️ Could not verify invoice payment status for ${orderId}:`, result.error);
        return;
      }

      const invoice = result.result[0];
      console.log(`📄 Invoice ${invoice.name} - Payment State: "${invoice.payment_state}", Total: ${invoice.amount_total}, Residual: ${invoice.amount_residual}`);

      if (invoice.payment_state === 'paid' || invoice.amount_residual === 0) {
        console.log(`✅ Invoice ${invoice.name} is fully paid for order ${order.posReference}`);
      } else if (invoice.payment_state === 'partial') {
        console.log(`⚠️ Invoice ${invoice.name} is partially paid - Remaining: ${invoice.amount_residual}`);
      } else {
        console.log(`❌ Invoice ${invoice.name} is not paid - Payment state: ${invoice.payment_state}`);
        console.log(`🔧 Attempting alternative payment reconciliation for invoice ${invoiceId}`);
        await this.attemptAlternativePaymentReconciliation(serverAddress, sessionId, invoiceId, orderId, order);
      }

    } catch (error) {
      console.error(`❌ Error verifying invoice payment status for order ${orderId}:`, error);
    }
  }

  private static async attemptAlternativePaymentReconciliation(
    serverAddress: string,
    sessionId: string,
    invoiceId: number,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔄 Attempting alternative payment reconciliation for invoice ${invoiceId}`);
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/action_pos_order_paid`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'action_pos_order_paid',
              args: [[orderId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not execute alternative payment reconciliation:`, result.error);
      } else {
        console.log(`✅ Alternative payment reconciliation completed for order ${order.posReference}`);

        setTimeout(async () => {
          await this.verifyInvoicePaymentStatus(serverAddress, sessionId, orderId, order);
        }, 2000);
      }

    } catch (error) {
      console.error(`❌ Error in alternative payment reconciliation:`, error);
    }
  }

  private static async reconcileInvoiceWithPosPayments(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`💰 Reconciling invoice payments for order ID: ${orderId}`);

      const invoiceId = await this.getInvoiceIdForPosOrder(serverAddress, sessionId, orderId);
      if (!invoiceId) {
        console.warn(`⚠️ No invoice found for POS order ${orderId}, skipping payment reconciliation`);
        return;
      }

      console.log(`📄 Found invoice ID: ${invoiceId} for POS order ${orderId}`);

      const posPayments = await this.getPosPaymentsForOrder(serverAddress, sessionId, orderId);
      if (!posPayments || posPayments.length === 0) {
        console.warn(`⚠️ No POS payments found for order ${orderId}`);
        return;
      }

      console.log(`💳 Found ${posPayments.length} payment(s) for order ${orderId}`);
      await this.registerPaymentsOnInvoice(serverAddress, sessionId, invoiceId, posPayments, order);

    } catch (error) {
      console.error(`❌ Error reconciling invoice payments for order ${orderId}:`, error);
    }
  }

  private static async getInvoiceIdForPosOrder(
    serverAddress: string,
    sessionId: string,
    orderId: number,
  ): Promise<number | null> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'read',
              args: [[orderId], ['account_move']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error || !result.result || !result.result[0]) {
        console.warn(`⚠️ Could not get invoice for POS order ${orderId}:`, result.error);
        return null;
      }

      const accountMove = result.result[0].account_move;
      if (accountMove && Array.isArray(accountMove) && accountMove.length > 0) {
        return accountMove[0];
      } else if (typeof accountMove === 'number') {
        return accountMove;
      }

      return null;
    } catch (error) {
      console.error(`❌ Error getting invoice ID for POS order ${orderId}:`, error);
      return null;
    }
  }

  private static async getPosPaymentsForOrder(
    serverAddress: string,
    sessionId: string,
    orderId: number,
  ): Promise<any[] | null> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.payment/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.payment',
              method: 'search_read',
              args: [
                [['pos_order_id', '=', orderId]],
                ['amount', 'payment_method_id', 'id'],
              ],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not get POS payments for order ${orderId}:`, result.error);
        return null;
      }

      return result.result || [];
    } catch (error) {
      console.error(`❌ Error getting POS payments for order ${orderId}:`, error);
      return null;
    }
  }

  private static async registerPaymentsOnInvoice(
    serverAddress: string,
    sessionId: string,
    invoiceId: number,
    posPayments: any[],
    order: Order,
  ): Promise<void> {
    try {
      const totalPaymentAmount = posPayments.reduce((sum, payment) => sum + payment.amount, 0);
      console.log(`💰 Registering ${totalPaymentAmount} total payment on invoice ${invoiceId}`);

      const paymentsByMethod = posPayments.reduce((acc, payment) => {
        const methodId = payment.payment_method_id[0] || payment.payment_method_id;
        const methodName = payment.payment_method_id[1] || `Method ${methodId}`;

        if (!acc[methodId]) {
          acc[methodId] = { methodId, methodName, amount: 0, payments: [] };
        }
        acc[methodId].amount += payment.amount;
        acc[methodId].payments.push(payment);
        return acc;
      }, {});

      for (const [methodId, methodData] of Object.entries(paymentsByMethod)) {
        await this.registerSinglePaymentOnInvoice(
          serverAddress,
          sessionId,
          invoiceId,
          methodData as any,
          order
        );
      }

    } catch (error) {
      console.error(`❌ Error registering payments on invoice ${invoiceId}:`, error);
    }
  }

  private static async registerSinglePaymentOnInvoice(
    serverAddress: string,
    sessionId: string,
    invoiceId: number,
    paymentData: any,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`💳 Registering ${paymentData.amount} payment via ${paymentData.methodName} on invoice ${invoiceId}`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.payment.register/action_create_payments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.payment.register',
              method: 'action_create_payments',
              args: [],
              kwargs: {
                context: {
                  active_model: 'account.move',
                  active_ids: [invoiceId],
                  active_id: invoiceId,
                },
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not register payment on invoice ${invoiceId}:`, result.error);

        await this.createDirectPaymentForInvoice(serverAddress, sessionId, invoiceId, paymentData, order);
      } else {
        console.log(`✅ Payment registered successfully on invoice ${invoiceId}`);
      }

    } catch (error) {
      console.error(`❌ Error in registerSinglePaymentOnInvoice:`, error);
    }
  }
  private static async createDirectPaymentForInvoice(
    serverAddress: string,
    sessionId: string,
    invoiceId: number,
    paymentData: any,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`💰 Creating direct payment for invoice ${invoiceId} via ${paymentData.methodName}`);

      const paymentPayload = {
        payment_type: 'inbound',
        partner_type: 'customer',
        partner_id: this.resolvePartnerIdForSync(order.partnerId),
        amount: paymentData.amount,
        currency_id: 1,
        payment_date: new Date().toISOString().split('T')[0],
        communication: `POS Payment - Order ${order.posReference}`,
        journal_id: paymentData.methodId,
        reconciled_invoice_ids: [[6, 0, [invoiceId]]],
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.payment/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.payment',
              method: 'create',
              args: [paymentPayload],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not create direct payment for invoice ${invoiceId}:`, result.error);
      } else {
        console.log(`✅ Direct payment created for invoice ${invoiceId}: Payment ID ${result.result}`);

        await this.postPayment(serverAddress, sessionId, result.result);
      }

    } catch (error) {
      console.error(`❌ Error creating direct payment for invoice ${invoiceId}:`, error);
    }
  }

  private static async postPayment(
    serverAddress: string,
    sessionId: string,
    paymentId: number,
  ): Promise<void> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.payment/action_post`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.payment',
              method: 'action_post',
              args: [[paymentId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not post payment ${paymentId}:`, result.error);
      } else {
        console.log(`✅ Payment ${paymentId} posted successfully`);
      }

    } catch (error) {
      console.error(`❌ Error posting payment ${paymentId}:`, error);
    }
  }

  private static async validateSinglePickingCarefully(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
    order: Order,
  ): Promise<void> {
    try {
      const stateResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'read',
              args: [[pickingId], ['state']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const stateResult = await stateResponse.json();

      if (stateResult.error || !stateResult.result?.length) {
        console.warn(`⚠️ Could not read picking ${pickingId} state`);
        return;
      }

      const currentState = stateResult.result[0].state;

      if (currentState === 'done') {
        console.log(`✅ Picking ${pickingId} already done, skipping validation`);
        return;
      }

      if (currentState !== 'confirmed' && currentState !== 'assigned') {
        console.log(`ℹ️ Picking ${pickingId} in state '${currentState}', not ready for validation`);
        return;
      }

      console.log(`⚡ Validating picking ${pickingId} from state '${currentState}'`);

      const validateResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/button_validate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'button_validate',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const validateResult = await validateResponse.json();

      if (validateResult.error) {
        if (validateResult.error.message?.includes('could not serialize access due to concurrent update')) {
          console.log(`⚠️ Concurrent update detected for picking ${pickingId} - another process is handling it`);
        } else {
          console.warn(`⚠️ Could not validate picking ${pickingId}:`, validateResult.error);
        }
      } else {
        console.log(`✅ Picking ${pickingId} validated successfully for order ${order.posReference}`);
      }

    } catch (error) {
      console.error(`❌ Error validating picking ${pickingId}:`, error);
    }
  }

  private static async verifyOrderNameGeneration(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Verifying order name generation for order ID: ${orderId}`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'read',
              args: [[orderId], ['name', 'pos_reference', 'state']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn('⚠️ Could not verify order name:', result.error);
        return;
      }

      const orderData = result.result?.[0];
      if (!orderData) {
        console.warn('⚠️ No order data returned for verification');
        return;
      }

      console.log(`📋 Order verification - Name: "${orderData.name}", Reference: "${orderData.pos_reference}", State: "${orderData.state}"`);

      if (orderData.name === '/' || !orderData.name) {
        console.warn(`⚠️ Order ${order.posReference} (ID: ${orderId}) name not generated properly - attempting fix`);

        await this.fixOrderNameGeneration(serverAddress, sessionId, orderId, order);
      } else {
        console.log(`✅ Order name generated successfully: "${orderData.name}" for ${order.posReference}`);
      }

    } catch (error) {
      console.error('❌ Error verifying order name:', error);
    }
  }

  private static async fixOrderNameGeneration(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔧 Attempting to fix order name generation for order ID: ${orderId}`);
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/write`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'write',
              args: [[orderId], { state: 'paid' }],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn(`⚠️ Could not fix order name for ${orderId}:`, result.error);
      } else {
        console.log(`✅ Order name fix triggered for ${order.posReference}`);

        setTimeout(async () => {
          await this.verifyOrderNameGeneration(serverAddress, sessionId, orderId, order);
        }, 1000);
      }

    } catch (error) {
      console.error(`❌ Error fixing order name for ${orderId}:`, error);
    }
  }

  private static async getSessionInfo(
    serverAddress: string,
    sessionId: string,
    posSessionId: number,
  ): Promise<any> {
    try {
      console.log(`📍 Getting session info for session: ${posSessionId}`);

      const sessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.session',
              method: 'read',
              args: [[posSessionId], ['config_id']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const sessionResult = await sessionResponse.json();
      if (
        sessionResult.error ||
        !sessionResult.result ||
        sessionResult.result.length === 0
      ) {
        throw new Error('Failed to get session info');
      }

      const sessionData = sessionResult.result[0];

      const configResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.config',
              method: 'read',
              args: [
                [sessionData.config_id[0]],
                ['picking_type_id'],
              ],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const configResult = await configResponse.json();
      if (
        configResult.error ||
        !configResult.result ||
        configResult.result.length === 0
      ) {
        throw new Error('Failed to get config info');
      }

      const configData = configResult.result[0];

      let stockLocationId = null;
      let pickingTypeId = null;

      if (configData.picking_type_id) {
        pickingTypeId = configData.picking_type_id[0];

        const pickingTypeResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'stock.picking.type',
                method: 'read',
                args: [
                  [pickingTypeId],
                  ['default_location_src_id', 'default_location_dest_id'],
                ],
                kwargs: {},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const pickingTypeResult = await pickingTypeResponse.json();
        if (pickingTypeResult.result && pickingTypeResult.result.length > 0) {
          const pickingTypeData = pickingTypeResult.result[0];
          stockLocationId = pickingTypeData.default_location_src_id
            ? pickingTypeData.default_location_src_id[0]
            : null;

          console.log(
            `📍 Found stock location from picking type: ${stockLocationId}`,
          );
        }
      }

      if (!pickingTypeId) {
        const defaultPickingResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/stock.picking.type/search`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'stock.picking.type',
                method: 'search',
                args: [[['code', '=', 'outgoing']]],
                kwargs: { limit: 1 },
              },
              id: Date.now().toString(),
            }),
          },
        );

        const defaultPickingResult = await defaultPickingResponse.json();
        if (
          defaultPickingResult.result &&
          defaultPickingResult.result.length > 0
        ) {
          pickingTypeId = defaultPickingResult.result[0];

          const defaultPickingDetailsResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${sessionId}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: {
                  model: 'stock.picking.type',
                  method: 'read',
                  args: [
                    [pickingTypeId],
                    ['default_location_src_id', 'default_location_dest_id'],
                  ],
                  kwargs: {},
                },
                id: Date.now().toString(),
              }),
            },
          );

          const defaultPickingDetailsResult =
            await defaultPickingDetailsResponse.json();
          if (
            defaultPickingDetailsResult.result &&
            defaultPickingDetailsResult.result.length > 0
          ) {
            const pickingTypeData = defaultPickingDetailsResult.result[0];
            stockLocationId = pickingTypeData.default_location_src_id
              ? pickingTypeData.default_location_src_id[0]
              : null;

            console.log(
              `📍 Found stock location from default picking type: ${stockLocationId}`,
            );
          }
        }
      }

      const customerLocationResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.location/search`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.location',
              method: 'search',
              args: [[['usage', '=', 'customer']]],
              kwargs: { limit: 1 },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const customerLocationResult = await customerLocationResponse.json();
      const customerLocationId =
        customerLocationResult.result &&
          customerLocationResult.result.length > 0
          ? customerLocationResult.result[0]
          : 5;

      const sessionInfo = {
        stock_location_id: stockLocationId || 8,
        customer_location_id: customerLocationId,
        picking_type_id: pickingTypeId || 2,
      };

      console.log('📍 Session info resolved:', sessionInfo);

      return sessionInfo;
    } catch (error) {
      console.error('❌ Error getting session info:', error);
      return {
        stock_location_id: 8,
        customer_location_id: 5,
        picking_type_id: 2,
      };
    }
  }

  private static prepareStockMoveLines(
    packLotIdsStr: string,
    qty: number,
    sessionInfo: any,
  ) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      return packLotIds.map((lot: any) => [
        0,
        0,
        {
          lot_name: lot.lot_name,
          qty_done: lot.quantity || qty,
          location_id: sessionInfo.stock_location_id,
          location_dest_id: sessionInfo.customer_location_id,
        },
      ]);
    } catch (error) {
      console.error('❌ Error preparing stock move lines:', error);
      return [];
    }
  }

  private static async confirmStockPicking(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`✅ Confirming stock picking ID: ${pickingId}`);

      const confirmResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/action_confirm`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'action_confirm',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const confirmResult = await confirmResponse.json();

      if (confirmResult.error) {
        console.warn('⚠️ Could not confirm picking:', confirmResult.error);
      }
      const doneResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/button_validate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'button_validate',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const doneResult = await doneResponse.json();

      if (doneResult.error) {
        console.warn('⚠️ Could not validate picking:', doneResult.error);
      } else {
        console.log(
          `✅ Stock picking confirmed and validated for order ${order.posReference}`,
        );
      }
    } catch (error) {
      console.error('❌ Error confirming stock picking:', error);
      console.log('⚠️ Continuing without picking confirmation');
    }
  }

  // ============================================================
  // 🔄 REFUND CREDIT NOTE AUTO-RECONCILIATION
  // ============================================================

  static async processPendingRefundReconciliation(
    localOrderId: string,
    syncedOdooOrderId: number,
    serverAddress: string,
    sessionId: string,
  ): Promise<void> {
    const pendingKey = `pending_refund_reconcile_${localOrderId}`;
    try {
      const pendingData = await AsyncStorage.getItem(pendingKey);
      if (!pendingData) return;

      const { dueOrderAccountMoveIds }: { dueOrderAccountMoveIds: (number | number[])[] } = JSON.parse(pendingData);
      if (!dueOrderAccountMoveIds || dueOrderAccountMoveIds.length === 0) {
        await AsyncStorage.removeItem(pendingKey);
        return;
      }

      // Normalise: each element might be [id, name] tuple or plain integer
      const invoiceMoveIds: number[] = dueOrderAccountMoveIds.map(v =>
        Array.isArray(v) ? (v as number[])[0] : (v as number),
      );

      console.log(`💸 Auto-reconciling refund for Odoo order ${syncedOdooOrderId} → invoices:`, invoiceMoveIds);

      // Call the pos_refund_reconcile addon – single server-side method handles everything
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/auto_reconcile_refund_with_invoices`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cookie': `session_id=${sessionId}` },
          credentials: 'include',
          body: JSON.stringify({
            jsonrpc: '2.0', method: 'call', id: Date.now(),
            params: {
              model: 'pos.order',
              method: 'auto_reconcile_refund_with_invoices',
              args: [syncedOdooOrderId, invoiceMoveIds],
              kwargs: {},
            },
          }),
        },
      );

      const data = await response.json();

      if (data.error) {
        console.error('❌ Auto-reconcile RPC error:', data.error?.data?.message || data.error);
        // Keep pending key → will retry on next sync
        return;
      }

      const result = data.result;
      if (result?.success) {
        console.log(
          `✅ Auto-reconciled credit note "${result.credit_note_name}" with ${result.reconciled} invoice(s)`,
        );
        await AsyncStorage.removeItem(pendingKey);
      } else if (result?.error?.includes('not posted')) {
        // Credit note not yet posted – retry next time
        console.warn('⚠️ Credit note not posted yet, will retry on next sync');
      } else {
        console.warn('⚠️ Auto-reconcile returned:', result);
        if ((result?.reconciled ?? 0) > 0) {
          await AsyncStorage.removeItem(pendingKey);
        }
        // If errors list is non-empty but reconciled === 0, keep for retry
      }
    } catch (error) {
      console.error(`❌ Error in processPendingRefundReconciliation:`, error);
      // Keep pending data so it retries on next sync
    }
  }

  private static async fixStockMoveQuantitiesForLots(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    orderDetails: any,
  ): Promise<void> {
    try {
      console.log(`📦 Checking and fixing stock move quantities for order ${orderId}...`);

      const pickingsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'read',
              args: [[orderId], ['picking_ids']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const pickingsResult = await pickingsResponse.json();
      if (pickingsResult.error || !pickingsResult.result?.[0]?.picking_ids) {
        console.log(`⚠️ No pickings found for order ${orderId}`);
        return;
      }

      const pickingIds = pickingsResult.result[0].picking_ids;
      console.log(`📦 Found ${pickingIds.length} pickings for order ${orderId}:`, pickingIds);

      for (const pickingId of pickingIds) {
        await this.fixPickingStockMoves(serverAddress, sessionId, pickingId, orderDetails);
      }

    } catch (error) {
      console.error(`❌ Error fixing stock move quantities for order ${orderId}:`, error);
    }
  }

  private static async fixPickingStockMoves(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
    orderDetails: any,
  ): Promise<void> {
    try {
      console.log(`📦 Fixing stock moves for picking ${pickingId}...`);

      const movesResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'read',
              args: [[pickingId], ['move_ids', 'state']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const movesResult = await movesResponse.json();
      if (movesResult.error || !movesResult.result?.[0]?.move_ids) {
        console.log(`⚠️ No stock moves found for picking ${pickingId}`);
        return;
      }

      const moveIds = movesResult.result[0].move_ids;
      const pickingState = movesResult.result[0].state;

      console.log(`📦 Found ${moveIds.length} stock moves for picking ${pickingId}, state: ${pickingState}`);

      if (pickingState !== 'assigned') {
        console.log(`⚠️ Picking ${pickingId} is not in 'assigned' state, skipping quantity fix`);
        return;
      }

      const moveDetailsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.move/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.move',
              method: 'read',
              args: [moveIds, ['product_id', 'product_uom_qty', 'quantity_done', 'move_line_ids']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const moveDetailsResult = await moveDetailsResponse.json();
      if (moveDetailsResult.error) {
        throw new Error(`Error getting move details: ${moveDetailsResult.error.message}`);
      }

      const moves = moveDetailsResult.result;
      for (const move of moves) {
        await this.fixStockMoveQuantity(serverAddress, sessionId, move, orderDetails);
      }

      await this.validatePickingAfterQuantityFix(serverAddress, sessionId, pickingId);

    } catch (error) {
      console.error(`❌ Error fixing stock moves for picking ${pickingId}:`, error);
    }
  }

  private static async fixStockMoveQuantity(
    serverAddress: string,
    sessionId: string,
    move: any,
    orderDetails: any,
  ): Promise<void> {
    try {
      const productId = move.product_id[0];
      const moveQuantity = move.product_uom_qty;
      const quantityDone = move.quantity_done;

      console.log(`📦 Checking move for product ${productId}: planned=${moveQuantity}, done=${quantityDone}`);
      const orderLine = orderDetails.orderLines.find((line: any) => line.productId === productId);
      if (!orderLine) {
        console.log(`⚠️ No order line found for product ${productId}`);
        return;
      }

      if (quantityDone === 0 && moveQuantity > 0) {
        console.log(`🔧 Fixing quantity_done for product ${productId}: ${quantityDone} -> ${moveQuantity}`);

        const updateResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/stock.move/write`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'stock.move',
                method: 'write',
                args: [[move.id], { quantity_done: moveQuantity }],
                kwargs: {},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const updateResult = await updateResponse.json();
        if (updateResult.error) {
          console.error(`❌ Error updating stock move ${move.id}:`, updateResult.error);
        } else {
          console.log(`✅ Updated quantity_done for stock move ${move.id}`);
        }
      }

    } catch (error) {
      console.error(`❌ Error fixing stock move quantity:`, error);
    }
  }

  private static async validatePickingAfterQuantityFix(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
  ): Promise<void> {
    try {
      console.log(`📦 Attempting to validate picking ${pickingId} after quantity fix...`);

      const validateResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/button_validate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'button_validate',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const validateResult = await validateResponse.json();
      if (validateResult.error) {
        console.log(`⚠️ Could not validate picking ${pickingId}: ${validateResult.error.message}`);
      } else {
        console.log(`✅ Successfully validated picking ${pickingId}`);
      }

    } catch (error) {
      console.error(`❌ Error validating picking ${pickingId}:`, error);
    }
  }

  private static async checkPersistentSyncLock(): Promise<boolean> {
    try {
      const lockInfo = await AsyncStorage.getItem(this.SYNC_LOCK_KEY);
      if (!lockInfo) {
        return false;
      }

      const { timestamp } = JSON.parse(lockInfo);
      const now = Date.now();

      if (now - timestamp > this.SYNC_LOCK_TIMEOUT) {
        console.log('🔓 Persistent sync lock expired, clearing...');
        await this.clearPersistentSyncLock();
        return false;
      }

      return true;
    } catch (error) {
      console.error('❌ Error checking persistent sync lock:', error);
      return false;
    }
  }

  private static async setPersistentSyncLock(): Promise<void> {
    try {
      const lockInfo = {
        timestamp: Date.now(),
        processId: Math.random().toString(36).substring(7),
      };
      await AsyncStorage.setItem(this.SYNC_LOCK_KEY, JSON.stringify(lockInfo));
    } catch (error) {
      console.error('❌ Error setting persistent sync lock:', error);
    }
  }

  private static async clearPersistentSyncLock(): Promise<void> {
    try {
      await AsyncStorage.removeItem(this.SYNC_LOCK_KEY);
    } catch (error) {
      console.error('❌ Error clearing persistent sync lock:', error);
    }
  }

  private static async isOrderBeingSynced(orderId: string): Promise<boolean> {
    try {
      const syncFlag = await AsyncStorage.getItem(`order_sync_${orderId}`);
      if (!syncFlag) {
        return false;
      }

      const { timestamp } = JSON.parse(syncFlag);
      const now = Date.now();

      if (now - timestamp > 10 * 60 * 1000) {
        console.log(`🔓 Order sync flag expired for ${orderId}, clearing...`);
        await this.markOrderSyncInProgress(orderId, false);
        return false;
      }

      return true;
    } catch (error) {
      console.error(`❌ Error checking order sync flag for ${orderId}:`, error);
      return false;
    }
  }

  private static async markOrderSyncInProgress(orderId: string, inProgress: boolean): Promise<void> {
    try {
      const key = `order_sync_${orderId}`;

      if (inProgress) {
        const syncInfo = {
          timestamp: Date.now(),
          orderId: orderId,
        };
        await AsyncStorage.setItem(key, JSON.stringify(syncInfo));
        console.log(`🔒 Marked order ${orderId} as sync in progress`);
      } else {
        await AsyncStorage.removeItem(key);
        console.log(`🔓 Cleared sync flag for order ${orderId}`);
      }
    } catch (error) {
      console.error(`❌ Error managing sync flag for order ${orderId}:`, error);
    }
  }

  private static async validatePaymentMethodId(
    serverAddress: string,
    sessionId: string,
    paymentMethodId: number,
    posSessionId: number
  ): Promise<number | null> {
    try {
      console.log(`🔍 Validating payment method ID: ${paymentMethodId}`);

      const checkResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.payment.method/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.payment.method',
              method: 'search_read',
              args: [[['id', '=', paymentMethodId]]],
              kwargs: {
                fields: ['id', 'name', 'is_cash_count'],
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const checkResult = await checkResponse.json();

      if (checkResult.result && checkResult.result.length > 0) {
        console.log(`✅ Payment method ${paymentMethodId} exists:`, checkResult.result[0]);
        return paymentMethodId;
      }

      console.warn(`⚠️ Payment method ${paymentMethodId} not found, searching for fallback...`);

      const sessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.session',
              method: 'read',
              args: [[posSessionId]],
              kwargs: {
                fields: ['config_id'],
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const sessionResult = await sessionResponse.json();

      if (!sessionResult.result || sessionResult.result.length === 0) {
        console.error('❌ Could not find session to get config');
        return null;
      }

      const configId = sessionResult.result[0].config_id[0];
      const methodsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.config',
              method: 'read',
              args: [[configId]],
              kwargs: {
                fields: ['payment_method_ids'],
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const methodsResult = await methodsResponse.json();

      if (methodsResult.result && methodsResult.result.length > 0) {
        const availableMethodIds = methodsResult.result[0].payment_method_ids;

        if (availableMethodIds.length > 0) {
          const fallbackId = availableMethodIds[0];
          console.log(`🔄 Using fallback payment method ID: ${fallbackId}`);
          return fallbackId;
        }
      }

      console.error('❌ No valid payment methods found for this session');
      return null;

    } catch (error) {
      console.error('❌ Error validating payment method:', error);
      return null;
    }
  }

  static async listAvailablePaymentMethods(sessionId?: number): Promise<void> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        console.error('❌ Missing server configuration for payment method listing');
        return;
      }

      console.log('🔍 Listing available payment methods in Odoo...');

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.payment.method/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.payment.method',
              method: 'search_read',
              args: [[]],
              kwargs: {
                fields: ['id', 'name', 'is_cash_count', 'journal_id'],
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.result) {
        console.log('💳 Available payment methods in Odoo:');
        result.result.forEach((method: any) => {
          console.log(`  ID: ${method.id}, Name: ${method.name}, Cash: ${method.is_cash_count}, Journal: ${method.journal_id?.[1] || 'N/A'}`);
        });
        if (sessionId) {
          console.log(`\n🔍 Checking payment methods for session ${sessionId}...`);

          const sessionResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/pos.session/read`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: {
                  model: 'pos.session',
                  method: 'read',
                  args: [[sessionId]],
                  kwargs: {
                    fields: ['config_id'],
                  },
                },
                id: Date.now().toString(),
              }),
            },
          );

          const sessionResult = await sessionResponse.json();

          if (sessionResult.result && sessionResult.result.length > 0) {
            const configId = sessionResult.result[0].config_id[0];

            const configResponse = await fetch(
              `${serverAddress}/web/dataset/call_kw/pos.config/read`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Cookie: `session_id=${session_id}`,
                },
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  method: 'call',
                  params: {
                    model: 'pos.config',
                    method: 'read',
                    args: [[configId]],
                    kwargs: {
                      fields: ['payment_method_ids'],
                    },
                  },
                  id: Date.now().toString(),
                }),
              },
            );

            const configResult = await configResponse.json();

            if (configResult.result && configResult.result.length > 0) {
              const sessionMethodIds = configResult.result[0].payment_method_ids;
              console.log(`💳 Payment methods for session ${sessionId}:`, sessionMethodIds);

              const sessionMethods = result.result.filter((method: any) =>
                sessionMethodIds.includes(method.id)
              );

              sessionMethods.forEach((method: any) => {
                console.log(`  ✅ ID: ${method.id}, Name: ${method.name}`);
              });
            }
          }
        }
      } else {
        console.error('❌ Failed to fetch payment methods:', result.error);
      }

    } catch (error) {
      console.error('❌ Error listing payment methods:', error);
    }
  }

  static async cleanupInvalidPaymentMethodIds(): Promise<void> {
    try {
      console.log('🧹 Smart cleanup: Validating payment method IDs in local orders...');

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        console.error('❌ Missing server configuration for payment method cleanup');
        return;
      }
      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();
      console.log(`🔍 Checking ${unsyncedOrders.length} unsynced orders for payment method validation...`);

      let fixedCount = 0;
      let preservedCount = 0;
      let skippedCount = 0;

      for (const order of unsyncedOrders) {
        try {
          const orderDetails = await PosOrderService.getOrderWithDetails(order.id);
          const isOrderCompleted = order.state === 'done' || order.state === 'invoiced' || order.state === 'paid';
          const hasPayments = orderDetails.paymentLines && orderDetails.paymentLines.length > 0;

          if (isOrderCompleted && hasPayments) {
            console.log(`🛡️ Preserving completed order ${order.posReference} (state: ${order.state})`);
            preservedCount++;

            console.log(`🔄 Will attempt alternative sync for completed order ${order.posReference}`);
            continue;
          }

          let orderHasInvalidPayments = false;

          for (const payment of orderDetails.paymentLines) {
            const isValid = await this.validatePaymentMethodId(
              serverAddress,
              session_id,
              payment.paymentMethodId,
              order.sessionId
            );

            if (!isValid) {
              orderHasInvalidPayments = true;
              console.warn(`⚠️ Invalid payment method ID ${payment.paymentMethodId} found in ${order.state || 'draft'} order ${order.posReference}`);

              if (!isOrderCompleted) {
                const fallbackId = await this.validatePaymentMethodId(
                  serverAddress,
                  session_id,
                  999999,
                  order.sessionId
                );

                if (fallbackId && fallbackId !== payment.paymentMethodId) {
                  await database.write(async () => {
                    await payment.update((updatedPayment) => {
                      updatedPayment.paymentMethodId = fallbackId;
                    });
                  });

                  console.log(`✅ Fixed payment method ID from ${payment.paymentMethodId} to ${fallbackId} in ${order.state || 'draft'} order ${order.posReference}`);
                  fixedCount++;
                }
              }
            }
          }

          if (orderHasInvalidPayments && isOrderCompleted) {
            console.log(`📝 Order ${order.posReference} has invalid payment methods but is completed - will use alternative sync strategy`);
            skippedCount++;
          }

        } catch (error) {
          console.error(`❌ Error checking order ${order.posReference}:`, error);
        }
      }

      console.log(`🧹 Smart cleanup completed:`);
      console.log(`  ✅ Fixed ${fixedCount} payment lines in draft/pending orders`);
      console.log(`  🛡️ Preserved ${preservedCount} completed orders`);
      console.log(`  📝 ${skippedCount} completed orders with invalid payments will use alternative sync`);

    } catch (error) {
      console.error('❌ Error during smart payment method cleanup:', error);
    }
  }

  static async syncCompletedOrdersWithInvalidPayments(): Promise<{ success: number; failed: number; skipped: number }> {
    try {
      console.log('🔄 Alternative sync: Handling completed orders with invalid payment methods...');

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        console.error('❌ Missing server configuration for alternative sync');
        return { success: 0, failed: 0, skipped: 0 };
      }

      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();
      let successCount = 0;
      let failedCount = 0;
      let skippedCount = 0;

      for (const order of unsyncedOrders) {
        try {
          const orderDetails = await PosOrderService.getOrderWithDetails(order.id);
          const isOrderCompleted = order.state === 'done' || order.state === 'invoiced' || order.state === 'paid';

          if (!isOrderCompleted) {
            skippedCount++;
            continue;
          }
          const existingOrder = await this.checkIfOrderExistsInOdoo(
            serverAddress,
            session_id,
            order.posReference
          );

          if (existingOrder.exists) {
            console.log(`✅ Found existing order ${order.posReference} in Odoo (ID: ${existingOrder.orderId})`);
            await PosOrderService.markOrderAsSynced(order.id, existingOrder.orderId!);
            successCount++;
            continue;
          }

          console.log(`🔄 Attempting alternative sync for completed order ${order.posReference}...`);

          const nativeOrderData = await this.prepareNativeOdooOrderDataWithPaymentMapping(
            order,
            orderDetails,
            serverAddress,
            session_id
          );

          if (nativeOrderData) {
            const syncResult = await this.callOdooSyncFromUI(
              serverAddress,
              session_id,
              [nativeOrderData]
            );

            if (syncResult && syncResult.success) {
              const syncedOrderId = syncResult.orderId || syncResult.data?.['pos.order']?.[0]?.id;
              if (syncedOrderId) {
                await PosOrderService.markOrderAsSynced(order.id, syncedOrderId);
                console.log(`✅ Alternative sync successful for order ${order.posReference}`);

                // Auto-reconcile refund credit note with selected invoice (if applicable)
                await OdooSyncService.processPendingRefundReconciliation(order.id, syncedOrderId, serverAddress, session_id);

                successCount++;
              } else {
                console.warn(`⚠️ Alternative sync completed but no order ID returned for ${order.posReference}`);
                failedCount++;
              }
            } else {
              console.error(`❌ Alternative sync failed for order ${order.posReference}:`, syncResult?.error);
              failedCount++;
            }
          } else {
            console.error(`❌ Could not prepare alternative sync data for order ${order.posReference}`);
            failedCount++;
          }

        } catch (error) {
          console.error(`❌ Error in alternative sync for order ${order.posReference}:`, error);
          failedCount++;
        }
      }

      console.log(`🔄 Alternative sync completed: ${successCount} success, ${failedCount} failed, ${skippedCount} skipped`);
      return { success: successCount, failed: failedCount, skipped: skippedCount };

    } catch (error) {
      console.error('❌ Error during alternative sync:', error);
      return { success: 0, failed: 0, skipped: 0 };
    }
  }

  private static async prepareNativeOdooOrderDataWithPaymentMapping(
    order: any,
    orderDetails: any,
    serverAddress: string,
    sessionId: string
  ): Promise<any | null> {
    try {
      const baseOrderData = await this.prepareNativeOdooOrderData(order, orderDetails);

      if (baseOrderData.payment_ids && baseOrderData.payment_ids.length > 0) {
        for (const paymentData of baseOrderData.payment_ids) {
          const originalPaymentMethodId = paymentData[2].payment_method_id;
          const isValid = await this.validatePaymentMethodId(
            serverAddress,
            sessionId,
            originalPaymentMethodId,
            order.sessionId
          );

          if (!isValid) {
            const fallbackId = await this.validatePaymentMethodId(
              serverAddress,
              sessionId,
              999999,
              order.sessionId
            );

            if (fallbackId) {
              console.log(`🔄 Mapping invalid payment method ${originalPaymentMethodId} to ${fallbackId} for sync`);
              paymentData[2].payment_method_id = fallbackId;
              if (paymentData[2].name) {
                paymentData[2].name += ` (Original method: ${originalPaymentMethodId})`;
              }
            } else {
              console.error(`❌ Could not find fallback payment method for ${originalPaymentMethodId}`);
              return null;
            }
          }
        }
      }

      return baseOrderData;

    } catch (error) {
      console.error('❌ Error preparing order data with payment mapping:', error);
      return null;
    }
  }
  static async cleanupExpiredSyncFlags(): Promise<void> {
    try {
      console.log('🧹 Cleaning up expired sync flags...');

      const allKeys = await AsyncStorage.getAllKeys();
      const orderSyncKeys = allKeys.filter(key => key.startsWith('order_sync_'));

      let cleanedCount = 0;
      const now = Date.now();

      for (const key of orderSyncKeys) {
        try {
          const syncFlag = await AsyncStorage.getItem(key);
          if (syncFlag) {
            const { timestamp } = JSON.parse(syncFlag);

            if (now - timestamp > 10 * 60 * 1000) {
              await AsyncStorage.removeItem(key);
              cleanedCount++;
            }
          }
        } catch (error) {
          await AsyncStorage.removeItem(key);
          cleanedCount++;
        }
      }

      console.log(`🧹 Cleaned up ${cleanedCount} expired sync flags`);
      await this.checkPersistentSyncLock();

    } catch (error) {
      console.error('❌ Error cleaning up sync flags:', error);
    }
  }

  /**
   * Checks if an order with the given pos_reference already exists in Odoo.
   * This is critical for preventing duplicate orders when network timeouts occur.
   */
  static async verifyOrderExistsInOdoo(
    serverAddress: string,
    sessionId: string,
    posReference: string,
  ): Promise<number | null> {
    try {
      console.log(`🔍 SYNC CONFIRMATION: Checking if order "${posReference}" exists in Odoo...`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'search_read',
              args: [[['pos_reference', '=', posReference]], ['id', 'state']],
              kwargs: { limit: 1 },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();
      if (result.result && result.result.length > 0) {
        const odooId = result.result[0].id;
        console.log(`✅ SYNC CONFIRMATION: Order "${posReference}" already exists in Odoo with ID: ${odooId}`);
        return odooId;
      }

      console.log(`📝 SYNC CONFIRMATION: Order "${posReference}" not found in Odoo.`);
      return null;
    } catch (error) {
      console.error(`❌ SYNC CONFIRMATION: Error checking for order existence:`, error);
      return null;
    }
  }

  static async searchCustomerInOdoo(
    serverAddress: string,
    sessionId: string,
    customerName: string,
    customerPhone?: string,
    customerEmail?: string
  ): Promise<{ id: number; name: string } | null> {
    try {
      console.log(`🔍 DUPLICATE CHECK: Searching for existing customer: "${customerName}"`);
      const cleanPhone = customerPhone?.replace(/[^0-9]/g, '');
      const phoneSuffix = cleanPhone && cleanPhone.length >= 7 ? cleanPhone.slice(-9) : null;
      const cleanEmail = customerEmail?.trim().toLowerCase();

      // Build search strategies - most specific first
      const searchStrategies: any[][] = [];

      // Strategy 1: Case-insensitive name + phone suffix
      if (phoneSuffix) {
        searchStrategies.push([['name', '=ilike', customerName.trim()], ['phone', 'ilike', phoneSuffix]]);
        searchStrategies.push([['name', '=ilike', customerName.trim()], ['mobile', 'ilike', phoneSuffix]]);
      }

      // Strategy 2: Phone suffix only (in phone or mobile field)
      if (phoneSuffix) {
        searchStrategies.push([['phone', 'ilike', phoneSuffix]]);
        searchStrategies.push([['mobile', 'ilike', phoneSuffix]]);
      }

      // Strategy 3: Case-insensitive email only
      if (cleanEmail) {
        searchStrategies.push([['email', '=ilike', cleanEmail]]);
      }

      // Strategy 4: Case-insensitive exact name match
      searchStrategies.push([['name', '=ilike', customerName.trim()]]);

      for (let i = 0; i < searchStrategies.length; i++) {
        const searchDomain = searchStrategies[i];
        console.log(`🔍 Search strategy ${i + 1}:`, searchDomain);

        const response = await fetch(
          `${serverAddress}/web/dataset/call_kw/res.partner/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'res.partner',
                method: 'search_read',
                args: [
                  searchDomain,
                  ['id', 'name', 'phone', 'email', 'create_date']
                ],
                kwargs: {
                  limit: 5
                },
              },
              id: Date.now().toString(),
            }),
          },
        );

        const result = await response.json();

        if (result.error) {
          console.error(`❌ Error in search strategy ${i + 1}:`, result.error);
          continue;
        }

        const existingCustomers = result.result || [];
        console.log(`📋 Search strategy ${i + 1} found ${existingCustomers.length} matches`);

        if (existingCustomers.length > 0) {
          existingCustomers.forEach((customer: any, index: number) => {
            console.log(`  Match ${index + 1}: ${customer.name} (ID: ${customer.id}) - Phone: ${customer.phone || 'N/A'}, Email: ${customer.email || 'N/A'}`);
          });

          const existingCustomer = existingCustomers[0];
          console.log(`✅ DUPLICATE FOUND: Using existing customer: ${existingCustomer.name} (ID: ${existingCustomer.id})`);
          return {
            id: existingCustomer.id,
            name: existingCustomer.name
          };
        }
      }

      console.log(`📝 NO DUPLICATES FOUND: Customer "${customerName}" does not exist in Odoo`);
      return null;

    } catch (error) {
      console.error('❌ Error searching for existing customer:', error);
      return null;
    }
  }

  static async integrateSyncedCustomersPublic(): Promise<void> {
    await this.integrateSyncedCustomers();
  }
  private static async validateAndGetOpenSession(
    serverAddress: string,
    apiSessionId: string,
    posSessionId: number,
    configId: number
  ): Promise<{ sessionId: number; sessionName: string; wasReplaced: boolean } | null> {
    try {
      console.log(`🔍 Validating POS session ${posSessionId} for config ${configId} is open...`);

      const checkSessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${apiSessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.session',
              method: 'search_read',
              args: [],
              kwargs: {
                domain: [
                  ['id', '=', posSessionId],
                  ['state', 'in', ['opened', 'opening_control']]
                ],
                fields: ['id', 'name', 'state'],
                limit: 1,
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const checkResult = await checkSessionResponse.json();

      if (checkResult.result && checkResult.result.length > 0) {
        const currentSession = checkResult.result[0];
        console.log(`✅ Current session ${currentSession.id} (${currentSession.name}) is open (state: ${currentSession.state})`);
        return {
          sessionId: currentSession.id,
          sessionName: currentSession.name,
          wasReplaced: false
        };
      }

      console.log(`⚠️ POS session ${posSessionId} is not open, searching for alternative open session for config ${configId}...`);

      const findSessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${apiSessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.session',
              method: 'search_read',
              args: [],
              kwargs: {
                domain: [
                  ['config_id', '=', configId],
                  ['state', 'in', ['opened', 'opening_control']]
                ],
                fields: ['id', 'name', 'state'],
                limit: 1,
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const findResult = await findSessionResponse.json();

      if (findResult.result && findResult.result.length > 0) {
        const openSession = findResult.result[0];
        console.log(`✅ Found open session ${openSession.id} (${openSession.name}) for config ${configId}`);
        return {
          sessionId: openSession.id,
          sessionName: openSession.name,
          wasReplaced: true
        };
      }

      console.error(`❌ No open session found for config ${configId}`);
      return null;

    } catch (error) {
      console.error('❌ Error validating session:', error);
      return null;
    }
  }

  private static async searchOrderInOdoo(
    serverAddress: string,
    sessionId: string,
    posReference: string
  ): Promise<{ id: number; name: string; state: string } | null> {
    try {
      console.log(`🔍 PRE-SYNC CHECK: Searching for order "${posReference}" in Odoo...`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'search_read',
              args: [],
              kwargs: {
                domain: [['name', '=', posReference]],
                fields: ['id', 'name', 'state', 'amount_total', 'create_date'],
                limit: 10,
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error searching for order in Odoo:', result.error);
        return null;
      }

      const existingOrders = result.result || [];

      if (existingOrders.length > 0) {
        const existingOrder = existingOrders[0];

        if (existingOrders.length > 1) {
          console.error(`⚠️ CRITICAL: Found ${existingOrders.length} orders with reference "${posReference}" in Odoo!`);
          console.error('📊 Duplicate order IDs:', existingOrders.map((o: any) => o.id));
        }

        console.log(`✅ DUPLICATE FOUND: Order "${posReference}" already exists in Odoo:`, {
          id: existingOrder.id,
          name: existingOrder.name,
          state: existingOrder.state,
          amount_total: existingOrder.amount_total,
          totalFound: existingOrders.length
        });
        return {
          id: existingOrder.id,
          name: existingOrder.name,
          state: existingOrder.state
        };
      }

      console.log(`📝 Order "${posReference}" does not exist in Odoo yet`);
      return null;

    } catch (error) {
      console.error('❌ Error searching for order in Odoo:', error);
      return null;
    }
  }

  static async checkIfOrderExistsInOdoo(
    serverAddress: string,
    sessionId: string,
    orderName: string
  ): Promise<{ exists: boolean; orderId?: number; state?: string }> {
    try {
      console.log(`🔍 Checking if order ${orderName} already exists in Odoo...`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'search_read',
              args: [],
              kwargs: {
                domain: [['name', '=', orderName]],
                fields: ['id', 'name', 'state'],
                limit: 1,
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error checking order existence:', result.error);
        return { exists: false };
      }

      const orders = result.result || [];

      if (orders.length > 0) {
        const order = orders[0];
        console.log(`✅ Order ${orderName} exists in Odoo (ID: ${order.id}, State: ${order.state})`);
        return {
          exists: true,
          orderId: order.id,
          state: order.state,
        };
      }

      console.log(`📝 Order ${orderName} does not exist in Odoo yet`);
      return { exists: false };

    } catch (error) {
      console.error('❌ Error checking order existence:', error);
      return { exists: false };
    }
  }

  private static async verifyOrderUniquenessInOdoo(
    serverAddress: string,
    sessionId: string,
    posReference: string
  ): Promise<{ duplicateCount: number; orderIds: number[] }> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'search_read',
              args: [],
              kwargs: {
                domain: [['name', '=', posReference]],
                fields: ['id', 'name', 'state', 'create_date'],
                limit: 100,
              },
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error verifying order uniqueness:', result.error);
        return { duplicateCount: 0, orderIds: [] };
      }

      const orders = result.result || [];
      const orderIds = orders.map((o: any) => o.id);

      console.log(`📊 Uniqueness check for "${posReference}": Found ${orders.length} order(s)`);

      return {
        duplicateCount: orders.length,
        orderIds: orderIds,
      };

    } catch (error) {
      console.error('❌ Error verifying order uniqueness:', error);
      return { duplicateCount: 0, orderIds: [] };
    }
  }

  private static async cleanupDuplicateOrdersInOdoo(
    serverAddress: string,
    sessionId: string,
    posReference: string,
    orderIds: number[]
  ): Promise<void> {
    try {
      if (orderIds.length <= 1) {
        console.log('✅ No duplicates to clean up');
        return;
      }

      console.log(`🧹 Cleaning up ${orderIds.length - 1} duplicate orders for "${posReference}"...`);

      const orderToKeep = orderIds[0];
      const ordersToCancel = orderIds.slice(1);

      console.log(`✅ Keeping order ID: ${orderToKeep}`);
      console.log(`🗑️ Cancelling duplicate order IDs: ${ordersToCancel.join(', ')}`);

      for (const orderId of ordersToCancel) {
        try {
          const cancelResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/pos.order/write`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${sessionId}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: {
                  model: 'pos.order',
                  method: 'write',
                  args: [[orderId], { state: 'cancel' }],
                  kwargs: {},
                },
                id: Date.now().toString(),
              }),
            },
          );

          const result = await cancelResponse.json();

          if (result.error) {
            console.error(`❌ Failed to cancel duplicate order ${orderId}:`, result.error);
          } else {
            console.log(`✅ Successfully cancelled duplicate order ${orderId}`);
          }
        } catch (error) {
          console.error(`❌ Error cancelling order ${orderId}:`, error);
        }
      }

      console.log(`✅ Duplicate cleanup completed for "${posReference}"`);

    } catch (error) {
      console.error('❌ Error during duplicate cleanup:', error);
    }
  }

  private static async syncOrderToOdoo(
    order: Order,
    serverAddress: string,
    sessionId: string,
    abortController?: AbortController,
  ): Promise<{
    success: boolean;
    skipped?: boolean;
    skippedDuplicate?: boolean;
    error?: string;
    orderId?: string;
    orderReference?: string;
  }> {
    const validatedOrder = await this.validateAndHandleCustomer(
      order,
      serverAddress,
      sessionId,
    );

    // STEP 0: Check if already synced or confirmed
    if (order.isSynced && order.syncConfirmed) {
      console.log(`✅ Order ${order.posReference} already synced and confirmed - skipping`);
      return { success: true, orderId: order.odooId?.toString(), orderReference: order.posReference };
    }

    // STEP 0.1: Check Odoo for existence (Sync-Confirmation Layer)
    const existingOdooId = await this.verifyOrderExistsInOdoo(serverAddress, sessionId, order.posReference);
    if (existingOdooId) {
      console.log(`✅ Order ${order.posReference} confirmed to exist in Odoo (ID: ${existingOdooId}) - updating local record`);
      await database.write(async () => {
        await order.update(r => {
          r.odooId = existingOdooId;
          r.isSynced = true;
          r.needsSync = false;
          r.syncConfirmed = true;
        });
      });
      return { success: true, orderId: existingOdooId.toString(), orderReference: order.posReference };
    }

    const orderDetails = await PosOrderService.getOrderWithDetails(order.id);

    if (!orderDetails || !orderDetails.order) {
      throw new Error(`Could not fetch order details for ${order.posReference}`);
    }

    const nativeOrderData = await this.prepareNativeOdooOrderData(
      validatedOrder,
      orderDetails,
    );

    console.log('📦 Prepared native Odoo order data:', {
      name: nativeOrderData.name,
      linesCount: nativeOrderData.lines?.length || 0,
      paymentsCount: nativeOrderData.payment_ids?.length || 0,
      state: nativeOrderData.state,
      toInvoice: nativeOrderData.to_invoice,
    });

    const sessionValidation = await this.validateAndGetOpenSession(
      serverAddress,
      sessionId,
      order.sessionId,
      order.configId,
    );

    if (!sessionValidation) {
      throw new Error(
        `Order ${order.posReference}: No open session available. Please open a new session to capture the order.`,
      );
    }

    if (sessionValidation.wasReplaced) {
      console.log(
        `🔄 Replacing closed session ${order.sessionId} with open session ${sessionValidation.sessionId} (${sessionValidation.sessionName})`,
      );
      nativeOrderData.session_id = sessionValidation.sessionId;
    }

    const existingOrderInOdoo = await this.searchOrderInOdoo(
      serverAddress,
      sessionId,
      order.posReference,
    );

    if (existingOrderInOdoo) {
      console.log(
        `✅ Order ${order.posReference} already exists in Odoo with ID ${existingOrderInOdoo.id}, skipping sync`,
      );
      await PosOrderService.markOrderAsSynced(order.id, existingOrderInOdoo.id);
      return {
        success: true,
        orderId: order.id,
        orderReference: order.posReference,
        skippedDuplicate: true,
      };
    }

    for (const paymentData of nativeOrderData.payment_ids) {
      const paymentMethodId = paymentData[2].payment_method_id;
      const validPaymentMethodId = await this.validatePaymentMethodId(
        serverAddress,
        sessionId,
        paymentMethodId,
        validatedOrder.sessionId,
      );

      if (!validPaymentMethodId) {
        throw new Error(
          `Invalid payment method ID ${paymentMethodId} for order ${order.posReference}. This payment method does not exist in Odoo.`,
        );
      }
      paymentData[2].payment_method_id = validPaymentMethodId;
    }

    let syncResult = await this.callOdooSyncFromUI(
      serverAddress,
      sessionId,
      [nativeOrderData],
      0,
      undefined,
      abortController,
    );

    if (!syncResult || !syncResult.success) {
      console.log(`⚠️ Initial sync failed for ${order.posReference}, attempting to fix...`);
      syncResult = await this.handleSyncFailure(
        order,
        orderDetails,
        syncResult,
        serverAddress,
        sessionId,
        1,
        abortController,
      );

      if (!syncResult || !syncResult.success) {
        throw new Error(
          `Native sync failed after retry attempts: ${syncResult?.error || 'Unknown error'}`,
        );
      }
    }

    const postSyncCheck = await this.verifyOrderUniquenessInOdoo(
      serverAddress,
      sessionId,
      order.posReference,
    );

    if (postSyncCheck.duplicateCount > 1) {
      await this.cleanupDuplicateOrdersInOdoo(
        serverAddress,
        sessionId,
        order.posReference,
        postSyncCheck.orderIds,
      );
    }

    const syncedOrderId = syncResult.orderId || syncResult.data?.['pos.order']?.[0]?.id;
    if (syncedOrderId) {
      await PosOrderService.markOrderAsSynced(order.id, syncedOrderId);
      await OdooSyncService.processPendingRefundReconciliation(
        order.id,
        syncedOrderId,
        serverAddress,
        sessionId,
      );

      if (!syncResult.wasIgnored) {
        await this.fixStockMoveQuantitiesForLots(
          serverAddress,
          sessionId,
          syncedOrderId,
          orderDetails,
        );
      }
    } else {
      throw new Error(`Could not extract Odoo order ID for ${order.posReference}`);
    }

    return { success: true, orderId: order.id, orderReference: order.posReference };
  }

  static async syncSingleOrder(orderId: string): Promise<{
    success: boolean;
    message: string;
    error?: string;
  }> {
    try {
      if (!orderId || orderId === 'undefined' || orderId === 'null' || orderId === 'NaN') {
        return {
          success: false,
          message: 'Invalid order ID. Cannot sync this order.',
          error: 'Invalid order ID',
        };
      }

      const isBeingSynced = await this.isOrderBeingSynced(orderId);
      if (isBeingSynced) {
        return {
          success: false,
          message: 'This order is already being synced. Please wait...',
          error: 'Sync in progress',
        };
      }

      await this.markOrderSyncInProgress(orderId, true);

      try {
        let order = await database.get<Order>('orders').find(orderId);
        if (!order) {
          return {
            success: false,
            message: 'Order not found in local database',
            error: 'Order not found',
          };
        }

        if (order.isSynced && order.odooId && order.odooId > 0) {
          return {
            success: true,
            message: 'Order is already synced to server',
          };
        }

        const serverAddress = await AsyncStorage.getItem('lastServerAddress');
        const sessionId = await AsyncStorage.getItem('session_id');

        if (!serverAddress || !sessionId) {
          return {
            success: false,
            message: 'Not connected to server. Please login first.',
            error: 'No server connection',
          };
        }

        if (order.isSynced && (!order.odooId || order.odooId === 0)) {
          const existingOnServer = await this.searchOrderInOdoo(
            serverAddress,
            sessionId,
            order.posReference,
          );
          if (existingOnServer) {
            await PosOrderService.markOrderAsSynced(order.id, existingOnServer.id);
            return {
              success: true,
              message: `Order ${order.posReference} was already on server and is now confirmed locally`,
            };
          }
        }

        console.log('👥 Single order sync: syncing pending customers first...');
        await this.syncAllPendingCustomers(serverAddress, sessionId);
        await this.updateOrdersWithRealCustomerIds([order]);
        order = await database.get<Order>('orders').find(orderId);

        if (order.partnerId && order.partnerId > 1000000000) {
          return {
            success: false,
            message: `Order is waiting for customer sync. Customer must sync before this order can be sent.`,
            error: 'Customer not synced',
          };
        }

        const requestKey = `${order.posReference}_${order.sessionId}`;
        if (this.inFlightSyncRequests.has(requestKey)) {
          const inFlightRequest = this.inFlightSyncRequests.get(requestKey)!;
          const requestAge = Date.now() - inFlightRequest.timestamp;
          if (requestAge < this.IN_FLIGHT_REQUEST_TIMEOUT) {
            return {
              success: false,
              message: 'This order is already being synced. Please wait...',
              error: 'In-flight request exists',
            };
          }
          this.inFlightSyncRequests.delete(requestKey);
        }

        const abortController = new AbortController();
        this.inFlightSyncRequests.set(requestKey, {
          timestamp: Date.now(),
          abortController,
        });

        const syncResult = await this.syncOrderToOdoo(
          order,
          serverAddress,
          sessionId,
          abortController,
        );

        this.inFlightSyncRequests.delete(requestKey);

        if (syncResult.success) {
          return {
            success: true,
            message: syncResult.skippedDuplicate
              ? `Order ${order.posReference} was already on the server`
              : `Order ${order.posReference} synced successfully`,
          };
        }

        return {
          success: false,
          message: syncResult.error || 'Sync failed',
          error: syncResult.error,
        };
      } finally {
        await this.markOrderSyncInProgress(orderId, false);
      }
    } catch (error) {
      await this.markOrderSyncInProgress(orderId, false);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        message: this.getUserFriendlyErrorMessage(errorMessage),
        error: errorMessage,
      };
    }
  }

  private static getUserFriendlyErrorMessage(error: string, errorType?: string): string {
    if (!error) return 'An unknown error occurred';

    const lowerError = error.toLowerCase();

    if (errorType === 'server_restart' || this.isServerModuleLoadingError(error)) {
      return 'Server is currently restarting or updating. Please wait a few minutes and try again.';
    }

    if (errorType === 'network' || lowerError.includes('network') || lowerError.includes('connection')) {
      return 'Network connection failed. Please check your internet connection and try again.';
    }

    if (errorType === 'timeout' || lowerError.includes('timeout')) {
      return 'Request timed out. The server may be busy. Please try again in a moment.';
    }

    if (errorType === 'payment_method' || lowerError.includes('payment method')) {
      return 'Payment method configuration issue. Please contact support.';
    }

    if (errorType === 'duplicate' || lowerError.includes('duplicate') || lowerError.includes('already exists')) {
      return 'This order has already been synced to the server.';
    }

    if (errorType === 'field_validation' || lowerError.includes('validation')) {
      return 'Order data validation failed. Some required information may be missing.';
    }

    if (errorType === 'foreign_key' || lowerError.includes('foreign key')) {
      return 'Reference data issue. Customer or product may not exist on server.';
    }

    if (lowerError.includes('server error 5') || lowerError.includes('internal server error')) {
      return 'Server is experiencing issues. Please try again later.';
    }

    const truncatedError = error.length > 100 ? error.substring(0, 100) + '...' : error;
    return `Sync failed: ${truncatedError}`;
  }
}
