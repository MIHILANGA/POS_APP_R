# POS Mobile App Direct Payment Due Orders

## Description

This module extends the account.payment functionality to allow linking payments directly to POS orders with due invoices.

## Features

- **View POS Due Orders**: When creating a customer payment, you can view all POS orders with outstanding invoices for the selected customer
- **Multiple Selection**: Select multiple POS orders to pay at once
- **Auto Amount Calculation**: Payment amount is automatically calculated based on selected POS orders' due amounts
- **Automatic Reconciliation**: When the payment is confirmed, it automatically reconciles with the selected POS order invoices
- **Due Balance Update**: The invoice due balance is automatically reduced when payment is posted

## Usage

1. Go to **Accounting > Customers > Payments**
2. Create a new payment and select **Customer** as payment type
3. Select a customer in the **Partner** field
4. Navigate to the **POS Due Orders** tab
5. Select the POS orders you want to pay from the list
6. The payment amount will be automatically calculated
7. Confirm the payment to link it to the POS order invoices

## Technical Details

### Fields Added
- `pos_due_order_ids`: Many2many field to store selected POS orders
- `available_pos_due_order_ids`: Computed field showing available POS orders with due invoices
- `total_pos_due_amount`: Computed field showing total due amount of selected orders

## Dependencies

- account
- point_of_sale

## Author

CygnusOne
