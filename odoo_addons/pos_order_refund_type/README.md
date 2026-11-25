# POS Order Refund Type

This Odoo 18 addon introduces recording and tracking of the refund type/category (**Cash Refund** vs. **Item Refund**) on Point of Sale orders and order lines.

## Overview
Richi POS Mobile App distinguishes between:
1. **Cash Refund (`cash`)**: Direct monetary refund for returned items.
2. **Item Refund (`item`)**: Replacement/exchange refund where returned items are offset against replacement items.

This module provides the backend fields and UI views to track this distinction on POS orders.

## Features
- **Line Level (`pos.order.line`)**:
  - `refund_type`: Selection field (`cash` / `item`) indicating the refund mode for the refunded item.
- **Order Level (`pos.order`)**:
  - `refund_type`: Computed and stored Selection (`cash` / `item` / `mixed`).
  - `has_refund`: Computed and stored Boolean indicating whether the order has any refund lines.
- **Views & UI Enhancements**:
  - **POS Order Form**: Badges for Refund Type in the order header and in the order lines tree/form.
  - **POS Order Tree**: Visual status badge column for Refund Type.
  - **POS Order Lines**: List and Form views displaying Refund Type.
  - **Filters & Group By**: Filter by Cash Refund, Item Refund, Has Refund, and Group By Refund Type.
- Fully compatible with `pos_order_refund_reason`.
