/**
 * Type definitions for react-native-bluetooth-escpos-printer
 * Auto-generated for Bluetooth printer integration
 */

declare module 'react-native-bluetooth-escpos-printer' {
  export interface BluetoothDevice {
    name: string;
    address: string;
  }

  export interface PrintOptions {
    encoding?: string;
    codepage?: number;
    widthtimes?: number;
    heigthtimes?: number;
    fonttype?: number;
  }

  export class BluetoothManager {
    static connect(address: string): Promise<void>;
    static disconnect(): Promise<void>;
    static isBluetoothEnabled(): Promise<boolean>;
    static enableBluetooth(): Promise<void>;
    static scanDevices(): Promise<{ devices: string }>;
  }

  export class BluetoothEscposPrinter {
    static ALIGN: {
      LEFT: number;
      CENTER: number;
      RIGHT: number;
    };

    static printerInit(): Promise<void>;
    static printerAlign(align: number): Promise<void>;
    static printText(text: string, options?: PrintOptions): Promise<void>;
    static printColumn(
      columnWidths: number[],
      columnAligns: number[],
      columnTexts: string[],
      options?: PrintOptions
    ): Promise<void>;
    static setBlob(base64: string): Promise<void>;
    static printPic(base64: string, options?: { width?: number; left?: number }): Promise<void>;
  }
}
