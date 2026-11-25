# POS Mobile Feature Config (Odoo 18)

Manage mobile POS application features, UI toggles, permissions, stock report printing, and session closing time restrictions per POS Configuration.

## Features

### 1. 📱 Product Screen Controls
- **Show Sales Targets (🎯)**: Toggle Sales Target modal button.
- **Show Basic Stock Report (Bluetooth)**: Toggle Print Basic Stock Report (Bluetooth) in Close Register modal.
- **Show Advanced Stock Report (Bluetooth)**: Toggle Print Advanced Stock Report (Bluetooth) in Close Register modal.

### 2. ⏰ Register Closing Time Setup
- **Restrict Earliest Closing Time**: Prevent cashiers from prematurely closing the session before a set time.
- **Earliest Allowed Closing Time**: Define minimum allowed hour (e.g., 17:00 / 5:00 PM).

### 3. 🛒 Cart & Order Line Controls
- **Allow Free Issue**: Enable/disable free issue promo button.
- **Allow Item Refund**: Enable/disable item refund option in more options.
- **Allow Cash Refund**: Enable/disable cash refund option in more options.
- **Allow Remove Item**: Access control for deleting order lines.

### 4. 📋 Action Menu Screen Controls
- Toggle access to:
  - Payments Preview
  - Orders
  - Direct Payment
  - Payment History
  - Cheque Payments
  - Customer Outstanding
  - Customer Not Visit Reason
  - Update Customer Details

### 5. 📍 Customer Creation & Geolocation Controls
- **Allow Create Customer**: Show or hide the "+ Create" button on the Customer List.
- **Enable Geolocation on Customer Creation**: Capture GPS coordinates when creating a new customer from the mobile app.
- **Require Mandatory Geolocation on Customer Creation**: Ensure a customer cannot be saved without capturing GPS location.
- **Check Geolocation on Customer Selection**: Verify & log GPS location when selecting a customer for order taking or customer visits.
- **Validate Distance to Customer Location**: Check if the sales rep's current GPS location matches within the registered customer location radius.
- **Max Allowed Distance (Meters)**: Configure allowed radius in meters (default: 50m).

## Installation
1. Ensure the module is located in your Odoo custom addons directory.
2. Update the apps list in Odoo Developer Mode.
3. Install **POS Mobile Feature Config**.
4. Navigate to **Point of Sale -> Configuration -> Settings** or **Point of Sale -> Configuration -> Point of Sale**, open your POS config, and configure under **Mobile POS App Feature Controls**.
