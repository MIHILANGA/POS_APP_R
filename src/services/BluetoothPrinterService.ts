/**
 * Bluetooth Printer Service
 * Direct printing to 80mm Bluetooth POS thermal printers
 * Uses ESC/POS commands for formatting
 */

import { 
  BluetoothManager, 
  BluetoothEscposPrinter 
} from 'react-native-bluetooth-escpos-printer';
import { Platform, PermissionsAndroid, Alert, Linking, Permission, DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SAVED_PRINTER_KEY = 'saved_bluetooth_printer';

export interface BluetoothPrinter {
  address: string;
  name: string;
}

export interface PrinterStatus {
  isConnected: boolean;
  printerName?: string;
  printerAddress?: string;
}

class BluetoothPrinterService {
  private connectedPrinter: BluetoothPrinter | null = null;
  private _isConnected: boolean = false;

  /**
   * Request Bluetooth permissions for Android
   */
  async requestBluetoothPermissions(): Promise<boolean> {
    if (Platform.OS === 'android') {
      try {
        const androidVersion = Platform.Version;
        console.log('📱 Android Version:', androidVersion);

        if (androidVersion >= 31) {
          // Android 12+ (API 31+) requires BLUETOOTH_SCAN and BLUETOOTH_CONNECT
          console.log('🔐 Requesting Android 12+ Bluetooth permissions...');
          
          // Check if permissions are already granted
          const scanGranted = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN
          );
          const connectGranted = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
          );

          if (scanGranted && connectGranted) {
            console.log('✅ Bluetooth permissions already granted');
            return true;
          }

          const granted = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          ]);

          const scanResult = granted['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED;
          const connectResult = granted['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED;

          console.log('📋 Permission results:', { scanResult, connectResult });

          if (!scanResult || !connectResult) {
            Alert.alert(
              'Permissions Required',
              'Bluetooth SCAN and CONNECT permissions are required to find and connect to printers. Please grant these permissions in Settings.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: () => {
                  Linking.openSettings();
                }}
              ]
            );
            return false;
          }

          return true;
        } else {
          // Android 11 and below (API 30 and below)
          console.log('🔐 Requesting Android 11- Bluetooth permissions...');
          
          const granted = await PermissionsAndroid.requestMultiple([
            'android.permission.BLUETOOTH' as Permission,
            'android.permission.BLUETOOTH_ADMIN' as Permission,
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          ]);

          const bluetoothGranted = (granted as any)['android.permission.BLUETOOTH'] === PermissionsAndroid.RESULTS.GRANTED;
          const adminGranted = (granted as any)['android.permission.BLUETOOTH_ADMIN'] === PermissionsAndroid.RESULTS.GRANTED;
          const locationGranted = granted['android.permission.ACCESS_FINE_LOCATION'] === PermissionsAndroid.RESULTS.GRANTED;

          console.log('📋 Permission results:', { bluetoothGranted, adminGranted, locationGranted });

          if (!bluetoothGranted || !adminGranted) {
            Alert.alert(
              'Permissions Required',
              'Bluetooth permissions are required to connect to printers.',
              [{ text: 'OK' }]
            );
            return false;
          }

          return true;
        }
      } catch (error) {
        console.error('❌ Bluetooth permission error:', error);
        Alert.alert(
          'Permission Error',
          `Failed to request Bluetooth permissions: ${error}`,
          [{ text: 'OK' }]
        );
        return false;
      }
    }
    return true; // iOS handles permissions differently
  }

  /**
   * Enable Bluetooth
   */
  async enableBluetooth(): Promise<boolean> {
    try {
      const result = await BluetoothManager.enableBluetooth();
      console.log('📶 Bluetooth enabled, paired devices:', result);
      return true;
    } catch (error) {
      console.error('❌ Error enabling Bluetooth:', error);
      return false;
    }
  }

  /**
   * Check if Bluetooth is enabled
   */
  async isBluetoothEnabled(): Promise<boolean> {
    try {
      const enabled = await BluetoothManager.isBluetoothEnabled();
      return enabled;
    } catch (error) {
      console.error('❌ Error checking Bluetooth status:', error);
      return false;
    }
  }

  /**
   * Scan for available Bluetooth devices
   */
  async scanDevices(): Promise<BluetoothPrinter[]> {
    try {
      console.log('🔍 Scanning for Bluetooth devices...');
      
      const hasPermission = await this.requestBluetoothPermissions();
      if (!hasPermission) {
        console.log('❌ Bluetooth permissions not granted');
        Alert.alert('Permission Required', 'Bluetooth permission is required to scan for printers.');
        return [];
      }
      console.log('✅ Bluetooth permissions granted');

      const isEnabled = await this.isBluetoothEnabled();
      console.log('📱 Bluetooth enabled status:', isEnabled);
      
      if (!isEnabled) {
        const enabled = await this.enableBluetooth();
        if (!enabled) {
          Alert.alert('Bluetooth Disabled', 'Please enable Bluetooth to scan for printers.');
          return [];
        }
        console.log('✅ Bluetooth enabled successfully');
      }

      // Get paired devices using scanDevices() with event listener
      console.log('📡 Fetching paired devices...');
      
      return new Promise((resolve, reject) => {
        // Listen for the paired devices event
        const subscription = DeviceEventEmitter.addListener(
          BluetoothManager.EVENT_DEVICE_ALREADY_PAIRED,
          (rsp: any) => {
            try {
              console.log('📱 Paired devices event received:', rsp);
              
              const devices = JSON.parse(rsp.devices || '[]');
              console.log('📱 Parsed devices:', devices);
              console.log('📱 Number of paired devices found:', devices.length);

              if (!devices || devices.length === 0) {
                console.log('⚠️ No paired devices found');
                Alert.alert(
                  'No Paired Devices', 
                  'No Bluetooth devices found.\n\n' +
                  'Please make sure:\n' +
                  '• Your printer is turned ON\n' +
                  '• Bluetooth is enabled on your phone\n' +
                  '• Your printer is PAIRED (not just connected) in your phone\'s Bluetooth settings\n\n' +
                  'To pair: Go to Settings → Bluetooth → Find your printer → Tap to pair'
                );
              }

              const printers = devices.map((device: any, index: number) => {
                console.log(`📍 Device ${index + 1}:`, device);
                return {
                  address: device.address,
                  name: device.name || 'Unknown Device',
                };
              });

              subscription.remove();
              console.log(`✅ Successfully mapped ${printers.length} printer(s)`);
              resolve(printers);
            } catch (error) {
              console.error('❌ Error parsing devices:', error);
              subscription.remove();
              reject(error);
            }
          }
        );

        // Start scanning (this triggers the event above)
        BluetoothManager.scanDevices()
          .then(() => {
            console.log('✅ Scan initiated successfully');
          })
          .catch((error: any) => {
            console.error('❌ Error initiating scan:', error);
            subscription.remove();
            reject(error);
          });

        // Timeout after 10 seconds
        setTimeout(() => {
          subscription.remove();
          reject(new Error('Scan timeout'));
        }, 10000);
      });
    } catch (error) {
      console.error('❌ Error scanning devices:', error);
      console.error('❌ Error details:', JSON.stringify(error, null, 2));
      Alert.alert(
        'Scan Error', 
        `Failed to scan for Bluetooth devices.\n\nError: ${error}\n\nPlease check permissions and try again.`
      );
      return [];
    }
  }

  /**
   * Connect to a Bluetooth printer
   */
  async connectPrinter(printer: BluetoothPrinter): Promise<boolean> {
    try {
      console.log('🔗 Connecting to printer:', printer.name);
      
      await BluetoothManager.connect(printer.address);
      
      this.connectedPrinter = printer;
      this._isConnected = true;
      await this.savePrinter(printer);
      
      console.log('✅ Successfully connected to printer:', printer.name);
      return true;
    } catch (error) {
      console.error('❌ Error connecting to printer:', error);
      this._isConnected = false;
      Alert.alert('Connection Error', 'Failed to connect to printer. Please try again.');
      return false;
    }
  }

  /**
   * Disconnect from current printer
   */
  async disconnectPrinter(): Promise<void> {
    try {
      if (this.connectedPrinter) {
        await BluetoothManager.disconnect();
        console.log('🔌 Disconnected from printer:', this.connectedPrinter.name);
        this.connectedPrinter = null;
        this._isConnected = false;
      }
    } catch (error) {
      console.error('❌ Error disconnecting printer:', error);
      this._isConnected = false;
    }
  }

  /**
   * Get current printer connection status
   */
  async getPrinterStatus(): Promise<PrinterStatus> {
    try {
      // Return internal connection state
      return {
        isConnected: this._isConnected,
        printerName: this.connectedPrinter?.name,
        printerAddress: this.connectedPrinter?.address,
      };
    } catch (error) {
      console.error('❌ Error getting printer status:', error);
      return { isConnected: false };
    }
  }

  /**
   * Save connected printer to storage
   */
  private async savePrinter(printer: BluetoothPrinter): Promise<void> {
    try {
      await AsyncStorage.setItem(SAVED_PRINTER_KEY, JSON.stringify(printer));
    } catch (error) {
      console.error('❌ Error saving printer:', error);
    }
  }

  /**
   * Load saved printer from storage
   */
  async loadSavedPrinter(): Promise<BluetoothPrinter | null> {
    try {
      const saved = await AsyncStorage.getItem(SAVED_PRINTER_KEY);
      if (saved) {
        const printer = JSON.parse(saved);
        this.connectedPrinter = printer;
        return printer;
      }
      return null;
    } catch (error) {
      console.error('❌ Error loading saved printer:', error);
      return null;
    }
  }

  /**
   * Auto-connect to saved printer if available
   */
  async autoConnect(): Promise<boolean> {
    try {
      const savedPrinter = await this.loadSavedPrinter();
      if (savedPrinter) {
        console.log('🔄 Auto-connecting to saved printer:', savedPrinter.name);
        const status = await this.getPrinterStatus();
        
        if (!status.isConnected) {
          return await this.connectPrinter(savedPrinter);
        }
        return true;
      }
      return false;
    } catch (error) {
      console.error('❌ Error auto-connecting:', error);
      return false;
    }
  }

  /**
   * Print receipt for 80mm thermal printer
   * Formats receipt using ESC/POS commands - matches ReceiptScreen template
   */
  async printReceipt(receiptData: {
    companyName: string;
    companyAddress?: string;
    companyPhone?: string;
    companyEmail?: string;
    companyWebsite?: string;
    companyVat?: string;
    orderNumber: string;
    orderDate: string;
    cashierName: string;
    cashierPhone?: string;
    customerName?: string;
    customerAddress?: string;
    previousOutstanding?: number;
    todayOutstanding?: number;
    items: Array<{
      name: string;
      quantity: number;
      price: number;
      total: number;
      isFreeItem?: boolean;
      lot_name?: string;
    }>;
    subtotal: number;
    customerDiscount?: number;
    customerDiscountPercentage?: number;
    billDiscount?: number;
    billDiscountPercentage?: number;
    total: number;
    payments?: Array<{
      methodName: string;
      amount: number;
      methodType?: string;
    }>;
  }): Promise<boolean> {
    try {
      const status = await this.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a printer first.');
        return false;
      }

      console.log('🖨️ Printing receipt to Bluetooth printer...');

      // Initialize printer
      await BluetoothEscposPrinter.printerInit();

      // ========== HEADER SECTION ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      
      // Company name (bold, larger font)
      await BluetoothEscposPrinter.printText(`${receiptData.companyName}\n`, {
        encoding: 'GBK',
        codepage: 0,
        widthtimes: 1,
        heigthtimes: 1,
        fonttype: 1,
      });

      // Company address - minimal spacing between lines
      if (receiptData.companyAddress) {
        const addressParts = receiptData.companyAddress.split(',');
        await BluetoothEscposPrinter.printText(addressParts.map(p => p.trim()).join('\n') + '\n', {});
      }
      
      // Contact details
      if (receiptData.companyPhone) {
        await BluetoothEscposPrinter.printText(`Tel: ${receiptData.companyPhone}\n`, {});
      }
      if (receiptData.companyEmail) {
        await BluetoothEscposPrinter.printText(`${receiptData.companyEmail}\n`, {});
      }
      if (receiptData.companyWebsite) {
        await BluetoothEscposPrinter.printText(`${receiptData.companyWebsite}\n`, {});
      }

      // ========== SALES INFO SECTION ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      
      // Sales officer - wider columns for 80mm paper (48 chars total)
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Sales officer', receiptData.cashierName],
        {}
      );
      
      // Sales rep contact
      if (receiptData.cashierPhone) {
        await BluetoothEscposPrinter.printColumn(
          [22, 26],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Sales rep contact', receiptData.cashierPhone],
          {}
        );
      }
      
      // Customer
      const customerDisplay = receiptData.customerName || 'Walk-in Customer';
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Customer', customerDisplay],
        {}
      );

      // ========== ORDER INFO SECTION ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('\n', {});
      
      // Order number (no bold prefix)
      await BluetoothEscposPrinter.printText(`${receiptData.orderNumber}\n`, {
        fonttype: 0,
        widthtimes: 0,
        heigthtimes: 0,
      });
      
      // Date
      await BluetoothEscposPrinter.printText(`${receiptData.orderDate}\n`, {});

      // ========== ITEMS SECTION ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printText('\n', {});
      
      for (const item of receiptData.items) {
        // Truncate long names smartly
        let displayName = item.name;
        if (displayName.length > 30) {
          displayName = displayName.substring(0, 27) + '...';
        }
        const freeLabel = item.isFreeItem ? ' (free)' : '';
        
        // Product name and price - use full width (48 chars)
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [displayName + freeLabel, `Rs. ${item.total.toFixed(2)}`],
          {}
        );
        
        // Quantity and unit price (with discount if applicable)
        // Skip quantity line if hideQuantityLine flag is set (e.g., for payment slips)
        if (!(item as any).hideQuantityLine) {
          const priceBeforeDiscount = (item as any).priceBeforeDiscount || item.price;
          const hasItemDiscount = (item as any).discount && (item as any).discount > 0;
          
          if (hasItemDiscount) {
            // Show original price (strikethrough effect with dashes) and discounted price
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${priceBeforeDiscount.toFixed(2)} -${(item as any).discount}% => Rs. ${item.price.toFixed(2)}`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          } else {
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${item.price.toFixed(2)} / Units`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          }
        }
        
        // Lot number
        if (item.lot_name) {
          await BluetoothEscposPrinter.printText(`Lot: ${item.lot_name}\n`, {});
        }
      }

      // Separator line
      await BluetoothEscposPrinter.printText('--------------------------------\n', {});

      // ========== TOTALS SECTION ==========
      const hasDiscount = (receiptData.customerDiscount && receiptData.customerDiscount > 0) || 
                          (receiptData.billDiscount && receiptData.billDiscount > 0);
      
      // Show subtotal only if there are discounts
      if (hasDiscount) {
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Subtotal', `Rs. ${receiptData.subtotal.toFixed(2)}`],
          {}
        );
      }

      // Customer discount
      if (receiptData.customerDiscount && receiptData.customerDiscount > 0) {
        const discLabel = `Cust. Disc. (${receiptData.customerDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [discLabel, `-Rs. ${receiptData.customerDiscount.toFixed(2)}`],
          {}
        );
      }

      // Bill discount
      if (receiptData.billDiscount && receiptData.billDiscount > 0) {
        const billDiscLabel = `Bill Disc. (${receiptData.billDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [billDiscLabel, `-Rs. ${receiptData.billDiscount.toFixed(2)}`],
          {}
        );
      }

      // Total savings message (if discounts exist)
      if (hasDiscount) {
        const totalSavings = (receiptData.customerDiscount || 0) + (receiptData.billDiscount || 0);
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
        await BluetoothEscposPrinter.printText(
          `You Saved: Rs. ${totalSavings.toFixed(2)}\n`,
          { fonttype: 1 }
        );
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      }

      await BluetoothEscposPrinter.printText('\n', {});

      // TOTAL (bold, prominent, larger font)
      await BluetoothEscposPrinter.printText('TOTAL', {
        fonttype: 1,
        widthtimes: 1,
        heigthtimes: 1,
      });
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.RIGHT);
      await BluetoothEscposPrinter.printText(`Rs. ${receiptData.total.toFixed(2)}\n`, {
        fonttype: 1,
        widthtimes: 1,
        heigthtimes: 1,
      });
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      await BluetoothEscposPrinter.printText('\n', {});

      // ========== PAYMENT SECTION ==========
      if (receiptData.payments && receiptData.payments.length > 0) {
        await BluetoothEscposPrinter.printText('Paid With\n', { fonttype: 1 });
        await BluetoothEscposPrinter.printText('\n', {});
        
        for (const payment of receiptData.payments) {
          await BluetoothEscposPrinter.printColumn(
            [32, 16],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            [payment.methodName, `Rs. ${payment.amount.toFixed(2)}`],
            {}
          );
        }
      }

      // ========== OUTSTANDING SECTION ==========
      if (receiptData.todayOutstanding && receiptData.todayOutstanding > 0) {
        await BluetoothEscposPrinter.printText('\n', {});
        await BluetoothEscposPrinter.printText('Outstanding Details\n', { fonttype: 1 });
        await BluetoothEscposPrinter.printText('\n', {});
        
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Today Outstanding', `Rs. ${receiptData.todayOutstanding.toFixed(2)}`],
          {}
        );
        
        // Always show previous outstanding when there's today outstanding (even if 0)
        const previousAmount = receiptData.previousOutstanding || 0;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Previous Outstanding', `Rs. ${previousAmount.toFixed(2)}`],
          {}
        );
        
        const totalOutstanding = receiptData.todayOutstanding + previousAmount;
        await BluetoothEscposPrinter.printText('  ----------------------------\n', {});
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Total Outstanding', `Rs. ${totalOutstanding.toFixed(2)}`],
          { fonttype: 1 }
        );
      }

      // ========== FOOTER SECTION ==========
      await BluetoothEscposPrinter.printText('\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      
      // Thank You message
      await BluetoothEscposPrinter.printText('Thank You!\n', { fonttype: 1 });
      await BluetoothEscposPrinter.printText('\n', {});
      
      // Software info
      await BluetoothEscposPrinter.printText('Software Solutions by Cygnusone\n', {});
      await BluetoothEscposPrinter.printText('www.cygnusonesl.com | 0755105531\n', {});

      // Feed paper for tear-off
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Receipt printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing receipt:', error);
      // Reset connection state on print failure - printer might be disconnected
      this._isConnected = false;
      Alert.alert('Print Error', 'Failed to print receipt. Please check printer connection.');
      return false;
    }
  }

  /**
   * Test print - prints a simple test page
   */
  async testPrint(): Promise<boolean> {
    try {
      const status = await this.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a printer first.');
        return false;
      }

      await BluetoothEscposPrinter.printerInit();
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      
      await BluetoothEscposPrinter.printText('=== TEST PRINT ===\n\n', {
        fonttype: 1,
        widthtimes: 1,
        heigthtimes: 1,
      });

      await BluetoothEscposPrinter.printText(`Printer: ${status.printerName}\n`, {});
      await BluetoothEscposPrinter.printText(`Date: ${new Date().toLocaleString()}\n`, {});
      await BluetoothEscposPrinter.printText('\nTest Successful!\n\n\n', {});

      console.log('✅ Test print completed');
      return true;
    } catch (error) {
      console.error('❌ Test print failed:', error);
      // Reset connection state on print failure - printer might be disconnected
      this._isConnected = false;
      Alert.alert('Test Print Failed', 'Unable to print test page.');
      return false;
    }
  }

  /**
   * Print Stock Report - Matches the original HTML template exactly
   */
  async printStockReport(data: {
    products: Array<{
      name: string;
      default_code: string | null;
      qty_available: number;
      sold_quantity: number;
      returned_quantity: number;
      free_issue_quantity: number;
    }>;
    salesRepName: string;
    totalOnHand: number;
    totalSales: number;
    totalReturned: number;
    totalFreeIssue: number;
  }): Promise<boolean> {
    try {
      const status = await this.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a printer first.');
        return false;
      }

      console.log('🖨️ Printing stock report to Bluetooth printer...');

      // Initialize printer
      await BluetoothEscposPrinter.printerInit();

      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US');
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

      // ========== HEADER ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('STOCK REPORT\n', { fonttype: 1 });
      await BluetoothEscposPrinter.printText(`Sales Rep: ${data.salesRepName}\n`, {});
      await BluetoothEscposPrinter.printText(`${dateStr} ${timeStr}\n`, {});

      // ========== SUMMARY ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('SUMMARY\n', { fonttype: 1 });
      
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total On Hand:', `${data.totalOnHand}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Sales:', `${data.totalSales}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Returns:', `${data.totalReturned}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Free Issues:', `${data.totalFreeIssue}`],
        {}
      );

      // ========== PRODUCT DETAILS ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('PRODUCT DETAILS\n', { fonttype: 1 });

      // Print each product
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      for (const product of data.products) {
        // Product name
        const productName = product.name.length > 45 ? product.name.substring(0, 42) + '...' : product.name;
        await BluetoothEscposPrinter.printText(`${productName}\n`, {});
        
        // Product code (right aligned if available)
        if (product.default_code) {
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.RIGHT);
          await BluetoothEscposPrinter.printText(`${product.default_code}\n`, {});
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
        }
        
        // Quantity labels in 4 columns
        await BluetoothEscposPrinter.printColumn(
          [12, 12, 12, 12],
          [
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT
          ],
          ['On Hand', 'Sold', 'Returns', 'Free'],
          {}
        );
        
        // Values in 4 columns
        await BluetoothEscposPrinter.printColumn(
          [12, 12, 12, 12],
          [
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT,
            BluetoothEscposPrinter.ALIGN.LEFT
          ],
          [
            `${product.qty_available}`,
            `${product.sold_quantity}`,
            `${product.returned_quantity}`,
            `${product.free_issue_quantity}`
          ],
          {}
        );
      }

      // ========== FOOTER ==========
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`Generated on ${dateStr} at ${timeStr}\n`, {});
      await BluetoothEscposPrinter.printText(`Total Products: ${data.products.length}\n`, {});
      
      // Feed paper for tear-off
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Stock report printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing stock report:', error);
      this._isConnected = false;
      Alert.alert('Print Error', 'Failed to print stock report. Please check printer connection.');
      return false;
    }
  }
}

export const bluetoothPrinterService = new BluetoothPrinterService();
export default bluetoothPrinterService;
