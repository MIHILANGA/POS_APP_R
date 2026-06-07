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

          if (!granted) {
            console.error('❌ PermissionsAndroid.requestMultiple returned null');
            return false;
          }

          const scanResult = granted['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED;
          const connectResult = granted['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED;

          console.log('📋 Permission results:', { scanResult, connectResult });

          if (!scanResult || !connectResult) {
            Alert.alert(
              'Permissions Required',
              'Bluetooth SCAN and CONNECT permissions are required to find and connect to printers. Please grant these permissions in Settings.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Open Settings', onPress: () => {
                    Linking.openSettings();
                  }
                }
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
          (BluetoothManager as any).EVENT_DEVICE_ALREADY_PAIRED,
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
    customerBalance?: number;
    invoiceOutstanding?: number;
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
        // Remove empty parts and clean up the address
        const cleanAddress = receiptData.companyAddress
          .split(',')
          .map(part => part.trim())
          .filter(part => part.length > 0)
          .join(', ');
        await BluetoothEscposPrinter.printText(`${cleanAddress}\n`, {
          encoding: 'GBK',
          codepage: 0,
          widthtimes: 0,
          heigthtimes: 0,
          fonttype: 1,
        });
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
      await BluetoothEscposPrinter.printText('----------------------------------------------\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['  Sales officer', receiptData.cashierName],
        {}
      );

      // Always show phone line (show N/A if not available)
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['  Phone', receiptData.cashierPhone || 'N/A'],
        {}
      );

      const customerDisplay = receiptData.customerName || 'Walk-in Customer';
      await BluetoothEscposPrinter.printColumn(
        [22, 26],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['  Customer', customerDisplay],
        {}
      );

      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`${receiptData.orderNumber}\n`, {
        fonttype: 0,
        widthtimes: 0,
        heigthtimes: 0,
      });

      await BluetoothEscposPrinter.printText(`${receiptData.orderDate}\n`, {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printText('----------------------------------------------\n', {});
      // Separate items into categories
      const normalItems = receiptData.items.filter(item => !item.isFreeItem && item.quantity > 0);
      const freeItems = receiptData.items.filter(item => item.isFreeItem && item.quantity > 0);
      const refundItems = receiptData.items.filter(item => item.quantity < 0); // Includes both normal and free refund items

      // Print normal items with numbering
      let itemNumber = 1;
      for (const item of normalItems) {
        let displayName = item.name;
        const numPrefix = `${itemNumber}.`;
        const maxNameLen = 28 - numPrefix.length;
        if (displayName.length > maxNameLen) {
          displayName = displayName.substring(0, maxNameLen - 3) + '...';
        }
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  ' + numPrefix + displayName, `Rs. ${item.total.toFixed(2)}`],
          {}
        );

        if (!(item as any).hideQuantityLine) {
          const priceBeforeDiscount = (item as any).priceBeforeDiscount || item.price;
          const hasItemDiscount = (item as any).discount && (item as any).discount > 0;

          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
          if (hasItemDiscount) {
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${priceBeforeDiscount.toFixed(2)} -${(item as any).discount}% => Rs. ${item.price.toFixed(2)}`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          } else {
            const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${item.price.toFixed(2)} / Units`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
          }
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
        }

        // Lot number hidden as per requirement
        // if (item.lot_name) {
        //   await BluetoothEscposPrinter.printText(`  Lot: ${item.lot_name}\n`, {});
        // }
        // Small space after product+qty block before next item
        await BluetoothEscposPrinter.printText(' \n', {});
        itemNumber++;
      }

      // Print free items section (only positive quantity free items)
      if (freeItems.length > 0) {
        await BluetoothEscposPrinter.printText('  FREE ITEMS\n', {
          fonttype: 0,
          widthtimes: 0,
          heigthtimes: 0,
        });
        await BluetoothEscposPrinter.printText('  ----------------------------------------------\n', {});
        let freeItemNumber = 1;
        for (const item of freeItems) {
          let displayName = item.name;
          const freeNumPrefix = `${freeItemNumber}.`;
          const maxFreeNameLen = 22 - freeNumPrefix.length;
          if (displayName.length > maxFreeNameLen) {
            displayName = displayName.substring(0, maxFreeNameLen - 3) + '...';
          }
          await BluetoothEscposPrinter.printColumn(
            [32, 16],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            ['  ' + freeNumPrefix + displayName + ' (Free)', `Rs. ${item.total.toFixed(2)}`],
            {}
          );

          if (!(item as any).hideQuantityLine) {
            await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
            const qtyPriceText = `${item.quantity.toFixed(2)} Units`;
            await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
            await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
          }

          // Don't print lot number for free items
          // Small space after product+qty block before next item
          await BluetoothEscposPrinter.printText(' \n', {});
          freeItemNumber++;
        }
      }

      // Print refund items section
      if (refundItems.length > 0) {
        await BluetoothEscposPrinter.printText('  REFUND ITEMS\n', {
          fonttype: 0,
          widthtimes: 0,
          heigthtimes: 0,
        });
        await BluetoothEscposPrinter.printText('  ----------------------------------------------\n', {});
        let refundItemNumber = 1;
        for (const item of refundItems) {
          let displayName = item.name;
          const freeLabel = item.isFreeItem ? ' (Free)' : '';
          const refundNumPrefix = `${refundItemNumber}.`;
          const maxLen = item.isFreeItem ? (20 - refundNumPrefix.length) : (26 - refundNumPrefix.length);
          if (displayName.length > maxLen) {
            displayName = displayName.substring(0, maxLen - 3) + '...';
          }
          await BluetoothEscposPrinter.printColumn(
            [32, 16],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            ['  ' + refundNumPrefix + displayName + freeLabel, `Rs. ${item.total.toFixed(2)}`],
            {}
          );

          if (!(item as any).hideQuantityLine) {
            const priceBeforeDiscount = (item as any).priceBeforeDiscount || item.price;
            const hasItemDiscount = (item as any).discount && (item as any).discount > 0;

            await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
            if (hasItemDiscount) {
              const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${priceBeforeDiscount.toFixed(2)} -${(item as any).discount}% => Rs. ${item.price.toFixed(2)}`;
              await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
            } else {
              const qtyPriceText = `${item.quantity.toFixed(2)} Units x Rs. ${item.price.toFixed(2)} / Units`;
              await BluetoothEscposPrinter.printText(`${qtyPriceText}\n`, {});
            }
            await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
          }

          // Lot number hidden as per requirement
          // if (item.lot_name) {
          //   await BluetoothEscposPrinter.printText(`  Lot: ${item.lot_name}\n`, {});
          // }
          // Small space after product+qty block before next item
          await BluetoothEscposPrinter.printText(' \n', {});
          refundItemNumber++;
        }
      }

      await BluetoothEscposPrinter.printText('  ----------------------------------------------\n', {});

      const hasDiscount = (receiptData.customerDiscount && receiptData.customerDiscount > 0) ||
        (receiptData.billDiscount && receiptData.billDiscount > 0);

      if (hasDiscount) {
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  Subtotal', `Rs. ${receiptData.subtotal.toFixed(2)}`],
          {}
        );
      }

      if (receiptData.customerDiscount && receiptData.customerDiscount > 0) {
        const discLabel = `Cust. Disc. (${receiptData.customerDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  ' + discLabel, `-Rs. ${receiptData.customerDiscount.toFixed(2)}`],
          {}
        );
      }

      if (receiptData.billDiscount && receiptData.billDiscount > 0) {
        const billDiscLabel = `Bill Disc. (${receiptData.billDiscountPercentage?.toFixed(1)}%)`;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  ' + billDiscLabel, `-Rs. ${receiptData.billDiscount.toFixed(2)}`],
          {}
        );
      }

      if (hasDiscount) {
        const totalSavings = (receiptData.customerDiscount || 0) + (receiptData.billDiscount || 0);
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
        await BluetoothEscposPrinter.printText(
          `You Saved: Rs. ${totalSavings.toFixed(2)}\n`,
          {}
        );
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      }

      await BluetoothEscposPrinter.printText('TOTAL ', {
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

      if (receiptData.payments && receiptData.payments.length > 0) {
        await BluetoothEscposPrinter.printText('  Paid With\n', {});

        for (const payment of receiptData.payments) {
          await BluetoothEscposPrinter.printColumn(
            [32, 16],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            ['  ' + payment.methodName, `Rs. ${payment.amount.toFixed(2)}`],
            {}
          );
        }
      }

      if (receiptData.customerBalance !== undefined && receiptData.customerBalance !== null) {
        await BluetoothEscposPrinter.printText('  Outstanding Details\n', {});

        if (receiptData.invoiceOutstanding !== undefined && receiptData.invoiceOutstanding !== null) {
          await BluetoothEscposPrinter.printColumn(
            [32, 16],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            ['  Invoice Outstanding', `Rs. ${receiptData.invoiceOutstanding.toFixed(2)}`],
            {}
          );
          await BluetoothEscposPrinter.printText('  ----------------------------------------------\n', {});
        }

        await BluetoothEscposPrinter.printText('OUTSTANDING ', {
          fonttype: 1,
          widthtimes: 1,
          heigthtimes: 1,
        });
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.RIGHT);
        await BluetoothEscposPrinter.printText(`Rs. ${receiptData.customerBalance.toFixed(2)}\n`, {
          fonttype: 1,
          widthtimes: 1,
          heigthtimes: 1,
        });
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      } else if (receiptData.todayOutstanding !== undefined && receiptData.todayOutstanding !== null) {
        await BluetoothEscposPrinter.printText('  Outstanding Details\n', {});

        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  This Bill Outstanding', `Rs. ${receiptData.todayOutstanding.toFixed(2)}`],
          {}
        );

        const previousAmount = receiptData.previousOutstanding || 0;
        await BluetoothEscposPrinter.printColumn(
          [32, 16],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['  Previous Outstanding', `Rs. ${previousAmount.toFixed(2)}`],
          {}
        );

        const totalOutstanding = receiptData.todayOutstanding + previousAmount;
        await BluetoothEscposPrinter.printText('  ----------------------------------------------\n', {});

        await BluetoothEscposPrinter.printText('OUTSTANDING ', {
          fonttype: 1,
          widthtimes: 1,
          heigthtimes: 1,
        });
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.RIGHT);
        await BluetoothEscposPrinter.printText(`Rs. ${totalOutstanding.toFixed(2)}\n`, {
          fonttype: 1,
          widthtimes: 1,
          heigthtimes: 1,
        });
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      }

      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText('\n', {});
      await BluetoothEscposPrinter.printText('Thank You!\n', {});
      await BluetoothEscposPrinter.printText('Software Solutions by CygnusOne\n', {});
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
      load_quantity: number;
      sold_quantity: number;
      returned_quantity: number;
      good_returned_quantity: number;
      free_issue_quantity: number;
    }>;
    salesRepName: string;
    totalAvailable: number;
    totalReturned: number;
    totalFreeIssue: number;
    billCount: number;
    printCount: number;
    /** POS bill payment lines grouped by journal */
    paymentSummaries?: Array<{
      paymentMethodName: string;
      totalAmount: number;
      count: number;
    }>;
    /** Customer direct payments grouped by journal */
    directPaymentSummaries?: Array<{
      paymentMethodName: string;
      totalAmount: number;
      count: number;
    }>;
  }): Promise<boolean> {
    try {
      console.log('🖨️ printStockReport called with data:', {
        productsCount: data.products.length,
        salesRepName: data.salesRepName,
        billCount: data.billCount,
        printCount: data.printCount,
      });

      const status = await this.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a printer first.');
        return false;
      }

      await BluetoothEscposPrinter.printerInit();

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      const sep = '--------------------------------';

      // ---- Header ----
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`STOCK REPORT - ${dateStr} ${timeStr}\n`, { fonttype: 1 });
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printText(`Sales Rep: ${data.salesRepName}\n`, {});
      await BluetoothEscposPrinter.printText(`Print Date: ${dateStr} ${timeStr}\n`, {});

      // ---- Summary ----
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Load Count:', `${data.products.reduce((sum, p) => sum + p.load_quantity, 0)}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total G.Ret Count:', `${data.products.reduce((sum, p) => sum + p.good_returned_quantity, 0)}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Available Count:', `${data.totalAvailable}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Bill Count:', `${data.billCount}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Returns Count:', `${data.totalReturned}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Free Issues Count:', `${data.totalFreeIssue}`],
        {}
      );
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});

      // ---- Payment Summary ----
      const hasBill = data.paymentSummaries && data.paymentSummaries.length > 0;
      const hasDirect = data.directPaymentSummaries && data.directPaymentSummaries.length > 0;

      if (hasBill || hasDirect) {
        let grandTotal = 0;

        const printSection = async (
          title: string,
          lines: Array<{ paymentMethodName: string; totalAmount: number; count: number }>,
        ) => {
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
          await BluetoothEscposPrinter.printText(`${title}\n`, {});
          await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
          await BluetoothEscposPrinter.printText(`${sep}\n`, {});
          for (const ps of lines) {
            const amtStr = ps.totalAmount.toFixed(2);
            const countSuffix = ` : ${ps.count}`;
            const maxNameLen = 22 - countSuffix.length;
            const truncName = ps.paymentMethodName.length > maxNameLen
              ? ps.paymentMethodName.substring(0, maxNameLen - 2) + '..'
              : ps.paymentMethodName;
            await BluetoothEscposPrinter.printColumn(
              [22, 26],
              [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
              [`${truncName}${countSuffix}`, amtStr],
              {}
            );
            grandTotal += ps.totalAmount;
          }
        };

        if (hasBill) {
          await printSection('BILL PAYMENT SUMMARY', data.paymentSummaries!);
        }
        if (hasDirect) {
          if (hasBill) {
            await BluetoothEscposPrinter.printText(`${sep}\n`, {});
          }
          await printSection('DIRECT PAYMENTS', data.directPaymentSummaries!);
        }

        await BluetoothEscposPrinter.printText(`${sep}\n`, {});
        await BluetoothEscposPrinter.printColumn(
          [22, 26],
          [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
          ['TOTAL COLLECTED', grandTotal.toFixed(2)],
          {}
        );

        // Cash-only total (bill + direct)
        const allLines = [
          ...(data.paymentSummaries || []),
          ...(data.directPaymentSummaries || []),
        ];
        const totalCash = allLines
          .filter(ps => ps.paymentMethodName.toLowerCase().includes('cash'))
          .reduce((sum, ps) => sum + ps.totalAmount, 0);
        if (totalCash > 0) {
          await BluetoothEscposPrinter.printColumn(
            [22, 26],
            [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
            ['TOTAL CASH COLLECTED', totalCash.toFixed(2)],
            {}
          );
        }

        await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      }

      // ---- Product Table Header ----
      // Columns: [13, 7, 7, 7, 7, 7] = 48 chars total
      const COL_WIDTHS = [13, 7, 7, 7, 7, 7];
      const ALIGNS = [
        BluetoothEscposPrinter.ALIGN.LEFT,
        BluetoothEscposPrinter.ALIGN.RIGHT,
        BluetoothEscposPrinter.ALIGN.RIGHT,
        BluetoothEscposPrinter.ALIGN.RIGHT,
        BluetoothEscposPrinter.ALIGN.RIGHT,
        BluetoothEscposPrinter.ALIGN.RIGHT,
      ];
      await BluetoothEscposPrinter.printColumn(COL_WIDTHS, ALIGNS, ['ITEM', 'LOAD', 'G.RET', 'SALE', 'FREE', 'BAL'], {});
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});

      // ---- Products ----
      for (let i = 0; i < data.products.length; i++) {
        const p = data.products[i];
        const load = p.load_quantity ?? 0;
        const gRet = p.good_returned_quantity ?? 0;
        const balance = p.qty_available;
        const maxName = 46;
        const productLabel = `(${i + 1}) ${p.name}`;
        const nameLine = productLabel.length > maxName
          ? productLabel.substring(0, maxName - 3) + '...'
          : productLabel;

        await BluetoothEscposPrinter.printText(`${nameLine}\n`, {});
        await BluetoothEscposPrinter.printColumn(
          COL_WIDTHS,
          ALIGNS,
          ['', String(load), String(gRet), String(p.sold_quantity), String(p.free_issue_quantity), String(balance)],
          {}
        );
      }

      // ---- Return Items Section ----
      const returnProducts = data.products.filter(p => p.returned_quantity > 0);
      if (returnProducts.length > 0) {
        await BluetoothEscposPrinter.printText(`${sep}\n`, {});
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
        await BluetoothEscposPrinter.printText('**** Return Items ****\n', { fonttype: 1 });
        await BluetoothEscposPrinter.printText(`${sep}\n`, {});
        await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
        for (let i = 0; i < returnProducts.length; i++) {
          const rp = returnProducts[i];
          const qty = String(rp.returned_quantity).padStart(2, '0');
          const suffix = ` : ${qty}`; // 5 chars e.g. " : 03"
          const prefix = `(${i + 1}) `;  // 4-5 chars
          const maxNameLen = 47 - suffix.length - prefix.length;
          const truncName = rp.name.length > maxNameLen
            ? rp.name.substring(0, maxNameLen - 3) + '...'
            : rp.name;
          const line = `${prefix}${truncName}${suffix}`;
          await BluetoothEscposPrinter.printText(`${line}\n`, {});
        }
      }

      // ---- Footer ----
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(
        `PRINT COUNT : ${String(data.printCount).padStart(2, '0')}\n`,
        { fonttype: 1 }
      );
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Stock report printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing stock report:', error);
      this._isConnected = false;
      Alert.alert('Print Error', `Failed to print stock report. Please check printer connection.\n\nError: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async printAdvancedStockReport(data: {
    products: import('./ProductReportService').AdvancedStockReportData[],
    salesRepName: string,
    printCount?: number
  }): Promise<boolean> {
    try {
      console.log('🖨️ Printing advanced stock report...');
      if (!this._isConnected) {
        throw new Error('Printer is not connected.');
      }

      const now = new Date();
      const dateStr = now.toLocaleDateString();
      const timeStr = now.toLocaleTimeString();
      const sep = '-'.repeat(48);

      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(`ADVANCED STOCK DIFFERENCE REPORT\n`, { fonttype: 1 });
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);
      await BluetoothEscposPrinter.printText(`Sales Rep: ${data.salesRepName}\n`, {});
      await BluetoothEscposPrinter.printText(`Print Date: ${dateStr} ${timeStr}\n`, {});
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});

      const totalDiff = data.products.reduce((acc, p) => acc + p.difference_qty, 0);
      const totalDiffValue = data.products.reduce((acc, p) => acc + p.difference_value, 0);

      // Summary
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Products:', `${data.products.length}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Difference:', `${totalDiff}`],
        {}
      );
      await BluetoothEscposPrinter.printColumn(
        [24, 24],
        [BluetoothEscposPrinter.ALIGN.LEFT, BluetoothEscposPrinter.ALIGN.RIGHT],
        ['Total Diff Value:', `${totalDiffValue.toFixed(2)}`],
        {}
      );
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});

      for (let i = 0; i < data.products.length; i++) {
        const p = data.products[i];
        const maxName = 46;
        const productLabel = `(${i + 1}) ${p.name}`;
        const nameLine = productLabel.length > maxName ? productLabel.substring(0, maxName - 3) + '...' : productLabel;

        await BluetoothEscposPrinter.printText(`${nameLine}\n`, {});

        await BluetoothEscposPrinter.printText(`  LOAD:${String(p.loading_qty).padStart(4)} | BAL:${String(p.balance_stock).padStart(4)} | UNLOAD:${String(p.unloading_qty).padStart(4)}\n`, {});
        await BluetoothEscposPrinter.printText(`  SALE:${String(p.sales_qty).padStart(4)} | FRE:${String(p.free_issue_qty).padStart(4)} | RET(G):${String(p.finish_good_qty).padStart(4)}\n`, {});

        if (p.expired_qty > 0 || p.transport_damage_qty > 0 || p.production_damage_qty > 0 || p.other_damage_qty > 0) {
          await BluetoothEscposPrinter.printText(`  RET-EXP:${String(p.expired_qty).padStart(3)} | TD:${String(p.transport_damage_qty).padStart(3)} | PD:${String(p.production_damage_qty).padStart(3)} | OTH:${String(p.other_damage_qty).padStart(3)}\n`, {});
        }

        await BluetoothEscposPrinter.printText(`  DIFF:${String(p.difference_qty).padStart(4)} | VAL: ${p.difference_value.toFixed(2)}\n`, {});
        await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      }

      // ---- Footer ----
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.CENTER);
      await BluetoothEscposPrinter.printText(
        `PRINT COUNT : ${String(data.printCount || 1).padStart(2, '0')}\n`,
        { fonttype: 1 }
      );
      await BluetoothEscposPrinter.printText(`${sep}\n`, {});
      await BluetoothEscposPrinter.printText('\n\n\n', {});
      await BluetoothEscposPrinter.printerAlign(BluetoothEscposPrinter.ALIGN.LEFT);

      console.log('✅ Advanced Stock report printed successfully');
      return true;
    } catch (error) {
      console.error('❌ Error printing advanced stock report:', error);
      this._isConnected = false;
      return false;
    }
  }
}

export const bluetoothPrinterService = new BluetoothPrinterService();
export default bluetoothPrinterService;
