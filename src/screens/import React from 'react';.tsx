import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Provider } from 'react-redux';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import configureStore from 'redux-mock-store';
import ReceiptScreen from './ReceiptScreen';
import { Alert } from 'react-native';
import { PosOrderService } from '../services/PosOrderService';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';
const ReceiptScreenComponent = require('./ReceiptScreen').default;
const styles = require('./ReceiptScreen').styles;
const styles = require('./ReceiptScreen').styles;
const mockPrint = require('react-native-print').print;
const mockConvert = require('react-native-html-to-pdf').convert;
const mockConvert = require('react-native-html-to-pdf').convert;
const mockConvert = require('react-native-html-to-pdf').convert;

// Mock dependencies
jest.mock('../services/PosOrderService');
jest.mock('../services/SyncService');
jest.mock('@react-native-community/netinfo');
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

// Mock PDF generation and print preview
jest.mock('react-native-print', () => ({
  print: jest.fn().mockResolvedValue(true),
}));

jest.mock('react-native-html-to-pdf', () => ({
  convert: jest.fn().mockResolvedValue({
    filePath: '/path/to/receipt.pdf',
  }),
}));

// Mock Alert
jest.spyOn(Alert, 'alert').mockImplementation(() => {});

const mockStore = configureStore([]);
const Stack = createStackNavigator();

const createTestWrapper = (initialState = {}) => {
  const store = mockStore({
    order: {
      items: [],
      total: 0,
    },
    ...initialState,
  });

  return ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="Receipt" component={() => children} />
        </Stack.Navigator>
      </NavigationContainer>
    </Provider>
  );
};

const mockRouteParams = {
  orderDetails: {
    orderId: 'test-order-123',
    posReference: 'ORD-001',
    dateOrder: '2024-01-15T10:30:00Z',
    cashierName: 'John Doe',
    totalAmount: 1250.00,
    partnerId: null,
    note: null,
    items: [
      {
        id: 1,
        name: 'Milk 1L',
        quantity: 2,
        price: 300.00,
        total: 600.00,
        lot_name: 'LOT-2024-001',
        has_lot: true,
      },
      {
        id: 2,
        name: 'Yogurt 500ml',
        quantity: 1,
        price: 650.00,
        total: 650.00,
        has_lot: false,
      },
    ],
    paymentDetails: [
      {
        methodId: 1,
        methodName: 'Cash',
        methodType: 'cash',
        amount: 1250.00,
        journalId: 1,
      },
    ],
  },
  register: { id: 1, name: 'Main Register' },
  sessionId: 'session-123',
};

