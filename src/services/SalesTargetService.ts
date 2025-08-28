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
      const [dailyTargets, monthlyTargets, lastSync] = await Promise.all([
        AsyncStorage.getItem('sales_daily_targets'),
        AsyncStorage.getItem('sales_monthly_targets'),
        AsyncStorage.getItem('sales_targets_last_sync'),
      ]);

      this.cachedDailyTargets = dailyTargets ? JSON.parse(dailyTargets) : [];
      this.cachedMonthlyTargets = monthlyTargets ? JSON.parse(monthlyTargets) : [];
      this.lastSyncTimestamp = lastSync;

      console.log('📊 Loaded sales targets from cache:', {
        daily: this.cachedDailyTargets.length,
        monthly: this.cachedMonthlyTargets.length,
        lastSync: this.lastSyncTimestamp,
      });
    } catch (error) {
      console.error('❌ Error loading sales targets from cache:', error);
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
        AsyncStorage.setItem('sales_targets_last_sync', timestamp),
      ]);
      this.lastSyncTimestamp = timestamp;
      console.log('💾 Sales targets saved to cache successfully');
    } catch (error) {
      console.error('❌ Error saving sales targets to cache:', error);
    }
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
      console.log('🔄 Syncing sales target data with server...');

      // First test if models are accessible
      const modelAccess = await this.testModelAccess();
      
      if (!modelAccess.dailyTargetsAccess && !modelAccess.monthlyTargetsAccess) {
        console.warn('⚠️ No target models are accessible. This might indicate:');
        console.warn('   1. Sales target addon is not installed on the server');
        console.warn('   2. User lacks proper permissions');
        console.warn('   3. Models are not properly configured');
        console.warn('💡 Providing fallback default targets...');
        
        // Provide default targets so the app doesn't break
        this.cachedDailyTargets = [];
        this.cachedMonthlyTargets = [];
        
        await this.saveToLocalStorage();
        return; // Exit early with empty targets
      }

      const targetPromises: Promise<any>[] = [];
      
      if (modelAccess.dailyTargetsAccess) {
        targetPromises.push(this.fetchDailyTargets());
      } else {
        targetPromises.push(Promise.resolve([])); // Empty daily targets
      }
      
      if (modelAccess.monthlyTargetsAccess) {
        targetPromises.push(this.fetchMonthlyTargets());
      } else {
        targetPromises.push(Promise.resolve([])); // Empty monthly targets
      }

      const [dailyTargets, monthlyTargets] = await Promise.all(targetPromises);

      this.cachedDailyTargets = dailyTargets;
      this.cachedMonthlyTargets = monthlyTargets;

      await this.saveToLocalStorage();
      console.log('✅ Sales target data sync completed successfully');
    } catch (error) {
      console.error('❌ Error syncing sales target data:', error);
      
      // Don't throw error, just log it and continue with empty targets
      console.warn('💡 Continuing with empty targets to prevent app crashes');
      this.cachedDailyTargets = [];
      this.cachedMonthlyTargets = [];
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
}

export default SalesTargetService;
