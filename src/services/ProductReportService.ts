import AsyncStorage from '@react-native-async-storage/async-storage';
import RNPrint from 'react-native-print';

interface ProductReportData {
  id: number;
  name: string;
  default_code: string;
  barcode: string;
  qty_available: number; // This is BAL (Balance)
  load_quantity: number; // This is LOAD (BAL + SALE + FREE - G.RET)
  sold_quantity: number;
  returned_quantity: number; // Total returns count
  good_returned_quantity: number; // Finished Good returns (G.RET)
  free_issue_quantity: number;
  lst_price: number;
  cost: number;
  category_name: string;
}

interface ProductReportResult {
  success: boolean;
  error?: string;
}

export interface AdvancedStockReportData {
  id: number;
  name: string;
  default_code: string;
  barcode: string;
  loading_qty: number;
  sales_qty: number;
  free_issue_qty: number;
  balance_stock: number;
  refund_non_reusable: number;
  unloading_qty: number;
  difference_qty: number;
  difference_value: number;
  finish_good_qty: number;
  expired_qty: number;
  transport_damage_qty: number;
  production_damage_qty: number;
  other_damage_qty: number;
  unit_price: number;
  customers: { partner_name: string; qty: number }[];
}

class ProductReportService {
  private static instance: ProductReportService;

  static getInstance(): ProductReportService {
    if (!ProductReportService.instance) {
      ProductReportService.instance = new ProductReportService();
    }
    return ProductReportService.instance;
  }

  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string; config_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    const config_id = await AsyncStorage.getItem('config_id');

    if (!serverAddress || !session_id || !config_id) {
      throw new Error('Missing session information');
    }

