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

  async requestBluetoothPermissions(): Promise<boolean> {
    if (Platform.OS === 'android') {
      try {
        const androidVersion = Platform.Version;
        console.log('📱 Android Version:', androidVersion);

        if (androidVersion >= 31) {
          console.log('🔐 Requesting Android 12+ Bluetooth permissions...');
          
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
    return true;
  }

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

  async isBluetoothEnabled(): Promise<boolean> {
    try {
      const enabled = await BluetoothManager.isBluetoothEnabled();
      return enabled;
    } catch (error) {
      console.error('❌ Error checking Bluetooth status:', error);
      return false;
    }
  }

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

      console.log('📡 Fetching paired devices...');
      
      return new Promise((resolve, reject) => {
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

        BluetoothManager.scanDevices()
          .then(() => {
            console.log('✅ Scan initiated successfully');
          })
          .catch((error: any) => {
            console.error('❌ Error initiating scan:', error);
            subscription.remove();
            reject(error);
          });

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

  async getPrinterStatus(): Promise<PrinterStatus> {
    try {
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

  private async savePrinter(printer: BluetoothPrinter): Promise<void> {
    try {
      await AsyncStorage.setItem(SAVED_PRINTER_KEY, JSON.stringify(printer));
    } catch (error) {
      console.error('❌ Error saving printer:', error);
    }
  }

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

      await BluetoothEscposPrinter.printerInit();
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`${receiptData.companyName}\n`, {
        encoding: 'GBK',
        codepage: 0,
        widthtimes: 1,
        heigthtimes: 1,
        fonttype: 1,
      });

      if (receiptData.companyAddress) {
        const addressParts = receiptData.companyAddress.split(',');
        await BluetoothEscposPrinter.printText(addressParts.map(p => p.trim()).join('\n') + '\n', {});
      }
      
      if (receiptData.companyPhone) {
        await BluetoothEscposPrinter.printText(`Tel: ${receiptData.companyPhone}\n`, {});
      }
      if (receiptData.companyEmail) {
        await BluetoothEscposPrinter.printText(`${receiptData.companyEmail}\n`, {});
      }
      if (receiptData.companyWebsite) {
        await BluetoothEscposPrinter.printText(`${receiptData.companyWebsite}\n`, {});
      }

      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Sales officer', receiptData.cashierName],
        {}
      );
      
      if (receiptData.cashierPhone) {
        await BluetoothEscposPrinter.printColumn(
          [22, 26],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Sales rep contact', receiptData.cashierPhone],
          {}
        );
      }
      
      const customerDisplay = receiptData.customerName || 'Walk-in Customer';
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Customer', customerDisplay],
        {}
      );

      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('\n', {});
      await BluetoothEscposPrinter.printText(`${receiptData.orderNumber}\n`, {
        fonttype: 0,
        widthtimes: 0,
        heigthtimes: 0,
      });
      
      await BluetoothEscposPrinter.printText(`${receiptData.orderDate}\n`, {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printText('\n', {});
      
      for (const item of receiptData.items) {
        let displayName = item.name;
        if (displayName.length > 30) {
          displayName = displayName.substring(0, 27) + '...';
        }
        const freeLabel = item.isFreeItem ? ' (free)' : '';
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [displayName + freeLabel, `Rs. ${item.total.toFixed(2)}`],
          {}
        );
        
        if (!(item as any).hideQuantityLine) {
          const priceBeforeDiscount = (item as any).priceBeforeDiscount || item.price;
          const hasItemDiscount = (item as any).discount && (item as any).discount > 0;
          
          if (hasItemDiscount) {
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${priceBeforeDiscount.toFixed(2)} -${(item as any).discount}% => Rs. ${item.price.toFixed(2)}`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          } else {
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${item.price.toFixed(2)} / Units`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          }
        }
        
        if (item.lot_name) {
          await BluetoothEscposPrinter.printText(`Lot: ${item.lot_name}\n`, {});
        }
      }

      await BluetoothEscposPrinter.printText('------------------------------------------------\n', {});

      const hasDiscount = (receiptData.customerDiscount && receiptData.customerDiscount > 0) || 
                          (receiptData.billDiscount && receiptData.billDiscount > 0);
      
      if (hasDiscount) {
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Subtotal', `Rs. ${receiptData.subtotal.toFixed(2)}`],
          {}
        );
      }

      if (receiptData.customerDiscount && receiptData.customerDiscount > 0) {
        const discLabel = `Cust. Disc. (${receiptData.customerDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [discLabel, `-Rs. ${receiptData.customerDiscount.toFixed(2)}`],
          {}
        );
      }

      if (receiptData.billDiscount && receiptData.billDiscount > 0) {
        const billDiscLabel = `Bill Disc. (${receiptData.billDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          [billDiscLabel, `-Rs. ${receiptData.billDiscount.toFixed(2)}`],
          {}
        );
      }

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
        
        const previousAmount = receiptData.previousOutstanding || 0;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Previous Outstanding', `Rs. ${previousAmount.toFixed(2)}`],
          {}
        );
        
        const totalOutstanding = receiptData.todayOutstanding + previousAmount;
        await BluetoothEscposPrinter.printText('  ------------------------------------------------\n', {});
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['Total Outstanding', `Rs. ${totalOutstanding.toFixed(2)}`],
          { fonttype: 1 }
        );
      }

      await BluetoothEscposPrinter.printText('\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('Thank You!\n', { fonttype: 1 });
      await BluetoothEscposPrinter.printText('\n', {});
      await BluetoothEscposPrinter.printText('Software Solutions by Cygnusone\n', {});
      await BluetoothEscposPrinter.printText('www.cygnusonesl.com | 0755105531\n', {});
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Receipt printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing receipt:', error);
      this._isConnected = false;
      Alert.alert('Print Error', 'Failed to print receipt. Please check printer connection.');
      return false;
    }
  }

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
      this._isConnected = false;
      Alert.alert('Test Print Failed', 'Unable to print test page.');
      return false;
    }
  }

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
      console.log('🖨️ printStockReport called with data:', {
        productsCount: data.products.length,
        salesRepName: data.salesRepName,
        totals: {
          onHand: data.totalOnHand,
          sales: data.totalSales,
          returned: data.totalReturned,
          freeIssue: data.totalFreeIssue,
        }
      });
      
      const status = await this.getPrinterStatus();
      console.log('📱 Printer status check:', status);
      
      if (!status.isConnected) {
        console.log('❌ Printer not connected in printStockReport');
        Alert.alert('Printer Not Connected', 'Please connect to a printer first.');
        return false;
      }

      console.log('🖨️ Printing stock report to Bluetooth printer...');
      console.log('📝 Initializing printer...');
      await BluetoothEscposPrinter.printerInit();

      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US');
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

      console.log('📝 Printing header...');
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('STOCK REPORT\n', { fonttype: 1 });
      await BluetoothEscposPrinter.printText(`Sales Rep: ${data.salesRepName}\n`, {});
      await BluetoothEscposPrinter.printText(`${dateStr} ${timeStr}\n`, {});
      
      console.log('📝 Printing summary...');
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

      console.log('📝 Printing product details header...');
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('PRODUCT DETAILS\n', { fonttype: 1 });
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      
      console.log(`📝 Printing ${data.products.length} products...`);
      for (let i = 0; i < data.products.length; i++) {
        const product = data.products[i];
        console.log(`📦 Printing product ${i + 1}/${data.products.length}: ${product.name}`);
        
        const productName = product.name.length > 45 ? product.name.substring(0, 42) + '...' : product.name;
        await BluetoothEscposPrinter.printText(`${productName}\n`, {});
        
        if (product.default_code) {
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.RIGHT);
          await BluetoothEscposPrinter.printText(`${product.default_code}\n`, {});
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
        }
        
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

      console.log('📝 Printing footer...');
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`Generated on ${dateStr} at ${timeStr}\n`, {});
      await BluetoothEscposPrinter.printText(`Total Products: ${data.products.length}\n`, {});
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Stock report printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing stock report:', error);
      console.error('❌ Error details:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
      this._isConnected = false;
      Alert.alert('Print Error', `Failed to print stock report. Please check printer connection.\n\nError: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }
}

export const bluetoothPrinterService = new BluetoothPrinterService();
export default bluetoothPrinterService;