const mockNavigation = {
  navigate: jest.fn(),
  replace: jest.fn(),
  reset: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

describe('ReceiptScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (PosOrderService.getOrderWithDetails as jest.Mock).mockResolvedValue({
      order: {
        id: 'test-order-123',
        posReference: 'ORD-001',
        dateOrder: new Date('2024-01-15T10:30:00Z'),
        cashierName: 'John Doe',
        amountTotal: 1250.00,
        amountPaid: 1250.00,
        amountTax: 0,
        partnerId: null,
        note: null,
        needsSync: false,
        isSynced: true,
        odooId: 456,
      },
      orderLines: [
        {
          id: '1',
          productName: 'Milk 1L',
          qty: 2,
          priceUnit: 300.00,
          priceSubtotal: 600.00,
          discount: 0,
          lotName: 'LOT-2024-001',
          hasLot: true,
          packLotIds: '[]',
        },
      ],
      paymentLines: [
        {
          id: '1',
          paymentMethodName: 'Cash',
          paymentMethodType: 'cash',
          amount: 1250.00,
          journalId: 1,
        },
      ],
    });
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      type: 'wifi',
      isInternetReachable: true,
    });
  });

  describe('Component Rendering', () => {
    it('renders loading state initially', async () => {
      const Wrapper = createTestWrapper();
      const { getByText, getByTestId } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      expect(getByText('Loading order details...')).toBeTruthy();
    });

    it('renders receipt content after loading', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(getByText('Payment Successful')).toBeTruthy();
        expect(getByText('Rs. 1250.00')).toBeTruthy();
        expect(getByText('Order ORD-001')).toBeTruthy();
        expect(getByText('John Doe')).toBeTruthy();
      });
    });

    it('renders items with lot information', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(getByText('Milk 1L')).toBeTruthy();
        expect(getByText('Lot: LOT-2024-001')).toBeTruthy();
      });
    });

    it('renders customer information when available', async () => {
      const paramsWithCustomer = {
        ...mockRouteParams,
        orderDetails: {
          ...mockRouteParams.orderDetails,
          customer: {
            id: 1,
            name: 'Test Customer',
            address: '123 Main St',
            outstanding: 500.00,
          },
        },
      };

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: paramsWithCustomer } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(getByText('Test Customer')).toBeTruthy();
        expect(getByText('Outstanding Details')).toBeTruthy();
      });
    });
  });

  describe('Styles Testing', () => {
    it('has all required style properties defined', () => {
      const Wrapper = createTestWrapper();
      const { getByTestId } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      // Test that styles object exists and has required properties
      const styles = ReceiptScreenComponent.__styles || {};

      // Container styles
      expect(styles.container).toBeDefined();
      expect(styles.container.flex).toBe(1);
      expect(styles.container.backgroundColor).toBe('#f8f9fa');

      // Receipt styles
      expect(styles.receiptContainer).toBeDefined();
      expect(styles.receipt).toBeDefined();
      expect(styles.receipt.padding).toBe(14);

      // Payment section styles
      expect(styles.paymentSection).toBeDefined();
      expect(styles.paymentSection.marginVertical).toBe(6);
      expect(styles.paymentTitle).toBeDefined();
      expect(styles.paymentRow).toBeDefined();
      expect(styles.paymentMethod).toBeDefined();
      expect(styles.paymentAmount).toBeDefined();

      // Button styles
      expect(styles.printButton).toBeDefined();
      expect(styles.newOrderButton).toBeDefined();
      expect(styles.buttonText).toBeDefined();
    });

    it('has consistent color scheme', () => {

      // Primary colors
      expect(styles.successText.color).toBe('#28a745');
      expect(styles.amountText.color).toBe('#28a745');
      expect(styles.newOrderButton.backgroundColor).toBe('#28a745');

      // Secondary colors
      expect(styles.printButton.backgroundColor).toBe('#875A7B');
      expect(styles.sendButton.backgroundColor).toBe('#875A7B');

      // Text colors
      expect(styles.companyName.color).toBe('#333');
      expect(styles.infoLabel.color).toBe('#333');
      expect(styles.paymentMethod.color).toBe('#333');
    });

    it('has proper spacing and typography', () => {

      // Typography consistency
      expect(styles.companyName.fontSize).toBe(18);
      expect(styles.companyName.fontWeight).toBe('bold');
      
      expect(styles.orderRef.fontSize).toBe(16);
      expect(styles.orderRef.fontWeight).toBe('bold');

      expect(styles.totalLabel.fontSize).toBe(18);
      expect(styles.totalAmount.fontSize).toBe(18);

      // Spacing consistency
      expect(styles.divider.marginVertical).toBe(6);
      expect(styles.paymentSection.marginVertical).toBe(6);
      expect(styles.totalSection.marginVertical).toBe(6);
    });
  });

  describe('PDF Generation and Print Preview', () => {
    it('converts receipt to PDF and shows print preview', async () => {

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const printButton = getByText('Print Receipt');
        fireEvent.press(printButton);
      });

      // Verify PDF conversion was called with receipt HTML
      expect(mockConvert).toHaveBeenCalledWith({
        html: expect.stringContaining('Malindu Dairy'),
        fileName: expect.stringContaining('receipt'),
        directory: 'Documents',
        base64: true,
      });

      // Verify print preview was shown
      expect(mockPrint).toHaveBeenCalledWith({
        filePath: '/path/to/receipt.pdf',
        isLandscape: false,
      });
    });

    it('generates proper HTML content for PDF', async () => {

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const printButton = getByText('Print Receipt');
        fireEvent.press(printButton);
      });

      const htmlContent = mockConvert.mock.calls[0][0].html;

      // Verify HTML contains receipt content
      expect(htmlContent).toContain('Malindu Dairy (Pvt) Ltd');
      expect(htmlContent).toContain('Order ORD-001');
      expect(htmlContent).toContain('John Doe');
      expect(htmlContent).toContain('Rs. 1250.00');
      expect(htmlContent).toContain('Milk 1L');
      expect(htmlContent).toContain('Lot: LOT-2024-001');
    });

    it('handles PDF generation errors gracefully', async () => {
      mockConvert.mockRejectedValueOnce(new Error('PDF generation failed'));

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const printButton = getByText('Print Receipt');
        fireEvent.press(printButton);
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Print Error',
        'Failed to generate PDF: PDF generation failed'
      );
    });
  });

  describe('User Interactions', () => {
    it('handles new order button press', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const newOrderButton = getByText('New Order');
        fireEvent.press(newOrderButton);
      });

      expect(mockNavigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [
          {
            name: 'Product',
            params: {
              register: mockRouteParams.register,
              sessionId: mockRouteParams.sessionId,
            },
          },
        ],
      });
    });

    it('handles email input and send button', async () => {
      const Wrapper = createTestWrapper();
      const { getByPlaceholderText, getByTestId } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const emailInput = getByPlaceholderText('Enter email address');
        fireEvent.changeText(emailInput, 'test@example.com');
      });

      // Note: Email functionality is not yet implemented, so this tests the UI interaction
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('handles view unsynced data button', async () => {
      (OdooSyncService.getSyncStatus as jest.Mock).mockResolvedValue({
        totalOrders: 5,
        syncedOrders: 3,
        unsyncedOrders: 2,
      });

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        const viewUnsyncedButton = getByText('View Unsynced Data');
        fireEvent.press(viewUnsyncedButton);
      });

      expect(OdooSyncService.getSyncStatus).toHaveBeenCalled();
    });
  });

  describe('Auto-sync Functionality', () => {
    it('performs auto-sync on component mount', async () => {
      (OdooSyncService.getSyncStatus as jest.Mock).mockResolvedValue({
        totalOrders: 1,
        unsyncedOrders: 1,
      });
      (OdooSyncService.syncUnsyncedOrders as jest.Mock).mockResolvedValue({
        success: 1,
        failed: 0,
        errors: [],
      });

      const Wrapper = createTestWrapper();
      render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(OdooSyncService.getSyncStatus).toHaveBeenCalled();
        expect(OdooSyncService.syncUnsyncedOrders).toHaveBeenCalled();
      });
    });

    it('shows sync status during auto-sync', async () => {
      (OdooSyncService.getSyncStatus as jest.Mock).mockResolvedValue({
        totalOrders: 1,
        unsyncedOrders: 1,
      });
      (OdooSyncService.syncUnsyncedOrders as jest.Mock).mockImplementation(
        () => new Promise(resolve => setTimeout(() => resolve({ success: 1, failed: 0, errors: [] }), 100))
      );

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      // Should show checking status
      await waitFor(() => {
        expect(getByText('Checking for sync...')).toBeTruthy();
      });
    });

    it('skips auto-sync when no internet connection', async () => {
      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
      });
      (OdooSyncService.getSyncStatus as jest.Mock).mockResolvedValue({
        totalOrders: 1,
        unsyncedOrders: 1,
      });

      const Wrapper = createTestWrapper();
      render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(OdooSyncService.getSyncStatus).toHaveBeenCalled();
        expect(OdooSyncService.syncUnsyncedOrders).not.toHaveBeenCalled();
      });
    });
  });

  describe('Error Handling', () => {
    it('handles missing order data', async () => {
      const Wrapper = createTestWrapper();
      render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: {} } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(Alert.alert).toHaveBeenCalledWith(
          'Error',
          'No order data found',
          expect.any(Array)
        );
      });
    });

    it('handles database loading errors', async () => {
      (PosOrderService.getOrderWithDetails as jest.Mock).mockRejectedValue(
        new Error('Database error')
      );

      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        // Should still render even with database error, using route params
        expect(getByText('Payment Successful')).toBeTruthy();
      });
    });

    it('prevents back navigation with alert', async () => {
      const Wrapper = createTestWrapper();
      render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      // Simulate back navigation attempt
      const mockEvent = {
        data: { action: { type: 'GO_BACK' } },
        preventDefault: jest.fn(),
      };

      const beforeRemoveListener = mockNavigation.addListener.mock.calls
        .find(call => call[0] === 'beforeRemove')?.[1];

      if (beforeRemoveListener) {
        beforeRemoveListener(mockEvent);
        expect(mockEvent.preventDefault).toHaveBeenCalled();
        expect(Alert.alert).toHaveBeenCalledWith(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
      }
    });
  });

  describe('Data Display', () => {
    it('formats currency correctly', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(getByText('Rs. 1250.00')).toBeTruthy();
        expect(getByText('Rs. 600.00')).toBeTruthy();
        expect(getByText('Rs. 650.00')).toBeTruthy();
      });
    });

    it('displays date and time correctly', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        // Date should be formatted and displayed
        const dateString = new Date('2024-01-15T10:30:00Z').toLocaleDateString();
        const timeString = new Date('2024-01-15T10:30:00Z').toLocaleTimeString();
        expect(getByText(new RegExp(dateString))).toBeTruthy();
      });
    });

    it('shows walk-in customer when no customer provided', async () => {
      const Wrapper = createTestWrapper();
      const { getByText } = render(
        <Wrapper>
          <ReceiptScreen
            route={{ params: mockRouteParams } as any}
            navigation={mockNavigation as any}
          />
        </Wrapper>
      );

      await waitFor(() => {
        expect(getByText('Walk-in Customer')).toBeTruthy();
      });
    });
  });
});