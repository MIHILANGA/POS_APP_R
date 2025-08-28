import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, PermissionsAndroid, Platform, Share } from 'react-native';
import RNPrint from 'react-native-print';

export interface ProductReportData {
  id: number;
  name: string;
  default_code?: string;
  barcode?: string;
  qty_available: number;
  sold_quantity: number;
  returned_quantity: number;
  lst_price: number;
  cost: number;
  category_name?: string;
}

class ProductReportService {
  private static instance: ProductReportService;

  private constructor() {}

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
      throw new Error('Missing server address, session ID, or config ID');
    }
    
    return { serverAddress, session_id, config_id };
  }

  /**
   * Fetch product-wise report data from Odoo
   */
  async fetchProductReportData(): Promise<ProductReportData[]> {
    try {
      const { serverAddress, session_id, config_id } = await this.getSessionInfo();
      
      console.log('🔄 Fetching product report data...');
      
      // Get today's date range for sold/returned quantities
      const today = new Date();
      const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000 - 1);
      
      const startDateStr = startOfDay.toISOString().replace('T', ' ').substring(0, 19);
      const endDateStr = endOfDay.toISOString().replace('T', ' ').substring(0, 19);

      // First, get all products available in the current POS config
      const productsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'product.product',
          method: 'search_read',
          args: [[
            ['available_in_pos', '=', true],
            ['sale_ok', '=', true]
          ]],
          kwargs: {
            fields: [
              'id', 'name', 'default_code', 'barcode', 'qty_available', 
              'lst_price', 'standard_price', 'categ_id'
            ],
          },
        },
        id: new Date().getTime(),
      };

      const productsResponse = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(productsPayload),
        credentials: 'include',
      });

      const productsData = await productsResponse.json();
      
      if (productsData.error) {
        throw new Error(productsData.error.data?.message || 'Failed to fetch product data');
      }

      const products = productsData.result || [];
      console.log(`📦 Found ${products.length} products`);

      // Now fetch order line data for sold/returned quantities
      const orderLinesPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [[
            ['order_id.date_order', '>=', startDateStr],
            ['order_id.date_order', '<=', endDateStr],
            ['order_id.state', 'in', ['paid', 'done', 'invoiced']],
            ['order_id.config_id', '=', parseInt(config_id)]
          ]],
          kwargs: {
            fields: ['product_id', 'qty', 'price_unit', 'order_id'],
          },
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
      
      if (orderLinesData.error) {
        throw new Error(orderLinesData.error.data?.message || 'Failed to fetch order lines data');
      }

      const orderLines = orderLinesData.result || [];
      console.log(`📊 Found ${orderLines.length} order lines for today`);

      // Process the data to calculate sold and returned quantities
      const productSales: { [productId: number]: { sold: number; returned: number } } = {};
      
      orderLines.forEach((line: any) => {
        const productId = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
        const qty = line.qty || 0;
        
        if (!productSales[productId]) {
          productSales[productId] = { sold: 0, returned: 0 };
        }
        
        if (qty > 0) {
          productSales[productId].sold += qty;
        } else {
          productSales[productId].returned += Math.abs(qty);
        }
      });

      // Combine product data with sales data
      const reportData: ProductReportData[] = products.map((product: any) => {
        const productId = product.id;
        const sales = productSales[productId] || { sold: 0, returned: 0 };
        
        return {
          id: productId,
          name: product.name || 'Unknown Product',
          default_code: product.default_code || '',
          barcode: product.barcode || '',
          qty_available: product.qty_available || 0,
          sold_quantity: sales.sold,
          returned_quantity: sales.returned,
          lst_price: product.lst_price || 0,
          cost: product.standard_price || 0,
          category_name: Array.isArray(product.categ_id) ? product.categ_id[1] : 'Uncategorized',
        };
      });

      console.log(`✅ Product report data processed: ${reportData.length} products`);
      return reportData;

    } catch (error) {
      console.error('❌ Error fetching product report data:', error);
      throw error;
    }
  }

  /**
   * Generate HTML content for PDF report (80mm thermal printer format)
   */
  private generateHTMLReport(data: ProductReportData[]): string {
    const now = new Date();
    const dateStr = now.toLocaleDateString();
    const timeStr = now.toLocaleTimeString();
    
    // Summary calculations
    const totalProducts = data.length;
    const totalSold = data.reduce((sum, item) => sum + item.sold_quantity, 0);
    const totalReturned = data.reduce((sum, item) => sum + item.returned_quantity, 0);
    const totalValue = data.reduce((sum, item) => sum + (item.qty_available * item.lst_price), 0);
    
    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <style>
            body {
                font-family: 'Courier New', monospace;
                font-size: 10px;
                line-height: 1.2;
                margin: 0;
                padding: 10px;
                width: 80mm;
                max-width: 80mm;
            }
            .header {
                text-align: center;
                border-bottom: 1px solid #000;
                padding-bottom: 5px;
                margin-bottom: 10px;
            }
            .title {
                font-size: 14px;
                font-weight: bold;
                margin-bottom: 5px;
            }
            .date-time {
                font-size: 9px;
                margin-bottom: 3px;
            }
            .summary {
                border: 1px solid #000;
                padding: 5px;
                margin-bottom: 10px;
                background-color: #f5f5f5;
            }
            .summary-title {
                font-weight: bold;
                font-size: 11px;
                margin-bottom: 5px;
                text-align: center;
            }
            .summary-item {
                display: flex;
                justify-content: space-between;
                margin-bottom: 2px;
            }
            .product-item {
                border-bottom: 1px dashed #ccc;
                padding: 5px 0;
                margin-bottom: 5px;
            }
            .product-name {
                font-weight: bold;
                font-size: 11px;
                margin-bottom: 2px;
            }
            .product-detail {
                display: flex;
                justify-content: space-between;
                font-size: 9px;
                margin-bottom: 1px;
            }
            .footer {
                text-align: center;
                border-top: 1px solid #000;
                padding-top: 5px;
                margin-top: 10px;
                font-weight: bold;
            }
            .page-break {
                page-break-before: always;
            }
        </style>
    </head>
    <body>
        <div class="header">
            <div class="title">PRODUCT REPORT</div>
            <div class="date-time">Date: ${dateStr}</div>
            <div class="date-time">Time: ${timeStr}</div>
        </div>

        <div class="summary">
            <div class="summary-title">SUMMARY</div>
            <div class="summary-item">
                <span>Total Products:</span>
                <span>${totalProducts}</span>
            </div>
            <div class="summary-item">
                <span>Sold Today:</span>
                <span>${totalSold}</span>
            </div>
            <div class="summary-item">
                <span>Returned Today:</span>
                <span>${totalReturned}</span>
            </div>
            <div class="summary-item">
                <span>Total Stock Value:</span>
                <span>Rs. ${totalValue.toFixed(2)}</span>
            </div>
        </div>

        <div style="font-weight: bold; text-align: center; margin-bottom: 10px; font-size: 11px;">
            PRODUCT DETAILS
        </div>

        ${data.map((product, index) => {
          const stockValue = product.qty_available * product.lst_price;
          return `
            <div class="product-item">
                <div class="product-name">${index + 1}. ${product.name}</div>
                ${product.default_code ? `<div class="product-detail"><span>Code:</span><span>${product.default_code}</span></div>` : ''}
                ${product.barcode ? `<div class="product-detail"><span>Barcode:</span><span>${product.barcode}</span></div>` : ''}
                <div class="product-detail"><span>Category:</span><span>${product.category_name}</span></div>
                <div class="product-detail"><span>Price:</span><span>Rs. ${product.lst_price.toFixed(2)}</span></div>
                <div class="product-detail"><span>Cost:</span><span>Rs. ${product.cost.toFixed(2)}</span></div>
                <div class="product-detail"><span>On Hand:</span><span>${product.qty_available}</span></div>
                <div class="product-detail"><span>Sold Today:</span><span>${product.sold_quantity}</span></div>
                <div class="product-detail"><span>Returned Today:</span><span>${product.returned_quantity}</span></div>
                <div class="product-detail"><span>Stock Value:</span><span>Rs. ${stockValue.toFixed(2)}</span></div>
            </div>
          `;
        }).join('')}

        <div class="footer">
            END OF REPORT
        </div>
    </body>
    </html>
    `;
    
    return htmlContent;
  }

  /**
   * Request storage permissions for Android
   */
  private async requestStoragePermission(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return true;
    }

    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
        {
          title: 'Storage Permission',
          message: 'App needs storage permission to save the report',
          buttonNeutral: 'Ask Me Later',
          buttonNegative: 'Cancel',
          buttonPositive: 'OK',
        }
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch (err) {
      console.warn('Permission request error:', err);
      return false;
    }
  }

  /**
   * Download and print the product report as PDF (following ReceiptScreen pattern)
   */
  async downloadProductReport(): Promise<{ success: boolean; filePath?: string; error?: string }> {
    try {
      console.log('🔄 Starting product report generation...');

      // Fetch report data
      const reportData = await this.fetchProductReportData();
      
      // Generate HTML content
      const htmlContent = this.generateHTMLReport(reportData);
      
      // Generate filename with timestamp
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
      const filename = `Product_Report_${timestamp}`;
      
      // Use RNPrint like ReceiptScreen does
      await RNPrint.print({
        html: htmlContent,
        isLandscape: false,
        jobName: filename,
      });

      console.log('✅ Product report print dialog opened successfully');
      
      return {
        success: true,
        filePath: 'print-dialog-opened',
      };

    } catch (error) {
      console.error('❌ Error generating product report:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }

  /**
   * Preview report data without downloading
   */
  async previewProductReport(): Promise<{ success: boolean; data?: ProductReportData[]; summary?: any; error?: string }> {
    try {
      const reportData = await this.fetchProductReportData();
      
      const summary = {
        totalProducts: reportData.length,
        totalSold: reportData.reduce((sum, item) => sum + item.sold_quantity, 0),
        totalReturned: reportData.reduce((sum, item) => sum + item.returned_quantity, 0),
        totalStockValue: reportData.reduce((sum, item) => sum + (item.qty_available * item.lst_price), 0),
      };
      
      return {
        success: true,
        data: reportData,
        summary,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to preview report',
      };
    }
  }
}

export default ProductReportService;