    return { serverAddress, session_id, config_id };
  }

  private async getSalesRepName(): Promise<string> {
    try {
      const username = await AsyncStorage.getItem('username');
      return username || 'Sales Representative';
    } catch (error) {
      console.error('Error getting sales rep name:', error);
      return 'Unknown Sales Rep';
    }
  }

  private async fetchSessionLocationId(): Promise<number> {
    const { serverAddress, session_id } = await this.getSessionInfo();

    const posSessionId = await AsyncStorage.getItem('pos_session_id');
    if (!posSessionId) {
      console.warn('❌ No POS session ID set, using fallback location');
      return this.getFallbackLocationId();
    }

    try {
      const sessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [[Number(posSessionId)]],
          kwargs: {
            fields: ['config_id'],
          },
        },
        id: new Date().getTime(),
      };

      const sessionRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(sessionPayload),
          credentials: 'include',
        },
      );
      const sessionData = await sessionRes.json();

      if (sessionData.error) {
        console.warn('❌ Odoo session fetch error:', sessionData.error);
        return this.getFallbackLocationId();
      }

      const configId = sessionData.result?.[0]?.config_id?.[0];
      if (!configId) {
        console.warn('❌ No POS config found for session, using fallback location');
        return this.getFallbackLocationId();
      }

      const configPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.config',
          method: 'read',
          args: [[configId]],
          kwargs: {
            fields: ['picking_type_id'],
          },
        },
        id: new Date().getTime(),
      };

      const configRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(configPayload),
          credentials: 'include',
        },
      );
      const configData = await configRes.json();

      if (configData.error) {
        console.warn('❌ Odoo config fetch error:', configData.error);
        return this.getFallbackLocationId();
      }

      const pickingTypeId = configData.result?.[0]?.picking_type_id?.[0];
      if (!pickingTypeId) {
        console.warn('❌ No picking type found for POS config, using fallback location');
        return this.getFallbackLocationId();
      }

      const pickingTypePayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'stock.picking.type',
          method: 'read',
          args: [[pickingTypeId]],
          kwargs: {
            fields: ['default_location_src_id'],
          },
        },
        id: new Date().getTime(),
      };

      const pickingTypeRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(pickingTypePayload),
          credentials: 'include',
        },
      );
      const pickingTypeData = await pickingTypeRes.json();

      if (pickingTypeData.error) {
        console.warn('❌ Odoo picking type fetch error:', pickingTypeData.error);
        return this.getFallbackLocationId();
      }

      const locationId = pickingTypeData.result?.[0]?.default_location_src_id?.[0];
      if (!locationId) {
        console.warn('❌ No stock location found for POS picking type, using fallback location');
        return this.getFallbackLocationId();
      }

      return locationId;
    } catch (error) {
      console.error('❌ Error fetching session location ID:', error);
      return this.getFallbackLocationId();
    }
  }

  private async getFallbackLocationId(): Promise<number> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'stock.location',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name'],
            domain: [['usage', '=', 'internal']],
            limit: 1,
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.location/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      const data = await response.json();
      if (data.result && data.result.length > 0) {
        const fallbackLocationId = data.result[0].id;
        console.log(`✅ Using fallback location ID: ${fallbackLocationId} (${data.result[0].name})`);
        return fallbackLocationId;
      }

      console.warn('⚠️ No stock location found, using default location ID: 8');
      return 8;
    } catch (error) {
      console.error('❌ Error in fallback location fetch:', error);
      return 8;
    }
  }

  private async fetchProductQuantitiesByLocation(
    locationId: number,
    productIds: number[]
  ): Promise<{ [productId: number]: number }> {
    const { serverAddress, session_id } = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.quant',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: ['product_id', 'available_quantity', 'location_id'],
          domain: [
            ['location_id', '=', locationId],
            ['product_id', 'in', productIds],
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/stock.quant/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );
    const data = await response.json();

    const quantities: { [productId: number]: number } = {};
    (data.result || []).forEach((quant: any) => {
      const pid = quant.product_id?.[0];
      if (pid) {
        quantities[pid] = (quantities[pid] || 0) + (quant.available_quantity || 0);
      }
    });

    console.log('🏪 Fetched location-specific quantities:', quantities);
    return quantities;
  }

  private async getMobileAppProducts(): Promise<any[]> {
    try {
      console.log('📱 Loading products from mobile app WatermelonDB...');
      const database = require('../database').default;
      const Product = require('../database/models/Product').default;
      const [dbProducts, allLots] = await Promise.all([
        database.collections.get('products').query().fetch(),
        database.collections.get('product_lots').query().fetch()
      ]);

      console.log('📦 Loaded from WatermelonDB:', {
        products: dbProducts.length,
        lots: allLots.length
      });
      const productQuantityMap: { [productId: number]: number } = {};

      for (const lot of allLots) {
        const productId = (lot as any)._raw.product_id;
        const lotQuantity = (lot as any)._raw.quantity || 0;

        if (productId && lotQuantity > 0) {
          productQuantityMap[productId] = (productQuantityMap[productId] || 0) + lotQuantity;
        }
      }

      console.log('📊 Product quantity map from lots:', Object.keys(productQuantityMap).length, 'products with stock');
      console.log('🔍 Sample product quantities:', Object.entries(productQuantityMap).slice(0, 5).map(([id, qty]) => `${id}: ${qty}`).join(', '));
      const convertedProducts = dbProducts.map((p: any) => {
        const productId = p._raw.odoo_id || p._raw.id;
        const totalQuantityFromLots = productQuantityMap[productId] || 0;
        const originalQty = p._raw.qty_available || 0;
        const finalQuantity = totalQuantityFromLots > 0 ? totalQuantityFromLots : originalQty;

        return {
          id: productId,
          name: p._raw.name || '',
          display_name: p._raw.display_name || '',
          lst_price: p._raw.lst_price || 0,
          standard_price: p._raw.standard_price || 0,
          categ_id: p._raw.categ_id ? JSON.parse(p._raw.categ_id) : null,
          qty_available: finalQuantity,
          original_qty_available: originalQty,
          barcode: p._raw.barcode || '',
          default_code: p._raw.default_code || '',
        };
      });

      console.log('✅ Mobile app products loaded with correct quantities:', convertedProducts.length);
      console.log('📊 Products with stock > 0:', convertedProducts.filter((p: any) => p.qty_available > 0).length);
      console.log('🔍 Sample products with stock:', convertedProducts.filter((p: any) => p.qty_available > 0).slice(0, 3).map((p: any) => `${p.name}: ${p.qty_available}`).join(', '));
      return convertedProducts;

    } catch (error) {
      console.error('❌ Error getting mobile app products from WatermelonDB:', error);
      return [];
    }
  }
  async fetchProductReportData(): Promise<ProductReportData[]> {
    try {
      console.log('📊 Fetching real-time stock report data from Odoo...');
      const { serverAddress, session_id } = await this.getSessionInfo();
      const posSessionId = await AsyncStorage.getItem('pos_session_id');

      if (!posSessionId) {
        throw new Error('No current POS session ID found');
      }

      // 1️⃣ Fetch Session Details (start_at)
      const sessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [[Number(posSessionId)], ['start_at', 'config_id', 'stop_at', 'state']],
          kwargs: {},
        },
        id: Date.now(),
      };

      const sessionRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` },
        body: JSON.stringify(sessionPayload),
      });
      const sessionData = await sessionRes.json();
      const sessionObj = sessionData.result?.[0];
      if (!sessionObj) throw new Error('Could not fetch session details from Odoo');

      const startAtStr = sessionObj.start_at; // UTC string from Odoo
      console.log(`🕒 Session started at (UTC): ${startAtStr}`);

      // 2️⃣ Fetch Location ID
      const locationId = await this.fetchSessionLocationId();
      console.log(`🏪 Current Session Location ID: ${locationId}`);

      // 3️⃣ Fetch All Products (to ensure we have a base list)
      // We use the local products as a template but will fetch all quantities from Odoo
      const mobileProducts = await this.getMobileAppProducts();
      const allProductIds = mobileProducts.map(p => p.id);

      // 4️⃣ Fetch Current Available Balance (BAL) from Odoo
      console.log('⚖️ Fetching real-time BAL (available_quantity) from Odoo...');
      const currentBalances = await this.fetchProductQuantitiesByLocation(locationId, allProductIds);

      // 5️⃣ Fetch Order Lines for Session (SALE, FREE, GOOD_RET)
      console.log('📈 Fetching session order lines for metrics...');
      const productMetrics: { [productId: number]: { sold: number; allReturns: number; goodReturns: number; freeIssue: number } } = {};

      const orderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [['order_id.session_id', '=', Number(posSessionId)]],
            ['product_id', 'qty', 'price_unit', 'refund_reason']
          ],
          kwargs: { limit: 10000 },
        },
        id: Date.now(),
      };

      const olRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` },
        body: JSON.stringify(orderLinesPayload),
      });
      const olData = await olRes.json();
      const orderLines = olData.result || [];

      orderLines.forEach((line: any) => {
        const pid = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
        if (!pid) return;

        if (!productMetrics[pid]) {
          productMetrics[pid] = { sold: 0, allReturns: 0, goodReturns: 0, freeIssue: 0 };
        }

        const qty = line.qty || 0;
        const price = line.price_unit || 0;
        const reason = line.refund_reason || '';

        if (price === 0 && qty > 0) {
          productMetrics[pid].freeIssue += qty;
        } else if (qty < 0) {
          const absQty = Math.abs(qty);
          productMetrics[pid].allReturns += absQty;
          if (reason === 'finished_good') {
            productMetrics[pid].goodReturns += absQty;
          }
        } else if (qty > 0) {
          productMetrics[pid].sold += qty;
        }
      });

      // 6️⃣ Calculate Final Report Data
      const reportData: ProductReportData[] = mobileProducts.map((p: any) => {
        const pid = p.id;
        const metrics = productMetrics[pid] || { sold: 0, allReturns: 0, goodReturns: 0, freeIssue: 0 };
        const bal = currentBalances[pid] || 0;

        // Algebra: Total Loaded For Sale = Current Stock + Sold - Good Returned
        // (This excludes damaged returns from LOAD, as they are not sellable anymore)
        const load = bal + metrics.sold + metrics.freeIssue - metrics.goodReturns;

        return {
          id: pid,
          name: p.name || 'Unknown',
          default_code: p.default_code || '',
          barcode: p.barcode || '',
          qty_available: bal, // BAL
          load_quantity: load, // LOAD (Sellable Qty during session)
          sold_quantity: metrics.sold, // SALE
          returned_quantity: metrics.allReturns,
          good_returned_quantity: metrics.goodReturns, // G.RET
          free_issue_quantity: metrics.freeIssue, // FREE
          lst_price: p.lst_price || 0,
          cost: p.standard_price || 0,
          category_name: Array.isArray(p.categ_id) ? p.categ_id[1] : 'Uncategorized',
        };
      });

      const filteredData = reportData.filter(d =>
        d.qty_available !== 0 || d.load_quantity !== 0 || d.sold_quantity !== 0
      );

      console.log(`✅ Real-time Stock Report prepared with ${filteredData.length} active products.`);
      return filteredData;
    } catch (error) {
      console.error('❌ Error fetching product report data from Odoo:', error);
      throw error;
    }
  }

  async fetchAdvancedStockReportData(): Promise<AdvancedStockReportData[]> {
    try {
      console.log('📊 Fetching advanced Richi Stock Report from Odoo...');
      const { serverAddress, session_id } = await this.getSessionInfo();
      const posSessionId = await AsyncStorage.getItem('pos_session_id');

      if (!posSessionId) {
        throw new Error('No current POS session ID found');
      }

      // 1. Fetch Session Details (start_at, stop_at, config_id)
      const sessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [[Number(posSessionId)], ['start_at', 'stop_at', 'config_id', 'state']],
          kwargs: {},
        },
        id: Date.now(),
      };

      const sessionRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` },
        body: JSON.stringify(sessionPayload),
      });
      const sessionData = await sessionRes.json();
      const sessionObj = sessionData.result?.[0];
      if (!sessionObj) throw new Error('Could not fetch session details from Odoo');

      const configId = sessionObj.config_id?.[0];
      const startAtStr = sessionObj.start_at; // UTC
      // If stop_at is null, use current UTC time
      const stopAtStr = sessionObj.stop_at || new Date().toISOString().replace('T', ' ').substring(0, 19);

      // Function to add/subtract hours directly from UTC string
      const shiftHours = (dateStr: string, hours: number) => {
        const d = new Date(dateStr.replace(' ', 'T') + 'Z');
        d.setHours(d.getHours() + hours);
        return d.toISOString().replace('T', ' ').substring(0, 19);
      };

      const loadingStartStr = shiftHours(startAtStr, -18);
      const loadingEndStr = stopAtStr;
      const unloadingStartStr = startAtStr;
      const unloadingEndStr = shiftHours(stopAtStr, 18);

      // 2. Fetch pos.config picking location
      let posLocationId = await this.fetchSessionLocationId();

      // 3. Fetch POS Order Lines for this session/config
      const posLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [['order_id.config_id', '=', configId], ['order_id.date_order', '>=', startAtStr], ['order_id.date_order', '<', stopAtStr]],
            ['product_id', 'qty', 'price_unit', 'refund_reason', 'order_id']
          ],
          kwargs: { limit: 10000 },
        },
        id: Date.now(),
      };

      const posLinesRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(posLinesPayload)
      });
      const posLinesData = await posLinesRes.json();
      const posLines = posLinesData.result || [];

      // Extrapolate list of involved order_ids to fetch their partners
      const orderIds = Array.from(new Set(posLines.map((l: any) => l.order_id[0])));
      let ordersMap: any = {};
      if (orderIds.length > 0) {
        const ordersPayload = {
          jsonrpc: '2.0', method: 'call',
          params: { model: 'pos.order', method: 'search_read', args: [[['id', 'in', orderIds]], ['id', 'partner_id']], kwargs: {} }, id: Date.now(),
        };
        const ordersRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(ordersPayload)
        });
        const ordersData = await ordersRes.json();
        for (let order of ordersData.result || []) {
          ordersMap[order.id] = order;
        }
      }

      // 4. Fetch Pickings (loading & unloading)
      const pickingDomainLoading = [
        ['picking_type_code', '=', 'internal'], ['state', '=', 'done'],
        ['location_dest_id', '=', posLocationId], ['location_id', '!=', posLocationId],
        ['date_done', '>=', loadingStartStr], ['date_done', '<', loadingEndStr]
      ];
      const pickingsPayload = {
        jsonrpc: '2.0', method: 'call',
        params: { model: 'stock.picking', method: 'search_read', args: [pickingDomainLoading, ['id']], kwargs: {} }, id: Date.now(),
      };
      const pRes1 = await fetch(`${serverAddress}/web/dataset/call_kw/stock.picking/search_read`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(pickingsPayload)
      });
      const loadingPickings = (await pRes1.json()).result || [];
      const loadingPickingIds = loadingPickings.map((p: any) => p.id);

      const pickingDomainUnloading = [
        ['picking_type_code', '=', 'internal'], ['state', '=', 'done'],
        ['location_id', '=', posLocationId], ['location_dest_id', '!=', posLocationId],
        ['date_done', '>=', unloadingStartStr], ['date_done', '<', unloadingEndStr]
      ];
      const pickingsPayloadUnloading = {
        jsonrpc: '2.0', method: 'call',
        params: { model: 'stock.picking', method: 'search_read', args: [pickingDomainUnloading, ['id']], kwargs: {} }, id: Date.now(),
      };
      const pRes2 = await fetch(`${serverAddress}/web/dataset/call_kw/stock.picking/search_read`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(pickingsPayloadUnloading)
      });
      const unloadingPickings = (await pRes2.json()).result || [];
      const unloadingPickingIds = unloadingPickings.map((p: any) => p.id);

      // Now fetch stock.move.line for these pickings
      let loadMoves: any[] = [];
      if (loadingPickingIds.length > 0) {
        const mlPayload = { jsonrpc: '2.0', method: 'call', params: { model: 'stock.move.line', method: 'search_read', args: [[['picking_id', 'in', loadingPickingIds]], ['product_id', 'quantity']], kwargs: {} }, id: Date.now() };
        const res = await fetch(`${serverAddress}/web/dataset/call_kw/stock.move.line/search_read`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(mlPayload) });
        loadMoves = (await res.json()).result || [];
      }
      let unloadMoves: any[] = [];
      if (unloadingPickingIds.length > 0) {
        const mlPayload = { jsonrpc: '2.0', method: 'call', params: { model: 'stock.move.line', method: 'search_read', args: [[['picking_id', 'in', unloadingPickingIds]], ['product_id', 'quantity']], kwargs: {} }, id: Date.now() };
        const res = await fetch(`${serverAddress}/web/dataset/call_kw/stock.move.line/search_read`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `session_id=${session_id}` }, body: JSON.stringify(mlPayload) });
        unloadMoves = (await res.json()).result || [];
      }

      // 5. Aggregate logic exactly like pos_stock_summary_report.py
      const aggregatedData: Record<number, AdvancedStockReportData> = {};
      const allProductIdsSet = new Set<number>();
      for (const l of posLines) allProductIdsSet.add(l.product_id?.[0]);
      for (const m of loadMoves) allProductIdsSet.add(m.product_id?.[0]);
      for (const m of unloadMoves) allProductIdsSet.add(m.product_id?.[0]);

      // Use local products to resolve names efficiently
      const localProducts = await this.getMobileAppProducts();
      const lpMap: any = {};
      for (const p of localProducts) lpMap[p.id] = p;

      for (const pid of allProductIdsSet) {
        if (!pid) continue;
        const pLines = posLines.filter((l: any) => l.product_id?.[0] === pid);
        const pLoadMoves = loadMoves.filter((m: any) => m.product_id?.[0] === pid);
        const pUnloadMoves = unloadMoves.filter((m: any) => m.product_id?.[0] === pid);

        let unit_price = 0.0;
        const pricedLines = pLines.filter((l: any) => (l.price_unit || 0) !== 0 && l.qty > 0);
        if (pricedLines.length > 0) {
          unit_price = pricedLines[0].price_unit;
        } else if (lpMap[pid]) {
          unit_price = lpMap[pid].lst_price || 0.0;
        }

        const loading_qty = pLoadMoves.reduce((acc, m) => acc + (m.quantity || 0), 0);
        const unloading_qty = pUnloadMoves.reduce((acc, m) => acc + (m.quantity || 0), 0);

        let sales_qty = 0;
        let free_issue_qty = 0;
        let finish_good_qty = 0;
        let expired_qty = 0;
        let transport_damage_qty = 0;
        let production_damage_qty = 0;
        let other_damage_qty = 0;
        let refund_non_reusable = 0;

        for (const l of pLines) {
          const qty = l.qty || 0;
          const price = l.price_unit || 0;
          const reason = (l.refund_reason || '').toLowerCase();

          if (price === 0 && qty > 0) {
            free_issue_qty += qty;
          } else if (qty > 0) {
            sales_qty += qty;
          } else if (qty < 0) {
            const absQty = Math.abs(qty);
            if (reason.includes('finish') || reason.includes('good')) {
              finish_good_qty += absQty;
            } else {
              refund_non_reusable += absQty;
              if (reason.includes('expired')) expired_qty += absQty;
              else if (reason.includes('transport')) transport_damage_qty += absQty;
              else if (reason.includes('production')) production_damage_qty += absQty;
              else other_damage_qty += absQty;
            }
          }
        }

        const balance_stock = loading_qty - (sales_qty + free_issue_qty) + finish_good_qty;
        const difference_qty = balance_stock - unloading_qty;
        const difference_value = difference_qty * unit_price;

        aggregatedData[pid] = {
          id: pid,
          name: lpMap[pid]?.name || `Product ${pid}`,
          default_code: lpMap[pid]?.default_code || '',
          barcode: lpMap[pid]?.barcode || '',
          loading_qty,
          sales_qty,
          free_issue_qty,
          balance_stock,
          refund_non_reusable,
          unloading_qty,
          difference_qty,
          difference_value,
          finish_good_qty,
          expired_qty,
          transport_damage_qty,
          production_damage_qty,
          other_damage_qty,
          unit_price,
          customers: []
        };
      }

      // Convert to array
      const reportArray = Object.values(aggregatedData);

      // Filter out products with 0 movement
      const finalReport = reportArray.filter(r =>
        r.loading_qty !== 0 || r.sales_qty !== 0 || r.free_issue_qty !== 0 || r.unloading_qty !== 0 || r.refund_non_reusable !== 0 || r.finish_good_qty !== 0
      );

      console.log(`✅ Fetched Advanced Stock Report with ${finalReport.length} active products.`);
      return finalReport;

    } catch (error) {
      console.error('❌ Error fetching advanced stock report data:', error);
      throw error;
    }
  }


  private async generateHTMLReport(data: ProductReportData[]): Promise<string> {
    const now = new Date();
    const dateStr = now.toLocaleDateString();
    const timeStr = now.toLocaleTimeString();
    const salesRepName = await this.getSalesRepName();
    const totalAvailable = data.reduce((sum, item) => sum + item.qty_available, 0);
    const totalSales = data.reduce((sum, item) => sum + item.sold_quantity, 0);
    const totalReturned = data.reduce((sum, item) => sum + item.returned_quantity, 0);
    const totalFreeIssue = data.reduce((sum, item) => sum + item.free_issue_quantity, 0);

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <style>
            body {
                font-family: 'Courier New', monospace;
                font-size: 10px;
                line-height: 1.0;
                margin: 0;
                padding: 3px;
                width: 80mm;
                max-width: 80mm;
            }
            .header {
                text-align: center;
                margin-bottom: 4px;
            }
            .title {
                font-size: 14px;
                font-weight: bold;
                margin-bottom: 2px;
                text-decoration: underline;
            }
            .sub-heading {
                font-size: 10px;
                margin-bottom: 1px;
            }
            .summary {
                border: 1px solid #000;
                padding: 3px;
                margin-bottom: 4px;
                background-color: #f9f9f9;
            }
            .summary-title {
                font-weight: bold;
                font-size: 11px;
                margin-bottom: 2px;
                text-align: center;
                text-decoration: underline;
            }
            .summary-item {
                display: flex;
                justify-content: space-between;
                margin-bottom: 1px;
                padding: 0;
            }
            .summary-label {
                font-weight: 500;
            }
            .summary-value {
                font-weight: bold;
            }
            .products-section {
                margin-top: 4px;
            }
            .section-title {
                font-weight: bold;
                font-size: 11px;
                margin-bottom: 3px;
                text-align: center;
                text-decoration: underline;
            }
            .product-item {
                border-bottom: 1px dashed #888;
                padding: 2px 0;
                margin-bottom: 1px;
            }
            .product-header {
                display: flex;
                justify-content: space-between;
                align-items: flex-start;
                margin-bottom: 1px;
            }
            .product-name {
                font-weight: bold;
                font-size: 10px;
                flex: 1;
                margin-right: 5px;
                line-height: 1.0;
            }
            .product-code {
                font-size: 9px;
                color: #666;
                text-align: right;
                white-space: nowrap;
            }
            .product-details {
                font-size: 9px;
                color: #333;
                margin-bottom: 1px;
            }
            .product-quantities {
                display: flex;
                justify-content: space-between;
                flex-wrap: wrap;
                font-size: 9px;
                gap: 1px;
            }
            .qty-item {
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 45px;
            }
            .qty-label {
                font-size: 9px;
                color: #000;
                margin-bottom: 0;
                font-weight: bold;
            }
            .qty-value {
                font-weight: bold;
                font-size: 10px;
            }
            .footer {
                margin-top: 5px;
                text-align: center;
                font-size: 9px;
                color: #666;
                border-top: 1px solid #ccc;
                padding-top: 3px;
            }
            .category {
                font-size: 9px;
                color: #666;
                font-style: italic;
                margin-bottom: 0;
            }
            .price-info {
                font-size: 9px;
                color: #666;
                margin-bottom: 1px;
            }
        </style>
    </head>
    <body>
        <div class="header">
            <div class="title">STOCK REPORT</div>
            <div class="sub-heading">Sales Rep: ${salesRepName}</div>
            <div class="sub-heading">${dateStr} ${timeStr}</div>
        </div>

        <div class="summary">
            <div class="summary-title">SUMMARY</div>
            <div class="summary-item">
                <span class="summary-label">Total Load:</span>
                <span class="summary-value">${data.reduce((sum, item) => sum + item.load_quantity, 0)}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">Total G.Ret:</span>
                <span class="summary-value">${data.reduce((sum, item) => sum + item.good_returned_quantity, 0)}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">Total Balance:</span>
                <span class="summary-value">${totalAvailable}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">Total Sales:</span>
                <span class="summary-value">${totalSales}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">Total Returns:</span>
                <span class="summary-value">${totalReturned}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">Free Issues:</span>
                <span class="summary-value">${totalFreeIssue}</span>
            </div>
        </div>

        <div class="products-section">
            <div class="section-title">PRODUCT DETAILS</div>
            ${data.map(item => `
                <div class="product-item">
                    <div class="product-header">
                        <div class="product-name">${item.name}</div>
                        <div class="product-code">${item.default_code || 'N/A'}</div>
                    </div>
                    <div class="product-quantities">
                        <div class="qty-item">
                            <div class="qty-label">Load</div>
                            <div class="qty-value">${item.load_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">G.Ret</div>
                            <div class="qty-value">${item.good_returned_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Sale</div>
                            <div class="qty-value">${item.sold_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Free</div>
                            <div class="qty-value">${item.free_issue_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Bal</div>
                            <div class="qty-value">${item.qty_available}</div>
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>

        <div class="footer">
            <div>Generated on ${dateStr} at ${timeStr}</div>
            <div>Total Products: ${data.length}</div>
        </div>
    </body>
    </html>
    `;

    return htmlContent;
  }

  async downloadProductReport(): Promise<ProductReportResult> {
    try {
      console.log('📊 Starting product report generation...');
      const reportData = await this.fetchProductReportData();

      if (reportData.length === 0) {
        throw new Error('No product data available for report');
      }

      const availableProducts = reportData.filter(product => product.qty_available > 0);

      console.log(`📋 Generating report for ${availableProducts.length} products (filtered from ${reportData.length} total products with stock > 0)...`);

      const htmlContent = await this.generateHTMLReport(availableProducts);
      const printOptions = {
        html: htmlContent,
        width: 595,
        height: 842,
        padding: {
          top: 20,
          left: 20,
          right: 20,
          bottom: 20,
        },
        orientation: 'portrait' as const,
      };

      console.log('🖨️ Opening print dialog...');
      await RNPrint.print(printOptions);

      console.log('✅ Print dialog opened successfully');
      return { success: true };

    } catch (error) {
      console.error('❌ Error generating product report:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      return {
        success: false,
        error: errorMessage
      };
    }
  }
}

export default ProductReportService;
