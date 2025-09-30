import AsyncStorage from '@react-native-async-storage/async-storage';

export interface DailyTarget {
  id: number;
  name: string;
  date: string;
  status: string;
  total_target_value: number;
  rep_targets: {
    rep_id: number;
    rep_name: string;
    target_amount: number;
  }[];
}

export interface MonthlyTarget {
  id: number;
  name: string;
  year: string;
  month: string;
  status: string;
  total_target_amount: number;
  rep_targets: {
    user_id: number;
    user_name: string;
    target_value: number;
  }[];
}

export interface BillTarget {
  id: number;
  name: string;
  date?: string; // For daily targets
  year?: string; // For monthly targets
  month?: string; // For monthly targets
  status: string;
  total_target_bill_count?: number; // Daily
  total_target_count?: number; // Monthly
  rep_targets: {
    rep_id?: number;
    user_id?: number;
    rep_name?: string;
    user_name?: string;
    target_bill_count: number;
  }[];
}

export interface SKUTarget {
  id: number;
  name: string;
  date?: string; // For daily targets
  year?: string; // For monthly targets
  month?: string; // For monthly targets
  status: string;
  total_target_value: number;
  rep_targets: {
    rep_id: number;
    rep_name: string;
    target_amount: number;
  }[];
}

export interface ComprehensiveAchievement {
  // Sales Value Achievement
  sales_daily_achievement: number;
  sales_monthly_achievement: number;
  sales_daily_target: number;
  sales_monthly_target: number;
  sales_achievement_percentage_daily: number;
  sales_achievement_percentage_monthly: number;
  
  // Bill Count Achievement
  bill_daily_achievement: number;
  bill_monthly_achievement: number;
  bill_daily_target: number;
  bill_monthly_target: number;
  bill_achievement_percentage_daily: number;
  bill_achievement_percentage_monthly: number;
  
  // SKU Value Achievement
  sku_daily_achievement: number;
  sku_monthly_achievement: number;
  sku_daily_target: number;
  sku_monthly_target: number;
  sku_achievement_percentage_daily: number;
  sku_achievement_percentage_monthly: number;
}

// Keep the old interface for backward compatibility
export interface SalesAchievement {
  daily_achievement: number;
  monthly_achievement: number;
  daily_target: number;
  monthly_target: number;
  achievement_percentage_daily: number;
  achievement_percentage_monthly: number;
}

class SalesTargetService {
  private static instance: SalesTargetService;
  private cachedDailyTargets: DailyTarget[] = [];
  private cachedMonthlyTargets: MonthlyTarget[] = [];
  private cachedBillDailyTargets: BillTarget[] = [];
  private cachedBillMonthlyTargets: BillTarget[] = [];
  private cachedSKUDailyTargets: SKUTarget[] = [];
  private cachedSKUMonthlyTargets: SKUTarget[] = [];
  private lastSyncTimestamp: string | null = null;

  private constructor() {
    this.loadFromLocalStorage();
  }

  static getInstance(): SalesTargetService {
    if (!SalesTargetService.instance) {
      SalesTargetService.instance = new SalesTargetService();
    }
    return SalesTargetService.instance;
  }

  /**
   * Get session info for API calls
   */
  private async getSessionInfo(): Promise<{
    serverAddress: string;
    session_id: string;
    username: string;
    userId: number;
  }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    const username = await AsyncStorage.getItem('username');
    const userIdStr = await AsyncStorage.getItem('user_id');
    const userId = userIdStr ? parseInt(userIdStr) : 0;

    if (!serverAddress || !session_id || !username) {
      throw new Error('Missing session information');
    }

