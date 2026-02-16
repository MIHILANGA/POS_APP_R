import AsyncStorage from '@react-native-async-storage/async-storage';
import RNPrint from 'react-native-print';

interface ProductReportData {
  id: number;
  name: string;
  default_code: string;
  barcode: string;
  qty_available: number;
  sold_quantity: number;
  returned_quantity: number;
  free_issue_quantity: number;
  lst_price: number;
  cost: number;
  category_name: string;
}

interface ProductReportResult {
  success: boolean;
  error?: string;
}

class ProductReportService {
  private static instance: ProductReportService;

  static getInstance(): ProductReportService {
    if (!ProductReportService.instance) {
      ProductReportService.instance = new ProductReportService();
    }
    return ProductReportService.instance;
  }

  /**
   * Get session information from AsyncStorage
   */
  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string; config_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    const config_id = await AsyncStorage.getItem('config_id');

    if (!serverAddress || !session_id || !config_id) {
      throw new Error('Missing session information');
    }

    return { serverAddress, session_id, config_id };
  }

  /**
   * Get sales representative name from session
   */
  private async getSalesRepName(): Promise<string> {
    try {
      const username = await AsyncStorage.getItem('username');
      return username || 'Sales Representative';
    } catch (error) {
      console.error('Error getting sales rep name:', error);
      return 'Unknown Sales Rep';
    }
  }

  /**
   * Fetch POS session location ID (same as ProductService)
   */
  private async fetchSessionLocationId(): Promise<number> {
    const { serverAddress, session_id } = await this.getSessionInfo();

    // 1. Get the current session (assuming you have the session id)
    const posSessionId = await AsyncStorage.getItem('pos_session_id');
    if (!posSessionId) {
      console.warn('❌ No POS session ID set, using fallback location');
      return this.getFallbackLocationId();
    }

    try {
      // 2. Fetch the session with its config_id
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
      
      // Handle Odoo error responses
      if (sessionData.error) {
        console.warn('❌ Odoo session fetch error:', sessionData.error);
        return this.getFallbackLocationId();
      }
      
      const configId = sessionData.result?.[0]?.config_id?.[0];
      if (!configId) {
        console.warn('❌ No POS config found for session, using fallback location');
        return this.getFallbackLocationId();
      }

      // 3. Fetch the config to get picking_type_id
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

      // 4. Fetch the picking type to get default_location_src_id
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

  // Fallback method when POS configuration is not available
  private async getFallbackLocationId(): Promise<number> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      
      // Try to get the default stock location (usually ID 8 or 'Stock' location)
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
      
      // If no location found, return a default ID (commonly used default)
      console.warn('⚠️ No stock location found, using default location ID: 8');
      return 8;
    } catch (error) {
      console.error('❌ Error in fallback location fetch:', error);
      // Return commonly used default stock location ID
      return 8;
    }
  }

  /**
   * Fetch location-specific product quantities (same as ProductService)
   */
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
          fields: ['product_id', 'quantity', 'location_id'],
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
    
    // Map product_id to quantity
    const quantities: { [productId: number]: number } = {};
    (data.result || []).forEach((quant: any) => {
      const pid = quant.product_id?.[0];
      if (pid) {
        quantities[pid] = (quantities[pid] || 0) + (quant.quantity || 0);
      }
    });
    
    console.log('🏪 Fetched location-specific quantities:', quantities);
    return quantities;
  }

  /**
   * Get mobile app's products with their actual quantities from WatermelonDB
   * Uses the same logic as ProductScreen to calculate correct quantities
   */
  private async getMobileAppProducts(): Promise<any[]> {
    try {
      console.log('📱 Loading products from mobile app WatermelonDB...');
      
      // Import database and models
      const database = require('../database').default;
      const Product = require('../database/models/Product').default;
      
      // Use the same logic as ProductScreen - get products and lots
      const [dbProducts, allLots] = await Promise.all([
        database.collections.get('products').query().fetch(),
        database.collections.get('product_lots').query().fetch()
      ]);

      console.log('📦 Loaded from WatermelonDB:', {
        products: dbProducts.length,
        lots: allLots.length
      });

      // Create quantity map from lots (same logic as ProductScreen)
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

      // Convert to the same format as ProductScreen
      const convertedProducts = dbProducts.map((p: any) => {
        const productId = p._raw.odoo_id || p._raw.id;
        const totalQuantityFromLots = productQuantityMap[productId] || 0;
        const originalQty = p._raw.qty_available || 0;
        
        // ✅ SAME LOGIC AS PRODUCTSCREEN: Use lot quantities, but fallback to original if lots are empty
        const finalQuantity = totalQuantityFromLots > 0 ? totalQuantityFromLots : originalQty;

        return {
          id: productId,
          name: p._raw.name || '',
          display_name: p._raw.display_name || '',
          lst_price: p._raw.lst_price || 0,
          standard_price: p._raw.standard_price || 0,
          categ_id: p._raw.categ_id ? JSON.parse(p._raw.categ_id) : null,
          qty_available: finalQuantity, // ✅ Same logic as ProductScreen with fallback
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

  /**
   * Fetch product-wise report data using mobile app quantities and server order data
   */
  async fetchProductReportData(): Promise<ProductReportData[]> {
    try {
      console.log('📊 Fetching product report data using mobile app quantities...');

      // Get session information for API calls
      const { serverAddress, session_id, config_id } = await this.getSessionInfo();

      // Get current session info for filtering
      const sessionInfo = await AsyncStorage.getItem('currentSessionInfo');
      const currentSession = sessionInfo ? JSON.parse(sessionInfo) : null;

      if (!currentSession) {
        throw new Error('No current session found');
      }

      console.log('🔍 Fetching data for session:', currentSession.sessionId);

      // 1. Get products from mobile app WatermelonDB (with correct quantities)
      console.log('📱 Getting products from mobile app WatermelonDB...');
      const mobileProducts = await this.getMobileAppProducts();
      
      if (mobileProducts.length === 0) {
        throw new Error('No products found in mobile app database. Please sync products first.');
      }

      console.log('✅ Using products for report:', mobileProducts.length);
      console.log('📱 Mobile app WatermelonDB quantities will be used for "On Hand" values');

      // 2. Get sales data from current session
      console.log('📈 Fetching sales data from current session...');
      const productSales: { [productId: number]: { sold: number; returned: number; freeIssue: number } } = {};

      const orderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [
            [['order_id.session_id', '=', currentSession.sessionId]],
            ['product_id', 'qty', 'price_unit']
          ],
          kwargs: { limit: 5000 },
        },
        id: new Date().getTime(),
      };

      const orderLinesResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(orderLinesPayload),
        credentials: 'include',
      });

      const orderLinesData = await orderLinesResponse.json();
      
      if (!orderLinesData.error && orderLinesData.result) {
        const orderLines = orderLinesData.result;
        console.log('✅ Fetched order lines from current session:', orderLines.length);

        // Process order lines using user's classification logic
        let salesCount = 0, returnsCount = 0, freeItemsCount = 0;
        
        orderLines.forEach((line: any) => {
          const productId = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
          const qty = line.qty || 0;
          const price = line.price_unit || 0;

          if (productId && qty !== 0) {
            if (!productSales[productId]) {
              productSales[productId] = { sold: 0, returned: 0, freeIssue: 0 };
            }

            // User's classification logic:
            if (price === 0) {
              // Free item: unit price = 0
              productSales[productId].freeIssue += Math.abs(qty);
              freeItemsCount++;
            } else if (qty < 0) {
              // Return: negative quantity
              productSales[productId].returned += Math.abs(qty);
              returnsCount++;
            } else {
              // Sale: positive quantity with price
              productSales[productId].sold += qty;
              salesCount++;
            }
          }
        });

        console.log('📊 Order lines classified:', {
          sales: salesCount,
          returns: returnsCount,
          freeItems: freeItemsCount,
          total: orderLines.length
        });

        console.log('📊 Sales data processed for products:', Object.keys(productSales).length);
      } else if (orderLinesData.error) {
        console.warn('⚠️ Could not fetch sales data:', orderLinesData.error);
      }

      // 3. Combine mobile app product data with sales data from current session
      const reportData: ProductReportData[] = mobileProducts.map((product: any) => {
        const productId = product.id;
        const sales = productSales[productId] || { sold: 0, returned: 0, freeIssue: 0 };
        // Use the exact same quantity logic as ProductScreen
        const mobileAppQty = product.qty_available || 0; // This now contains the lot-based quantities
        
        return {
          id: productId,
          name: product.name || 'Unknown Product',
          default_code: product.default_code || '',
          barcode: product.barcode || '',
          qty_available: mobileAppQty, // ✅ Using exact same quantity as ProductScreen
          sold_quantity: sales.sold,
          returned_quantity: sales.returned,
          free_issue_quantity: sales.freeIssue,
          lst_price: product.lst_price || 0,
          cost: product.standard_price || 0,
          category_name: Array.isArray(product.categ_id) ? product.categ_id[1] : 'Uncategorized',
        };
      });

      console.log('✅ Stock report data processed - Mobile app WatermelonDB products:', reportData.length);
      console.log('✅ Products with stock from mobile app:', reportData.filter(p => p.qty_available > 0).length);
      console.log('📱 FIXED: Using mobile app WatermelonDB quantities (lot-based) for "On Hand" values');
      console.log('🔄 FIXED: Order classification - Free items (price=0), Returns (qty<0), Sales (qty>0 with price)');
      console.log('🎯 Same quantity logic as ProductScreen - lot quantities + original qty_available');
      
      return reportData;
    } catch (error) {
      console.error('❌ Error fetching product report data from Odoo:', error);
      throw error;
    }
  }

  /**
   * Generate HTML content for Stock Report (80mm thermal printer format)
   */
  private async generateHTMLReport(data: ProductReportData[]): Promise<string> {
    const now = new Date();
    const dateStr = now.toLocaleDateString();
    const timeStr = now.toLocaleTimeString();
    const salesRepName = await this.getSalesRepName();
    
    // Summary calculations
    const totalOnHand = data.reduce((sum, item) => sum + item.qty_available, 0);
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
                <span class="summary-label">Total On Hand:</span>
                <span class="summary-value">${totalOnHand}</span>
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
                            <div class="qty-label">On Hand</div>
                            <div class="qty-value">${item.qty_available}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Sold</div>
                            <div class="qty-value">${item.sold_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Returns</div>
                            <div class="qty-value">${item.returned_quantity}</div>
                        </div>
                        <div class="qty-item">
                            <div class="qty-label">Free</div>
                            <div class="qty-value">${item.free_issue_quantity}</div>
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

  /**
   * Download product report as PDF
   */
  async downloadProductReport(): Promise<ProductReportResult> {
    try {
      console.log('📊 Starting product report generation...');

      // Fetch report data
      const reportData = await this.fetchProductReportData();
      
      if (reportData.length === 0) {
        throw new Error('No product data available for report');
      }

      // Filter to include only products with available stock
      const availableProducts = reportData.filter(product => product.qty_available > 0);
      
      console.log(`📋 Generating report for ${availableProducts.length} products (filtered from ${reportData.length} total products with stock > 0)...`);

      // Generate HTML content with only available products
      const htmlContent = await this.generateHTMLReport(availableProducts);

      // Print options for thermal printer (80mm)
      const printOptions = {
        html: htmlContent,
        width: 595, // A4 width in points, but content is designed for 80mm
        height: 842, // A4 height in points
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