    return { serverAddress, session_id, username, userId };
  }

  /**
   * Load cached data from AsyncStorage
   */
  private async loadFromLocalStorage(): Promise<void> {
    try {
      const [
        dailyTargets, 
        monthlyTargets, 
        billDailyTargets,
        billMonthlyTargets,
        skuDailyTargets,
        skuMonthlyTargets,
        lastSync
      ] = await Promise.all([
        AsyncStorage.getItem('sales_daily_targets'),
        AsyncStorage.getItem('sales_monthly_targets'),
        AsyncStorage.getItem('bill_daily_targets'),
        AsyncStorage.getItem('bill_monthly_targets'),
        AsyncStorage.getItem('sku_daily_targets'),
        AsyncStorage.getItem('sku_monthly_targets'),
        AsyncStorage.getItem('sales_targets_last_sync'),
      ]);

      this.cachedDailyTargets = dailyTargets ? JSON.parse(dailyTargets) : [];
      this.cachedMonthlyTargets = monthlyTargets ? JSON.parse(monthlyTargets) : [];
      this.cachedBillDailyTargets = billDailyTargets ? JSON.parse(billDailyTargets) : [];
      this.cachedBillMonthlyTargets = billMonthlyTargets ? JSON.parse(billMonthlyTargets) : [];
      this.cachedSKUDailyTargets = skuDailyTargets ? JSON.parse(skuDailyTargets) : [];
      this.cachedSKUMonthlyTargets = skuMonthlyTargets ? JSON.parse(skuMonthlyTargets) : [];
      this.lastSyncTimestamp = lastSync;

      console.log('📊 Loaded all targets from cache:', {
        salesDaily: this.cachedDailyTargets.length,
        salesMonthly: this.cachedMonthlyTargets.length,
        billDaily: this.cachedBillDailyTargets.length,
        billMonthly: this.cachedBillMonthlyTargets.length,
        skuDaily: this.cachedSKUDailyTargets.length,
        skuMonthly: this.cachedSKUMonthlyTargets.length,
        lastSync: this.lastSyncTimestamp,
      });
    } catch (error) {
      console.error('❌ Error loading targets from cache:', error);
    }
  }

  /**
   * Save data to AsyncStorage
   */
  private async saveToLocalStorage(): Promise<void> {
    try {
      const timestamp = new Date().toISOString();
      await Promise.all([
        AsyncStorage.setItem('sales_daily_targets', JSON.stringify(this.cachedDailyTargets)),
        AsyncStorage.setItem('sales_monthly_targets', JSON.stringify(this.cachedMonthlyTargets)),
        AsyncStorage.setItem('bill_daily_targets', JSON.stringify(this.cachedBillDailyTargets)),
        AsyncStorage.setItem('bill_monthly_targets', JSON.stringify(this.cachedBillMonthlyTargets)),
        AsyncStorage.setItem('sku_daily_targets', JSON.stringify(this.cachedSKUDailyTargets)),
        AsyncStorage.setItem('sku_monthly_targets', JSON.stringify(this.cachedSKUMonthlyTargets)),
        AsyncStorage.setItem('sales_targets_last_sync', timestamp),
      ]);
      this.lastSyncTimestamp = timestamp;
      console.log('💾 All targets saved to cache successfully');
    } catch (error) {
      console.error('❌ Error saving targets to cache:', error);
    }
  }

  /**
   * Test if comprehensive target models exist on the server
   */
  async testComprehensiveModelAccess(): Promise<{
    salesDailyAccess: boolean;
    salesMonthlyAccess: boolean;
    billDailyAccess: boolean;
    billMonthlyAccess: boolean;
    skuDailyAccess: boolean;
    skuMonthlyAccess: boolean;
    errorMessages: string[];
  }> {
    const errorMessages: string[] = [];
    let salesDailyAccess = false;
    let salesMonthlyAccess = false;
    let billDailyAccess = false;
    let billMonthlyAccess = false;
    let skuDailyAccess = false;
    let skuMonthlyAccess = false;

    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      // Test all model types
      const modelTests = [
        { model: 'sale.rep.day.target', type: 'salesDaily' },
        { model: 'sale.rep.month.target', type: 'salesMonthly' },
        { model: 'sales.rep.bill.day.target', type: 'billDaily' },
        { model: 'sales.rep.bill.month.target', type: 'billMonthly' },
        { model: 'sku.day.target', type: 'skuDaily' },
        { model: 'sku.monthly.target', type: 'skuMonthly' },
      ];

      for (const testModel of modelTests) {
        console.log(`🔍 Testing access to ${testModel.model} model...`);
        try {
          const testPayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: testModel.model,
              method: 'search_read',
              args: [[], ['id']],
              kwargs: { limit: 1 },
            },
            id: new Date().getTime(),
          };

          const testResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/${testModel.model}/search_read`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify(testPayload),
              credentials: 'include',
            }
          );

          const testData = await testResponse.json();
          
          if (!testData.error) {
            console.log(`✅ ${testModel.model} model is accessible`);
            switch (testModel.type) {
              case 'salesDaily':
                salesDailyAccess = true;
                break;
              case 'salesMonthly':
                salesMonthlyAccess = true;
                break;
              case 'billDaily':
                billDailyAccess = true;
                break;
              case 'billMonthly':
                billMonthlyAccess = true;
                break;
              case 'skuDaily':
                skuDailyAccess = true;
                break;
              case 'skuMonthly':
                skuMonthlyAccess = true;
                break;
            }
          } else {
            const errorMsg = `${testModel.model}: ${testData.error.data?.message || testData.error.message}`;
            errorMessages.push(errorMsg);
            console.log(`❌ ${testModel.model} model test error:`, testData.error);
          }
        } catch (error) {
          const errorMsg = `${testModel.model}: ${error}`;
          errorMessages.push(errorMsg);
          console.log(`❌ ${testModel.model} model test exception:`, error);
        }
      }

    } catch (error) {
      errorMessages.push(`General error: ${error}`);
      console.log('❌ General model test error:', error);
    }

    console.log('📊 Model access test results:', {
      salesDaily: salesDailyAccess,
      salesMonthly: salesMonthlyAccess,
      billDaily: billDailyAccess,
      billMonthly: billMonthlyAccess,
      skuDaily: skuDailyAccess,
      skuMonthly: skuMonthlyAccess,
      errors: errorMessages.length,
    });

    return {
      salesDailyAccess,
      salesMonthlyAccess,
      billDailyAccess,
      billMonthlyAccess,
      skuDailyAccess,
      skuMonthlyAccess,
      errorMessages,
    };
  }

  /**
   * Test if sales target models exist on the server
   */
  async testModelAccess(): Promise<{
    dailyTargetsAccess: boolean;
    monthlyTargetsAccess: boolean;
    errorMessages: string[];
  }> {
    const errorMessages: string[] = [];
    let dailyTargetsAccess = false;
    let monthlyTargetsAccess = false;

    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      // Test daily targets model
      console.log('🔍 Testing access to sale.rep.day.target model...');
      try {
        const dailyTestPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sale.rep.day.target',
            method: 'search_read',
            args: [[], ['id']],
            kwargs: { limit: 1 },
          },
          id: new Date().getTime(),
        };

        const dailyResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sale.rep.day.target/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(dailyTestPayload),
            credentials: 'include',
          }
        );

        const dailyData = await dailyResponse.json();
        
        if (dailyResponse.ok && !dailyData.error) {
          dailyTargetsAccess = true;
          console.log('✅ Daily targets model accessible');
        } else {
          errorMessages.push(`Daily targets: ${dailyData.error?.data?.message || 'Access denied'}`);
          console.log('❌ Daily targets model not accessible:', dailyData.error);
        }
      } catch (error) {
        errorMessages.push(`Daily targets: ${error}`);
        console.log('❌ Daily targets model error:', error);
      }

      // Test monthly targets model
      console.log('🔍 Testing access to sale.rep.month.target model...');
      try {
        const monthlyTestPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sale.rep.month.target',
            method: 'search_read',
            args: [[], ['id']],
            kwargs: { limit: 1 },
          },
          id: new Date().getTime(),
        };

        const monthlyResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sale.rep.month.target/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(monthlyTestPayload),
            credentials: 'include',
          }
        );

        const monthlyData = await monthlyResponse.json();
        
        if (monthlyResponse.ok && !monthlyData.error) {
          monthlyTargetsAccess = true;
          console.log('✅ Monthly targets model accessible');
        } else {
          errorMessages.push(`Monthly targets: ${monthlyData.error?.data?.message || 'Access denied'}`);
          console.log('❌ Monthly targets model not accessible:', monthlyData.error);
        }
      } catch (error) {
        errorMessages.push(`Monthly targets: ${error}`);
        console.log('❌ Monthly targets model error:', error);
      }

    } catch (error) {
      errorMessages.push(`General error: ${error}`);
      console.log('❌ General model test error:', error);
    }

    return {
      dailyTargetsAccess,
      monthlyTargetsAccess,
      errorMessages,
    };
  }

  /**
   * Fetch daily targets from Odoo server
   */
  async fetchDailyTargets(): Promise<DailyTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      // Get current date for filtering - use Odoo's date format (YYYY-MM-DD)
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      
      // Odoo stores dates in YYYY-MM-DD format (UTC date only, no time)
      const dateStr = `${year}-${month}-${day}`;

      console.log('📊 Fetching daily targets for UTC date:', dateStr);

      // 1. Fetch daily target headers using proper Odoo date format
      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sale.rep.day.target',
          method: 'search_read',
          args: [
            [['date', '=', dateStr], ['status', '=', 'done']],
            ['id', 'name', 'date', 'status', 'total_target_value']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      console.log('📡 Daily targets search payload:', JSON.stringify(targetsPayload, null, 2));

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sale.rep.day.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      const targetsData = await targetsResponse.json();
      
      if (targetsData.error) {
        console.error('❌ Daily targets API error:', targetsData.error);
        throw new Error(`Daily targets fetch error: ${targetsData.error.data?.message || targetsData.error.message || 'Unknown error'}`);
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched daily targets:', targets.length);

      // If no targets found, try searching without status filter to debug
      if (targets.length === 0) {
        console.log('🔍 No confirmed daily targets found, searching all daily targets for debugging...');
        
        const allTargetsPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sale.rep.day.target',
            method: 'search_read',
            args: [
              [['date', '=', dateStr]], // Search without status filter
              ['id', 'name', 'date', 'status', 'total_target_value']
            ],
            kwargs: { limit: 100 },
          },
          id: new Date().getTime(),
        };

        const allTargetsResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sale.rep.day.target/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(allTargetsPayload),
            credentials: 'include',
          }
        );

        const allTargetsData = await allTargetsResponse.json();
        const allTargets = allTargetsData.result || [];
        
        console.log('🔍 All daily targets for date (any status):', allTargets);
        
        if (allTargets.length > 0) {
          console.warn('⚠️ Found daily targets but they are not confirmed (status != "done")');
          console.warn('⚠️ Target statuses found:', allTargets.map((t: any) => `${t.name}: ${t.status}`));
          console.warn('⚠️ Target dates found:', allTargets.map((t: any) => `${t.name}: ${t.date}`));
        } else {
          console.warn('⚠️ No daily targets found at all for date:', dateStr);
          
          // Try searching for ANY daily targets to see what dates exist
          const anyTargetsPayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'sale.rep.day.target',
              method: 'search_read',
              args: [
                [], // No filters - get all targets
                ['id', 'name', 'date', 'status', 'total_target_value']
              ],
              kwargs: { limit: 10 },
            },
            id: new Date().getTime(),
          };

          const anyTargetsResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/sale.rep.day.target/search_read`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify(anyTargetsPayload),
              credentials: 'include',
            }
          );

          const anyTargetsData = await anyTargetsResponse.json();
          const anyTargets = anyTargetsData.result || [];
          
          console.log('🔍 Sample of ALL daily targets in system:', anyTargets);
          if (anyTargets.length > 0) {
            console.log('📅 Date formats found in system:', anyTargets.map((t: any) => t.date));
          }
        }
      }      // 2. Fetch target lines for each target and store with successful date format
      const enrichedTargets: DailyTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sale.rep.day.target.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['rep_id', 'target_amount']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sale.rep.day.target.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch target lines for target', target.id, ':', linesData.error);
          continue; // Skip this target if lines can't be fetched
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          date: dateStr, // Use the Odoo standard date format
          rep_targets: lines.map((line: any) => ({
            rep_id: Array.isArray(line.rep_id) ? line.rep_id[0] : line.rep_id,
            rep_name: Array.isArray(line.rep_id) ? line.rep_id[1] : 'Unknown Rep',
            target_amount: line.target_amount || 0,
          })),
        });
      }

      console.log('✅ Enriched daily targets with lines:', enrichedTargets.length);
      console.log('📊 Final daily targets data:', JSON.stringify(enrichedTargets, null, 2));
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching daily targets:', error);
      
      // If it's a 404 error, provide a helpful message
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('404')) {
        console.warn('🔧 Daily targets model not found. This might indicate:');
        console.warn('   1. Sales target addon is not installed');
        console.warn('   2. User lacks permissions to access the model');
        console.warn('   3. Model name mismatch');
        console.warn('💡 Falling back to empty targets list');
        return []; // Return empty array instead of throwing
      }
      
      throw error;
    }
  }

  /**
   * Fetch monthly targets from Odoo server
   */
  async fetchMonthlyTargets(): Promise<MonthlyTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      // Get current month/year for filtering
      const today = new Date();
      const currentMonth = (today.getMonth() + 1).toString();
      const currentYear = today.getFullYear().toString();

      console.log('📊 Fetching monthly targets for:', currentYear, currentMonth);

      // 1. Fetch monthly target headers
      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sale.rep.month.target',
          method: 'search_read',
          args: [
            [['year', '=', currentYear], ['month', '=', currentMonth], ['status', '=', 'done']],
            ['id', 'name', 'year', 'month', 'status', 'total_target_amount']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      console.log('📡 Sending monthly targets request to:', `${serverAddress}/web/dataset/call_kw/sale.rep.month.target/search_read`);

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sale.rep.month.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      console.log('📡 Monthly targets response status:', targetsResponse.status);

      const targetsData = await targetsResponse.json();
      console.log('📊 Monthly targets response data:', targetsData);
      
      if (targetsData.error) {
        console.error('❌ Monthly targets API error:', targetsData.error);
        throw new Error(`Monthly targets fetch error: ${targetsData.error.data?.message || targetsData.error.message || 'Unknown error'}`);
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched monthly targets:', targets.length);

      // 2. Fetch target lines for each target
      const enrichedTargets: MonthlyTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sale.rep.target.month.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['user_id', 'target_value']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sale.rep.target.month.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch target lines for monthly target', target.id, ':', linesData.error);
          continue; // Skip this target if lines can't be fetched
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          rep_targets: lines.map((line: any) => ({
            user_id: Array.isArray(line.user_id) ? line.user_id[0] : line.user_id,
            user_name: Array.isArray(line.user_id) ? line.user_id[1] : 'Unknown User',
            target_value: line.target_value || 0,
          })),
        });
      }

      console.log('✅ Enriched monthly targets with lines:', enrichedTargets.length);
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching monthly targets:', error);
      
      // If it's a 404 error, provide a helpful message
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('404')) {
        console.warn('🔧 Monthly targets model not found. This might indicate:');
        console.warn('   1. Sales target addon is not installed');
        console.warn('   2. User lacks permissions to access the model');
        console.warn('   3. Model name mismatch');
        console.warn('💡 Falling back to empty targets list');
        return []; // Return empty array instead of throwing
      }
      
      throw error;
    }
  }

  /**
   * Fetch bill daily targets from Odoo server
   */
  async fetchBillDailyTargets(): Promise<BillTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      console.log('📊 Fetching bill daily targets for date:', dateStr);

      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sales.rep.bill.day.target',
          method: 'search_read',
          args: [
            [['date', '=', dateStr], ['status', '=', 'done']],
            ['id', 'name', 'date', 'status', 'total_target_bill_count']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sales.rep.bill.day.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      const targetsData = await targetsResponse.json();
      
      if (targetsData.error) {
        console.error('❌ Bill daily targets API error:', targetsData.error);
        return [];
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched bill daily targets:', targets.length);

      // Fetch target lines for each target
      const enrichedTargets: BillTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sales.rep.bill.day.target.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['rep_id', 'target_bill_count']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sales.rep.bill.day.target.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch bill target lines for target', target.id);
          continue;
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          date: dateStr,
          rep_targets: lines.map((line: any) => ({
            rep_id: Array.isArray(line.rep_id) ? line.rep_id[0] : line.rep_id,
            rep_name: Array.isArray(line.rep_id) ? line.rep_id[1] : 'Unknown Rep',
            target_bill_count: line.target_bill_count || 0,
          })),
        });
      }

      console.log('✅ Enriched bill daily targets:', enrichedTargets.length);
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching bill daily targets:', error);
      return [];
    }
  }

  /**
   * Fetch bill monthly targets from Odoo server
   */
  async fetchBillMonthlyTargets(): Promise<BillTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      const today = new Date();
      const currentMonth = (today.getMonth() + 1).toString();
      const currentYear = today.getFullYear().toString();

      console.log('📊 Fetching bill monthly targets for:', currentYear, currentMonth);

      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sales.rep.bill.month.target',
          method: 'search_read',
          args: [
            [['year', '=', currentYear], ['month', '=', currentMonth], ['status', '=', 'done']],
            ['id', 'name', 'year', 'month', 'status', 'total_target_count']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sales.rep.bill.month.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      const targetsData = await targetsResponse.json();
      
      if (targetsData.error) {
        console.error('❌ Bill monthly targets API error:', targetsData.error);
        return [];
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched bill monthly targets:', targets.length);

      // Fetch target lines for each target
      const enrichedTargets: BillTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sales.rep.bill.month.target.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['user_id', 'target_bill_count']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sales.rep.bill.month.target.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch bill monthly target lines for target', target.id);
          continue;
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          rep_targets: lines.map((line: any) => ({
            user_id: Array.isArray(line.user_id) ? line.user_id[0] : line.user_id,
            user_name: Array.isArray(line.user_id) ? line.user_id[1] : 'Unknown User',
            target_bill_count: line.target_bill_count || 0,
          })),
        });
      }

      console.log('✅ Enriched bill monthly targets:', enrichedTargets.length);
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching bill monthly targets:', error);
      return [];
    }
  }

  /**
   * Fetch SKU daily targets from Odoo server
   */
  async fetchSKUDailyTargets(): Promise<SKUTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      console.log('📊 Fetching SKU daily targets for date:', dateStr);

      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sku.day.target',
          method: 'search_read',
          args: [
            [['date', '=', dateStr], ['status', '=', 'done']],
            ['id', 'name', 'date', 'status', 'total_target_value']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sku.day.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      const targetsData = await targetsResponse.json();
      
      if (targetsData.error) {
        console.error('❌ SKU daily targets API error:', targetsData.error);
        return [];
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched SKU daily targets:', targets.length);

      // Fetch target lines for each target
      const enrichedTargets: SKUTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sku.day.target.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['rep_id', 'target_amount']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sku.day.target.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch SKU target lines for target', target.id);
          continue;
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          date: dateStr,
          rep_targets: lines.map((line: any) => ({
            rep_id: Array.isArray(line.rep_id) ? line.rep_id[0] : line.rep_id,
            rep_name: Array.isArray(line.rep_id) ? line.rep_id[1] : 'Unknown Rep',
            target_amount: line.target_amount || 0,
          })),
        });
      }

      console.log('✅ Enriched SKU daily targets:', enrichedTargets.length);
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching SKU daily targets:', error);
      return [];
    }
  }

  /**
   * Fetch SKU monthly targets from Odoo server
   */
  async fetchSKUMonthlyTargets(): Promise<SKUTarget[]> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      const today = new Date();
      const currentMonth = (today.getMonth() + 1).toString();
      const currentYear = today.getFullYear().toString();

      console.log('📊 Fetching SKU monthly targets for:', currentYear, currentMonth);

      const targetsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sku.monthly.target',
          method: 'search_read',
          args: [
            [['year', '=', currentYear], ['month', '=', currentMonth], ['status', '=', 'done']],
            ['id', 'name', 'year', 'month', 'status', 'total_target_amount']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const targetsResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/sku.monthly.target/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(targetsPayload),
          credentials: 'include',
        }
      );

      const targetsData = await targetsResponse.json();
      
      if (targetsData.error) {
        console.error('❌ SKU monthly targets API error:', targetsData.error);
        return [];
      }

      const targets = targetsData.result || [];
      console.log('✅ Fetched SKU monthly targets:', targets.length);

      // Fetch target lines for each target
      const enrichedTargets: SKUTarget[] = [];
      
      for (const target of targets) {
        const linesPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'sku.monthly.target.line',
            method: 'search_read',
            args: [
              [['target_id', '=', target.id]],
              ['user_id', 'target_value']
            ],
            kwargs: { limit: 200 },
          },
          id: new Date().getTime(),
        };

        const linesResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/sku.monthly.target.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(linesPayload),
            credentials: 'include',
          }
        );

        const linesData = await linesResponse.json();
        
        if (linesData.error) {
          console.warn('⚠️ Could not fetch SKU monthly target lines for target', target.id);
          continue;
        }

        const lines = linesData.result || [];

        enrichedTargets.push({
          ...target,
          rep_targets: lines.map((line: any) => ({
            rep_id: Array.isArray(line.user_id) ? line.user_id[0] : line.user_id,
            rep_name: Array.isArray(line.user_id) ? line.user_id[1] : 'Unknown User',
            target_amount: line.target_value || 0,
          })),
        });
      }

      console.log('✅ Enriched SKU monthly targets:', enrichedTargets.length);
      console.log('📊 SKU monthly targets details:', enrichedTargets.map(t => ({
        id: t.id,
        name: t.name,
        rep_targets: t.rep_targets?.map(rt => ({ rep_id: rt.rep_id, target_amount: rt.target_amount }))
      })));
      return enrichedTargets;
    } catch (error) {
      console.error('❌ Error fetching SKU monthly targets:', error);
      return [];
    }
  }

  /**
   * Fetch current user's sales achievement data
   */
  async fetchSalesAchievement(): Promise<SalesAchievement> {
    try {
      const { serverAddress, session_id, userId } = await this.getSessionInfo();
      
      const today = new Date();
      const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      const currentMonth = (today.getMonth() + 1).toString();
      const currentYear = today.getFullYear().toString();
      
      // Format date to match whatever format worked for daily targets
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      const year = today.getFullYear();
      
      // Use Odoo standard UTC date format (YYYY-MM-DD)
      const dateStr = `${year}-${month}-${day}`;

      console.log('📈 Fetching sales achievement for user:', userId);
      console.log('📅 Date filters:', {
        dateStr,
        currentYear,
        currentMonth,
        startOfDay: startOfDay.toISOString(),
        startOfMonth: startOfMonth.toISOString()
      });

      // 1. Get daily achievement
      const dailyOrdersPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [
            [
              ['create_uid', '=', userId],
              ['date_order', '>=', startOfDay.toISOString()],
              ['state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['amount_total']
          ],
          kwargs: { limit: 1000 },
        },
        id: new Date().getTime(),
      };

      // 2. Get monthly achievement
      const monthlyOrdersPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [
            [
              ['create_uid', '=', userId],
              ['date_order', '>=', startOfMonth.toISOString()],
              ['state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['amount_total']
          ],
          kwargs: { limit: 5000 },
        },
        id: new Date().getTime(),
      };

      const [dailyResponse, monthlyResponse] = await Promise.all([
        fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(dailyOrdersPayload),
          credentials: 'include',
        }),
        fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(monthlyOrdersPayload),
          credentials: 'include',
        }),
      ]);

      const [dailyData, monthlyData] = await Promise.all([
        dailyResponse.json(),
        monthlyResponse.json(),
      ]);

      // Calculate achievements
      const dailyOrders = dailyData.result || [];
      const monthlyOrders = monthlyData.result || [];

      console.log('📊 Daily orders found:', dailyOrders.length);
      console.log('📊 Monthly orders found:', monthlyOrders.length);
      console.log('💰 Daily orders data:', dailyOrders);
      console.log('💰 Monthly orders data:', monthlyOrders);

      const dailyAchievement = dailyOrders.reduce((sum: number, order: any) => sum + (order.amount_total || 0), 0);
      const monthlyAchievement = monthlyOrders.reduce((sum: number, order: any) => sum + (order.amount_total || 0), 0);

      console.log('💰 Calculated daily achievement:', dailyAchievement);
      console.log('💰 Calculated monthly achievement:', monthlyAchievement);

      // Get targets for current user using Odoo standard date format
      const dailyTarget = this.getUserDailyTarget(userId, dateStr);
      const monthlyTarget = this.getUserMonthlyTarget(userId, currentYear, currentMonth);

      // Show actual target values instead of using defaults for debugging
      console.log('🎯 Raw daily target from addon:', dailyTarget);
      console.log('🎯 Raw monthly target from addon:', monthlyTarget);

      const achievementData: SalesAchievement = {
        daily_achievement: dailyAchievement,
        monthly_achievement: monthlyAchievement,
        daily_target: dailyTarget > 0 ? dailyTarget : 0, // Don't use defaults, show real values
        monthly_target: monthlyTarget > 0 ? monthlyTarget : 0, // Don't use defaults, show real values
        achievement_percentage_daily: dailyTarget > 0 ? (dailyAchievement / dailyTarget) * 100 : 0,
        achievement_percentage_monthly: monthlyTarget > 0 ? (monthlyAchievement / monthlyTarget) * 100 : 0,
      };

      console.log('✅ Final sales achievement data:', achievementData);
      
      // Log if no targets found
      if (dailyTarget === 0) {
        console.warn('⚠️ No daily target found for user', userId, 'on date:', dateStr);
      }
      if (monthlyTarget === 0) {
        console.warn('⚠️ No monthly target found for user', userId, 'for', currentYear, currentMonth);
      }
      
      return achievementData;
    } catch (error) {
      console.error('❌ Error fetching sales achievement:', error);
      throw error;
    }
  }

  /**
   * Get daily target for specific user and date
   */
  private getUserDailyTarget(userId: number, date: string): number {
    console.log('🔍 Looking for daily target for user:', userId, 'date:', date);
    console.log('📊 Available daily targets:', this.cachedDailyTargets.length);
    console.log('📊 Daily targets data:', JSON.stringify(this.cachedDailyTargets, null, 2));
    
    const target = this.cachedDailyTargets.find(t => t.date === date);
    console.log('🎯 Found target for date:', target);
    
    if (!target) {
      console.log('❌ No target found for date:', date);
      console.log('📅 Available dates in cache:', this.cachedDailyTargets.map(t => t.date));
      return 0;
    }

    console.log('👥 Target rep_targets:', target.rep_targets);
    if (target.rep_targets) {
      console.log('👥 Individual rep_targets:');
      target.rep_targets.forEach((rt, index) => {
        console.log(`  [${index}] rep_id: ${rt.rep_id} (type: ${typeof rt.rep_id}), target_amount: ${rt.target_amount}`);
      });
    }
    
    console.log('🔍 Looking for user ID:', userId, '(type:', typeof userId, ')');
    const userTarget = target.rep_targets.find(rt => rt.rep_id === userId);
    console.log('🎯 User target found:', userTarget);
    
    const targetAmount = userTarget ? userTarget.target_amount : 0;
    console.log('💰 Final daily target amount:', targetAmount);
    
    return targetAmount;
  }

  /**
   * Get monthly target for specific user, year, and month
   */
  private getUserMonthlyTarget(userId: number, year: string, month: string): number {
    console.log('🔍 Looking for monthly target for user:', userId, 'year:', year, 'month:', month);
    console.log('📊 Available monthly targets:', this.cachedMonthlyTargets.length);
    
    const target = this.cachedMonthlyTargets.find(t => t.year === year && t.month === month);
    console.log('🎯 Found monthly target for period:', target);
    
    if (!target) {
      console.log('❌ No monthly target found for:', year, month);
      return 0;
    }

    console.log('👥 Monthly target rep_targets:', target.rep_targets);
    const userTarget = target.rep_targets.find(rt => rt.user_id === userId);
    console.log('🎯 User monthly target found:', userTarget);
    
    const targetAmount = userTarget ? userTarget.target_value : 0;
    console.log('💰 Final monthly target amount:', targetAmount);
    
    return targetAmount;
  }

  /**
   * Sync all target data with server and cache offline
   */
  async syncTargetData(): Promise<void> {
    try {
      console.log('🔄 Syncing all target data with server...');

      // First test if comprehensive models are accessible
      const comprehensiveAccess = await this.testComprehensiveModelAccess();
      
      console.log('📊 Available target models:', {
        salesDaily: comprehensiveAccess.salesDailyAccess,
        salesMonthly: comprehensiveAccess.salesMonthlyAccess,
        billDaily: comprehensiveAccess.billDailyAccess,
        billMonthly: comprehensiveAccess.billMonthlyAccess,
        skuDaily: comprehensiveAccess.skuDailyAccess,
        skuMonthly: comprehensiveAccess.skuMonthlyAccess,
      });

      // Check if we have at least some models available
      const hasAnyModel = comprehensiveAccess.salesDailyAccess || 
                         comprehensiveAccess.salesMonthlyAccess ||
                         comprehensiveAccess.billDailyAccess ||
                         comprehensiveAccess.billMonthlyAccess ||
                         comprehensiveAccess.skuDailyAccess ||
                         comprehensiveAccess.skuMonthlyAccess;
      
      if (!hasAnyModel) {
        console.warn('⚠️ No target models are accessible. This might indicate:');
        console.warn('   1. Target addons are not installed on the server');
        console.warn('   2. User lacks proper permissions');
        console.warn('   3. Models are not properly configured');
        console.warn('💡 Error details:', comprehensiveAccess.errorMessages);
        console.warn('💡 Providing fallback default targets...');
        
        // Provide default targets so the app doesn't break
        this.cachedDailyTargets = [];
        this.cachedMonthlyTargets = [];
        this.cachedBillDailyTargets = [];
        this.cachedBillMonthlyTargets = [];
        this.cachedSKUDailyTargets = [];
        this.cachedSKUMonthlyTargets = [];
        
        await this.saveToLocalStorage();
        return; // Exit early with empty targets
      }

      // Fetch all target types
      const targetPromises: Promise<any>[] = [];
      
      // Sales targets
      if (comprehensiveAccess.salesDailyAccess) {
        targetPromises.push(this.fetchDailyTargets());
      } else {
        console.log('⚠️ Sales daily targets not available, using empty array');
        targetPromises.push(Promise.resolve([])); // Empty daily targets
      }
      
      if (comprehensiveAccess.salesMonthlyAccess) {
        targetPromises.push(this.fetchMonthlyTargets());
      } else {
        console.log('⚠️ Sales monthly targets not available, using empty array');
        targetPromises.push(Promise.resolve([])); // Empty monthly targets
      }

      // Bill targets (with graceful error handling)
      targetPromises.push(
        this.fetchBillDailyTargets().catch(error => {
          const errorMsg = error instanceof Error ? error.message : String(error);
          if (errorMsg.includes('404') || errorMsg.includes('Not Found') || errorMsg.includes('sales.rep.bill.day.target')) {
            console.warn('⚠️ Bill daily targets addon not installed:', errorMsg);
          } else {
            console.warn('⚠️ Bill daily targets not available:', errorMsg);
          }
          return [];
        })
      );
      
      targetPromises.push(
        this.fetchBillMonthlyTargets().catch(error => {
          const errorMsg = error instanceof Error ? error.message : String(error);
          if (errorMsg.includes('404') || errorMsg.includes('Not Found') || errorMsg.includes('sales.rep.bill.month.target')) {
            console.warn('⚠️ Bill monthly targets addon not installed:', errorMsg);
          } else {
            console.warn('⚠️ Bill monthly targets not available:', errorMsg);
          }
          return [];
        })
      );

      // SKU targets (with graceful error handling)
      targetPromises.push(
        this.fetchSKUDailyTargets().catch(error => {
          const errorMsg = error instanceof Error ? error.message : String(error);
          if (errorMsg.includes('404') || errorMsg.includes('Not Found') || errorMsg.includes('sku.day.target')) {
            console.warn('⚠️ SKU daily targets addon not installed:', errorMsg);
          } else {
            console.warn('⚠️ SKU daily targets not available:', errorMsg);
          }
          return [];
        })
      );
      
      targetPromises.push(
        this.fetchSKUMonthlyTargets().catch(error => {
          const errorMsg = error instanceof Error ? error.message : String(error);
          if (errorMsg.includes('404') || errorMsg.includes('Not Found') || errorMsg.includes('sku.monthly.target')) {
            console.warn('⚠️ SKU monthly targets addon not installed:', errorMsg);
          } else {
            console.warn('⚠️ SKU monthly targets not available:', errorMsg);
          }
          return [];
        })
      );

      const [
        dailyTargets, 
        monthlyTargets,
        billDailyTargets,
        billMonthlyTargets,
        skuDailyTargets,
        skuMonthlyTargets
      ] = await Promise.all(targetPromises);

      // Cache all target types
      this.cachedDailyTargets = dailyTargets;
      this.cachedMonthlyTargets = monthlyTargets;
      this.cachedBillDailyTargets = billDailyTargets;
      this.cachedBillMonthlyTargets = billMonthlyTargets;
      this.cachedSKUDailyTargets = skuDailyTargets;
      this.cachedSKUMonthlyTargets = skuMonthlyTargets;

      await this.saveToLocalStorage();
      console.log('✅ All target data sync completed successfully:', {
        salesDaily: dailyTargets.length,
        salesMonthly: monthlyTargets.length,
        billDaily: billDailyTargets.length,
        billMonthly: billMonthlyTargets.length,
        skuDaily: skuDailyTargets.length,
        skuMonthly: skuMonthlyTargets.length,
      });
    } catch (error) {
      console.error('❌ Error syncing target data:', error);
      
      // Don't throw error, just log it and continue with empty targets
      console.warn('💡 Continuing with empty targets to prevent app crashes');
      this.cachedDailyTargets = [];
      this.cachedMonthlyTargets = [];
      this.cachedBillDailyTargets = [];
      this.cachedBillMonthlyTargets = [];
      this.cachedSKUDailyTargets = [];
      this.cachedSKUMonthlyTargets = [];
      await this.saveToLocalStorage();
    }
  }

  /**
   * Get cached sales achievement (for offline use)
   */
  async getCachedSalesAchievement(): Promise<SalesAchievement | null> {
    try {
      const cachedData = await AsyncStorage.getItem('sales_achievement_cache');
      return cachedData ? JSON.parse(cachedData) : null;
    } catch (error) {
      console.error('❌ Error getting cached sales achievement:', error);
      return null;
    }
  }

  /**
   * Cache sales achievement data
   */
  async cacheSalesAchievement(achievementData: SalesAchievement): Promise<void> {
    try {
      await AsyncStorage.setItem('sales_achievement_cache', JSON.stringify(achievementData));
      console.log('💾 Sales achievement cached successfully');
    } catch (error) {
      console.error('❌ Error caching sales achievement:', error);
    }
  }

  /**
   * Get last sync timestamp
   */
  getLastSyncTimestamp(): string | null {
    return this.lastSyncTimestamp;
  }

  /**
   * Check if targets data needs refresh (older than 1 hour)
   */
  needsRefresh(): boolean {
    if (!this.lastSyncTimestamp) return true;
    
    const lastSync = new Date(this.lastSyncTimestamp);
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    return lastSync < oneHourAgo;
  }

  /**
   * Fetch comprehensive achievement data for current user (sales, bill count, and SKU)
   */
  async fetchComprehensiveAchievement(): Promise<ComprehensiveAchievement> {
    try {
      console.log('📊 Fetching comprehensive achievement data...');

      // Fetch all achievement types
      const [salesAchievement, billAchievement, skuAchievement] = await Promise.all([
        this.fetchSalesAchievement(),
        this.fetchBillAchievement(),
        this.fetchSKUAchievement(),
      ]);

      const comprehensiveAchievement: ComprehensiveAchievement = {
        // Sales Value Achievement
        sales_daily_achievement: salesAchievement.daily_achievement,
        sales_monthly_achievement: salesAchievement.monthly_achievement,
        sales_daily_target: salesAchievement.daily_target,
        sales_monthly_target: salesAchievement.monthly_target,
        sales_achievement_percentage_daily: salesAchievement.achievement_percentage_daily,
        sales_achievement_percentage_monthly: salesAchievement.achievement_percentage_monthly,
        
        // Bill Count Achievement
        bill_daily_achievement: billAchievement.daily_achievement,
        bill_monthly_achievement: billAchievement.monthly_achievement,
        bill_daily_target: billAchievement.daily_target,
        bill_monthly_target: billAchievement.monthly_target,
        bill_achievement_percentage_daily: billAchievement.achievement_percentage_daily,
        bill_achievement_percentage_monthly: billAchievement.achievement_percentage_monthly,
        
        // SKU Value Achievement
        sku_daily_achievement: skuAchievement.daily_achievement,
        sku_monthly_achievement: skuAchievement.monthly_achievement,
        sku_daily_target: skuAchievement.daily_target,
        sku_monthly_target: skuAchievement.monthly_target,
        sku_achievement_percentage_daily: skuAchievement.achievement_percentage_daily,
        sku_achievement_percentage_monthly: skuAchievement.achievement_percentage_monthly,
      };

      console.log('✅ Comprehensive achievement data fetched:', comprehensiveAchievement);

      return comprehensiveAchievement;
    } catch (error) {
      console.error('❌ Error fetching comprehensive achievement:', error);
      
      // Return default achievement structure
      return {
        // Sales Value Achievement
        sales_daily_achievement: 0,
        sales_monthly_achievement: 0,
        sales_daily_target: 0,
        sales_monthly_target: 0,
        sales_achievement_percentage_daily: 0,
        sales_achievement_percentage_monthly: 0,
        
        // Bill Count Achievement
        bill_daily_achievement: 0,
        bill_monthly_achievement: 0,
        bill_daily_target: 0,
        bill_monthly_target: 0,
        bill_achievement_percentage_daily: 0,
        bill_achievement_percentage_monthly: 0,
        
        // SKU Value Achievement
        sku_daily_achievement: 0,
        sku_monthly_achievement: 0,
        sku_daily_target: 0,
        sku_monthly_target: 0,
        sku_achievement_percentage_daily: 0,
        sku_achievement_percentage_monthly: 0,
      };
    }
  }

  /**
   * Fetch bill count achievement data for current user
   */
  async fetchBillAchievement(): Promise<SalesAchievement> {
    try {
      const { userId } = await this.getSessionInfo();
      
      // Get today's date info
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      console.log('📊 Fetching bill achievement for user:', userId, 'date:', dateStr);

      // Fetch bill targets
      const [dailyTargets, monthlyTargets] = await Promise.all([
        this.fetchBillDailyTargets(),
        this.fetchBillMonthlyTargets(),
      ]);

      // Calculate actual bill counts (this needs to be implemented based on your sales data)
      const dailyBillCount = await this.calculateDailyBillCount();
      const monthlyBillCount = await this.calculateMonthlyBillCount();

      // Find user's targets
      const dailyTarget = this.findUserBillTarget(dailyTargets, userId);
      const monthlyTarget = this.findUserBillTarget(monthlyTargets, userId);

      const achievement: SalesAchievement = {
        daily_achievement: dailyBillCount,
        monthly_achievement: monthlyBillCount,
        daily_target: dailyTarget,
        monthly_target: monthlyTarget,
        achievement_percentage_daily: dailyTarget > 0 ? (dailyBillCount / dailyTarget) * 100 : 0,
        achievement_percentage_monthly: monthlyTarget > 0 ? (monthlyBillCount / monthlyTarget) * 100 : 0,
      };

      console.log('✅ Bill achievement calculated:', achievement);
      return achievement;
    } catch (error) {
      console.error('❌ Error fetching bill achievement:', error);
      return {
        daily_achievement: 0, 
        monthly_achievement: 0, 
        daily_target: 0, 
        monthly_target: 0, 
        achievement_percentage_daily: 0,
        achievement_percentage_monthly: 0
      };
    }
  }

  /**
   * Fetch SKU achievement data for current user
   */
  async fetchSKUAchievement(): Promise<SalesAchievement> {
    try {
      const { userId } = await this.getSessionInfo();
      
      // Get today's date info
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      console.log('📊 Fetching SKU achievement for user:', userId, 'date:', dateStr);

      // Fetch SKU targets
      const [dailyTargets, monthlyTargets] = await Promise.all([
        this.fetchSKUDailyTargets(),
        this.fetchSKUMonthlyTargets(),
      ]);

      // Calculate actual SKU values (this needs to be implemented based on your sales data)
      const dailySKUValue = await this.calculateDailySKUValue();
      const monthlySKUValue = await this.calculateMonthlySKUValue();

      // Find user's targets
      const dailyTarget = this.findUserSKUTarget(dailyTargets, userId);
      const monthlyTarget = this.findUserSKUTarget(monthlyTargets, userId);

      const achievement: SalesAchievement = {
        daily_achievement: dailySKUValue,
        monthly_achievement: monthlySKUValue,
        daily_target: dailyTarget,
        monthly_target: monthlyTarget,
        achievement_percentage_daily: dailyTarget > 0 ? (dailySKUValue / dailyTarget) * 100 : 0,
        achievement_percentage_monthly: monthlyTarget > 0 ? (monthlySKUValue / monthlyTarget) * 100 : 0,
      };

      console.log('✅ SKU achievement calculated:', achievement);
      return achievement;
    } catch (error) {
      console.error('❌ Error fetching SKU achievement:', error);
      return {
        daily_achievement: 0, 
        monthly_achievement: 0, 
        daily_target: 0, 
        monthly_target: 0, 
        achievement_percentage_daily: 0,
        achievement_percentage_monthly: 0
      };
    }
  }

  /**
   * Helper method to find user's bill target from targets array
   */
  private findUserBillTarget(targets: BillTarget[], userId: number): number {
    for (const target of targets) {
      const userTarget = target.rep_targets?.find(
        (rt: any) => (rt.rep_id === userId || rt.user_id === userId)
      );
      if (userTarget) {
        return userTarget.target_bill_count || 0;
      }
    }
    return 0;
  }

  /**
   * Helper method to find user's SKU target from targets array
   */
  private findUserSKUTarget(targets: SKUTarget[], userId: number): number {
    console.log('🔍 Finding SKU target for user:', userId);
    console.log('📊 Available targets:', targets.length);
    
    for (const target of targets) {
      console.log('🎯 Checking target:', target.id, 'with rep_targets:', target.rep_targets?.length);
      const userTarget = target.rep_targets?.find(
        (rt: any) => rt.rep_id === userId
      );
      if (userTarget) {
        console.log('✅ Found SKU target for user:', userId, 'amount:', userTarget.target_amount);
        return userTarget.target_amount || 0;
      }
    }
    console.log('❌ No SKU target found for user:', userId);
    return 0;
  }

  /**
   * Calculate daily bill count - placeholder implementation
   * TODO: Implement based on your sales order counting logic
   */
  private async calculateDailyBillCount(): Promise<number> {
    try {
      const { serverAddress, session_id, userId } = await this.getSessionInfo();
      
      const today = new Date();
      const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      const ordersPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_count',
          args: [
            [
              ['create_uid', '=', userId],
              ['date_order', '>=', startOfDay.toISOString()],
              ['state', 'in', ['paid', 'done', 'invoiced']],
            ]
          ],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_count`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(ordersPayload),
          credentials: 'include',
        }
      );

      const data = await response.json();
      
      if (data.error) {
        console.error('❌ Error counting daily bills:', data.error);
        return 0;
      }

      const billCount = data.result || 0;
      console.log('📊 Daily bill count:', billCount);
      return billCount;
    } catch (error) {
      console.error('❌ Error calculating daily bill count:', error);
      return 0;
    }
  }

  /**
   * Calculate monthly bill count - placeholder implementation
   * TODO: Implement based on your sales order counting logic
   */
  private async calculateMonthlyBillCount(): Promise<number> {
    try {
      const { serverAddress, session_id, userId } = await this.getSessionInfo();
      
      const today = new Date();
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

      const ordersPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_count',
          args: [
            [
              ['create_uid', '=', userId],
              ['date_order', '>=', startOfMonth.toISOString()],
              ['state', 'in', ['paid', 'done', 'invoiced']],
            ]
          ],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/search_count`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(ordersPayload),
          credentials: 'include',
        }
      );

      const data = await response.json();
      
      if (data.error) {
        console.error('❌ Error counting monthly bills:', data.error);
        return 0;
      }

      const billCount = data.result || 0;
      console.log('📊 Monthly bill count:', billCount);
      return billCount;
    } catch (error) {
      console.error('❌ Error calculating monthly bill count:', error);
      return 0;
    }
  }

  /**
   * Calculate daily SKU value using new formula:
   * sku_value = total number of unique items sold by the user / number of unique items sold by all shops
   */
  private async calculateDailySKUValue(): Promise<number> {
    try {
      const { serverAddress, session_id, userId } = await this.getSessionInfo();
      
      const today = new Date();
      const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      // 1. Get unique products sold by current user today
      const userOrderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [
              ['order_id.create_uid', '=', userId],
              ['order_id.date_order', '>=', startOfDay.toISOString()],
              ['order_id.state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['product_id']
          ],
          kwargs: { limit: 5000 },
        },
        id: new Date().getTime(),
      };

      const userResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(userOrderLinesPayload),
          credentials: 'include',
        }
      );

      const userData = await userResponse.json();
      
      if (userData.error) {
        console.error('❌ Error fetching user daily SKU data:', userData.error);
        return 0;
      }

      // Get unique product IDs sold by user
      const userOrderLines = userData.result || [];
      const uniqueUserProducts = new Set(
        userOrderLines.map((line: any) => 
          Array.isArray(line.product_id) ? line.product_id[0] : line.product_id
        ).filter((id: any) => id)
      );

      console.log('📊 Unique products sold by user today:', uniqueUserProducts.size);

      // 2. Get unique products sold by ALL users/shops today
      const allOrderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [
              ['order_id.date_order', '>=', startOfDay.toISOString()],
              ['order_id.state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['product_id']
          ],
          kwargs: { limit: 10000 },
        },
        id: new Date().getTime(),
      };

      const allResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(allOrderLinesPayload),
          credentials: 'include',
        }
      );

      const allData = await allResponse.json();
      
      if (allData.error) {
        console.error('❌ Error fetching all shops daily SKU data:', allData.error);
        return 0;
      }

      // Get unique product IDs sold by all shops
      const allOrderLines = allData.result || [];
      const uniqueAllProducts = new Set(
        allOrderLines.map((line: any) => 
          Array.isArray(line.product_id) ? line.product_id[0] : line.product_id
        ).filter((id: any) => id)
      );

      console.log('📊 Unique products sold by all shops today:', uniqueAllProducts.size);

      // 3. Calculate SKU value using the new formula
      const skuValue = uniqueAllProducts.size > 0 
        ? (uniqueUserProducts.size / uniqueAllProducts.size) * 100 // Convert to percentage
        : 0;
      
      console.log('📊 Daily SKU value (user unique/all unique * 100):', skuValue);
      console.log('📊 Formula: ', uniqueUserProducts.size, '/', uniqueAllProducts.size, '* 100 =', skuValue);
      
      return skuValue;
    } catch (error) {
      console.error('❌ Error calculating daily SKU value:', error);
      return 0;
    }
  }

  /**
   * Calculate monthly SKU value using new formula:
   * sku_value = total number of unique items sold by the user / number of unique items sold by all shops
   */
  private async calculateMonthlySKUValue(): Promise<number> {
    try {
      const { serverAddress, session_id, userId } = await this.getSessionInfo();
      
      const today = new Date();
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

      // 1. Get unique products sold by current user this month
      const userOrderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [
              ['order_id.create_uid', '=', userId],
              ['order_id.date_order', '>=', startOfMonth.toISOString()],
              ['order_id.state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['product_id']
          ],
          kwargs: { limit: 10000 },
        },
        id: new Date().getTime(),
      };

      const userResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(userOrderLinesPayload),
          credentials: 'include',
        }
      );

      const userData = await userResponse.json();
      
      if (userData.error) {
        console.error('❌ Error fetching user monthly SKU data:', userData.error);
        return 0;
      }

      // Get unique product IDs sold by user
      const userOrderLines = userData.result || [];
      const uniqueUserProducts = new Set(
        userOrderLines.map((line: any) => 
          Array.isArray(line.product_id) ? line.product_id[0] : line.product_id
        ).filter((id: any) => id)
      );

      console.log('📊 Unique products sold by user this month:', uniqueUserProducts.size);

      // 2. Get unique products sold by ALL users/shops this month
      const allOrderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [
              ['order_id.date_order', '>=', startOfMonth.toISOString()],
              ['order_id.state', 'in', ['paid', 'done', 'invoiced']],
            ],
            ['product_id']
          ],
          kwargs: { limit: 20000 },
        },
        id: new Date().getTime(),
      };

      const allResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(allOrderLinesPayload),
          credentials: 'include',
        }
      );

      const allData = await allResponse.json();
      
      if (allData.error) {
        console.error('❌ Error fetching all shops monthly SKU data:', allData.error);
        return 0;
      }

      // Get unique product IDs sold by all shops
      const allOrderLines = allData.result || [];
      const uniqueAllProducts = new Set(
        allOrderLines.map((line: any) => 
          Array.isArray(line.product_id) ? line.product_id[0] : line.product_id
        ).filter((id: any) => id)
      );

      console.log('📊 Unique products sold by all shops this month:', uniqueAllProducts.size);

      // 3. Calculate SKU value using the new formula
      const skuValue = uniqueAllProducts.size > 0 
        ? (uniqueUserProducts.size / uniqueAllProducts.size) * 100 // Convert to percentage
        : 0;
      
      console.log('📊 Monthly SKU value (user unique/all unique * 100):', skuValue);
      console.log('📊 Formula: ', uniqueUserProducts.size, '/', uniqueAllProducts.size, '* 100 =', skuValue);
      
      return skuValue;
    } catch (error) {
      console.error('❌ Error calculating monthly SKU value:', error);
      return 0;
    }
  }

  /**
   * Get comprehensive cached achievement data (combines sales, bill, and SKU achievements)
   */
  async getCachedComprehensiveAchievement(): Promise<ComprehensiveAchievement | null> {
    try {
      const cachedData = await AsyncStorage.getItem('comprehensive_achievement_cache');
      return cachedData ? JSON.parse(cachedData) : null;
    } catch (error) {
      console.error('❌ Error getting cached comprehensive achievement:', error);
      return null;
    }
  }

  /**
   * Cache comprehensive achievement data
   */
  async cacheComprehensiveAchievement(achievementData: ComprehensiveAchievement): Promise<void> {
    try {
      await AsyncStorage.setItem('comprehensive_achievement_cache', JSON.stringify(achievementData));
      console.log('💾 Comprehensive achievement cached successfully');
    } catch (error) {
      console.error('❌ Error caching comprehensive achievement:', error);
    }
  }

  /**
   * Get installation status and instructions for target addons
   */
  async getAddonInstallationStatus(): Promise<{
    hasBasicTargets: boolean;
    hasBillTargets: boolean;
    hasSKUTargets: boolean;
    installationInstructions: string[];
    troubleshootingSteps: string[];
  }> {
    const access = await this.testComprehensiveModelAccess();
    
    const hasBasicTargets = access.salesDailyAccess || access.salesMonthlyAccess;
    const hasBillTargets = access.billDailyAccess || access.billMonthlyAccess;
    const hasSKUTargets = access.skuDailyAccess || access.skuMonthlyAccess;

    const installationInstructions = [
      '📋 POS Comprehensive Targets Setup:',
      '',
      '1. Install the pos_sales_value_target addon:',
      '   - Go to Odoo Apps menu',
      '   - Search for "POS Sales Value Target"',
      '   - Click Install',
      '',
      '2. Restart your Odoo server after installation',
      '',
      '3. Configure targets:',
      '   - Go to Sales → Configuration → Sales Targets',
      '   - Create daily and monthly targets for:',
      '     • Sales Value Targets (💰)',
      '     • Bill Count Targets (📋)', 
      '     • SKU Value Targets (📦)',
      '',
      '4. Assign targets to users:',
      '   - Add target lines for each sales rep',
      '   - Set appropriate target values',
      '   - Confirm the targets (change status to "Confirmed")',
      '',
      '5. Restart this mobile app to sync new targets',
    ];

    const troubleshootingSteps = [
      '🔧 Troubleshooting Target Issues:',
      '',
      'If targets are not showing:',
      '• Verify addon installation in Odoo Apps',
      '• Check user permissions for target models',
      '• Ensure targets are created and confirmed',
      '• Restart Odoo server after installing addon',
      '• Clear app cache and re-sync',
      '',
      'Current Model Status:',
      `• Sales Daily Targets: ${access.salesDailyAccess ? '✅ Available' : '❌ Not Found'}`,
      `• Sales Monthly Targets: ${access.salesMonthlyAccess ? '✅ Available' : '❌ Not Found'}`,
      `• Bill Daily Targets: ${access.billDailyAccess ? '✅ Available' : '❌ Not Found'}`,
      `• Bill Monthly Targets: ${access.billMonthlyAccess ? '✅ Available' : '❌ Not Found'}`,
      `• SKU Daily Targets: ${access.skuDailyAccess ? '✅ Available' : '❌ Not Found'}`,
      `• SKU Monthly Targets: ${access.skuMonthlyAccess ? '✅ Available' : '❌ Not Found'}`,
    ];

    if (access.errorMessages.length > 0) {
      troubleshootingSteps.push('');
      troubleshootingSteps.push('Error Details:');
      access.errorMessages.forEach(error => {
        troubleshootingSteps.push(`• ${error}`);
      });
    }

    return {
      hasBasicTargets,
      hasBillTargets,
      hasSKUTargets,
      installationInstructions,
      troubleshootingSteps,
    };
  }
}

export default SalesTargetService;
