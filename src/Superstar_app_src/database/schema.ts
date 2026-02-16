import {appSchema, tableSchema} from '@nozbe/watermelondb';

export default appSchema({
  version: 38, // 🔄 Increment version for cash_moves table
  tables: [
    tableSchema({
      name: 'journals',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'code', type: 'string'},
        {name: 'type', type: 'string'}, // 'cash', 'bank', 'sale', 'purchase', etc.
        {name: 'sequence', type: 'number', isOptional: true},
        {name: 'is_pos_journal', type: 'boolean'},
        {name: 'currency_id', type: 'number', isOptional: true},
        {name: 'currency_name', type: 'string', isOptional: true},
        {name: 'currency_symbol', type: 'string', isOptional: true},
        {name: 'company_id', type: 'number'},
        {name: 'is_active', type: 'boolean'},
        {name: 'is_allow_for_app', type: 'boolean', isOptional: true}, // 🚀 Add missing field
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'customers',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'street', type: 'string', isOptional: true},
        {name: 'street2', type: 'string', isOptional: true},
        {name: 'city', type: 'string', isOptional: true},
        {name: 'phone', type: 'string', isOptional: true},
        {name: 'mobile', type: 'string', isOptional: true},
        {name: 'email', type: 'string', isOptional: true},
        {name: 'credit', type: 'number', isOptional: true},
        {name: 'total_due', type: 'number', isOptional: true},
        {name: 'route_id', type: 'number'},
        {name: 'is_company', type: 'boolean', isOptional: true},
        {name: 'discount_limit', type: 'number'},
        {name: 'discount_precentage', type: 'number'},
        {name: 'property_product_pricelist', type: 'number', isOptional: true},
        {name: 'pricelist_name', type: 'string', isOptional: true},
        // Custom fields from pos_app_config addon
        {name: 'customer_code', type: 'string', isOptional: true},
        {name: 'address_code', type: 'string', isOptional: true},
        {name: 'street_custom', type: 'string', isOptional: true},
        {name: 'village_name', type: 'string', isOptional: true},
        {name: 'city_custom', type: 'string', isOptional: true},
        {name: 'google_location', type: 'string', isOptional: true},
        {name: 'shop_front_photo', type: 'string', isOptional: true},
        {name: 'shop_front_photo_filename', type: 'string', isOptional: true},
      ],
    }),
    tableSchema({
      name: 'offline_customers',
      columns: [
        {name: 'name', type: 'string'},
        {name: 'street', type: 'string', isOptional: true},
        {name: 'street2', type: 'string', isOptional: true},
        {name: 'city', type: 'string', isOptional: true},
        {name: 'phone', type: 'string', isOptional: true},
        {name: 'mobile', type: 'string', isOptional: true},
        {name: 'email', type: 'string', isOptional: true},
        {name: 'credit', type: 'number', isOptional: true},
        {name: 'route_id', type: 'number'},
        {name: 'is_company', type: 'boolean', isOptional: true},
        {name: 'synced', type: 'boolean'},
        // Custom fields from pos_app_config addon
        {name: 'customer_code', type: 'string', isOptional: true},
        {name: 'address_code', type: 'string', isOptional: true},
        {name: 'street_custom', type: 'string', isOptional: true},
        {name: 'village_name', type: 'string', isOptional: true},
        {name: 'city_custom', type: 'string', isOptional: true},
        {name: 'google_location', type: 'string', isOptional: true},
        {name: 'shop_front_photo', type: 'string', isOptional: true},
        {name: 'shop_front_photo_filename', type: 'string', isOptional: true},
        {name: 'discount_precentage', type: 'number', isOptional: true},
      ],
    }),
    tableSchema({
      name: 'payment_methods',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'type', type: 'string'},
        {name: 'use_payment_terminal', type: 'boolean'},
        {name: 'is_cash_count', type: 'boolean'},
        {name: 'split_transactions', type: 'boolean'},
        {name: 'outstanding_account_id', type: 'number', isOptional: true},
        {name: 'session_id', type: 'number'},
        {name: 'is_active', type: 'boolean'},
        {name: 'journal_id', type: 'number'},
        {name: 'payment_direction', type: 'string', isOptional: true}, // 🚀 Add missing field
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'orders',
      columns: [
        {name: 'odoo_id', type: 'number', isOptional: true, isIndexed: true}, // 🚀 Add index for Odoo sync
        {name: 'pos_reference', type: 'string', isIndexed: true}, // 🚀 Add index for reference lookup
        {name: 'partner_id', type: 'number', isOptional: true, isIndexed: true}, // 🚀 Add index for customer lookup
        {name: 'session_id', type: 'number', isIndexed: true}, // 🚀 Add index for session filtering
        {name: 'config_id', type: 'number'},
        {name: 'user_id', type: 'number'},
        {name: 'cashier_name', type: 'string'},
        {name: 'amount_total', type: 'number'},
        {name: 'amount_tax', type: 'number'},
        {name: 'amount_paid', type: 'number'},
        {name: 'amount_return', type: 'number'},
        {name: 'state', type: 'string', isIndexed: true}, // 🚀 Add index for state filtering
        {name: 'fiscal_position_id', type: 'number', isOptional: true},
        {name: 'pricelist_id', type: 'number', isOptional: true},
        {name: 'company_id', type: 'number'},
        {name: 'date_order', type: 'number', isIndexed: true}, // 🚀 Add index for date sorting
        {name: 'sequence_number', type: 'number'},
        {name: 'note', type: 'string', isOptional: true},
        {name: 'is_synced', type: 'boolean', isIndexed: true}, // 🚀 Add index for sync status
        {name: 'needs_sync', type: 'boolean', isIndexed: true}, // 🚀 Add index for sync filtering
        {name: 'created_at', type: 'number', isIndexed: true}, // 🚀 Add index for creation time sorting
        {name: 'updated_at', type: 'number'},
        {name: 'order_lines', type: 'string'}, // JSON
        {name: 'payment_lines', type: 'string'}, // JSON
        {name: 'statement_ids', type: 'string'}, // JSON
        {name: 'day_outstanding', type: 'number', isOptional: true}, // 🚀 Add outstanding amount at order time
        // 💰 Manual discount fields (for pos_order_discount addon)
        {name: 'discount_type', type: 'string', isOptional: true},
        {name: 'discount_percentage', type: 'number', isOptional: true},
        {name: 'discount_amount', type: 'number', isOptional: true},
        {name: 'subtotal_before_discount', type: 'number', isOptional: true},
        {name: 'subtotal_before_discount', type: 'number', isOptional: true},
        // 🆔 App Order ID for duplicate prevention in Odoo backend
        {name: 'app_order_id', type: 'string', isOptional: true, isIndexed: true},
        // 🔄 Refunded order ID for linking refund orders to original orders
        {name: 'refunded_order_id', type: 'number', isOptional: true, isIndexed: true},
      ],
    }),
    tableSchema({
      name: 'order_lines',
      columns: [
        {name: 'order_id', type: 'string', isIndexed: true},
        {name: 'odoo_id', type: 'number', isOptional: true},
        {name: 'product_id', type: 'number'},
        {name: 'product_name', type: 'string'},
        {name: 'product_uom_id', type: 'number', isOptional: true},
        {name: 'qty', type: 'number'},
        {name: 'price_unit', type: 'number'},
        {name: 'price_subtotal', type: 'number'},
        {name: 'price_subtotal_incl', type: 'number'},
        {name: 'discount', type: 'number'},
        {name: 'full_product_name', type: 'string'},
        {name: 'tax_ids', type: 'string'},
        {name: 'pack_lot_ids', type: 'string', isOptional: true},
        {name: 'lot_id', type: 'number', isOptional: true},
        {name: 'lot_name', type: 'string', isOptional: true},
        {name: 'lot_qty_available', type: 'number', isOptional: true},
        {name: 'has_lot', type: 'boolean'},
        {name: 'tracking', type: 'string', isOptional: true},
        {name: 'is_free_item', type: 'boolean', isOptional: true}, // 🆕 Add free item flag
        {name: 'rule_id', type: 'number', isOptional: true}, // 🆕 Add rule ID for free items
        {name: 'rule_description', type: 'string', isOptional: true}, // 🆕 Add rule description
        {name: 'refund_reason', type: 'string', isOptional: true}, // 🔄 Add refund reason for POS refunds
        {name: 'line_discount_percentage', type: 'number', isOptional: true}, // 💰 Add line discount percentage
        {name: 'original_price', type: 'number', isOptional: true}, // 💰 Add original price before discount
        {name: 'refunded_orderline_id', type: 'number', isOptional: true, isIndexed: true}, // 🔄 Link to original order line being refunded
        {name: 'refunded_qty', type: 'number', isOptional: true}, // 🔄 Track quantity already refunded
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),

    tableSchema({
      name: 'payment_lines',
      columns: [
        {name: 'order_id', type: 'string', isIndexed: true},
        {name: 'odoo_id', type: 'number', isOptional: true},
        {name: 'payment_method_id', type: 'number'},
        {name: 'payment_method_name', type: 'string'},
        {name: 'payment_method_type', type: 'string'}, // 🆕 Added
        {name: 'amount', type: 'number'},
        {name: 'payment_date', type: 'string'},
        {name: 'card_type', type: 'string', isOptional: true},
        {name: 'cardholder_name', type: 'string', isOptional: true},
        {name: 'transaction_id', type: 'string', isOptional: true},
        {name: 'payment_status', type: 'string'},
        {name: 'journal_id', type: 'number'}, // 🆕 Added
        {name: 'cheque_number', type: 'string', isOptional: true}, // 💳 Cheque support
        {name: 'cheque_date', type: 'string', isOptional: true}, // 💳 Cheque support
        {name: 'cheque_image', type: 'string', isOptional: true}, // 💳 Cheque support (base64)
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),

    tableSchema({
      name: 'products',
      columns: [
        {name: 'odoo_id', type: 'number', isOptional: true, isIndexed: true}, // 🚀 Add index for faster lookups
        {name: 'name', type: 'string', isOptional: true, isIndexed: true}, // 🚀 Add index for search
        {name: 'display_name', type: 'string', isOptional: true},
        {name: 'barcode', type: 'string', isOptional: true, isIndexed: true}, // 🚀 Add index for barcode search
        {name: 'default_code', type: 'string', isOptional: true},
        {name: 'lst_price', type: 'number', isOptional: true}, // Changed from list_price
        {name: 'standard_price', type: 'number', isOptional: true}, // Added
        {name: 'qty_available', type: 'number', isOptional: true, isIndexed: true}, // 🚀 Add index for stock filtering
        {name: 'tracking', type: 'string', isOptional: true, isIndexed: true}, // 🚀 Add index for lot tracking
        {name: 'pos_categ_ids', type: 'string', isOptional: true}, // JSON array
        {name: 'categ_id', type: 'string', isOptional: true}, // JSON array [id, name]
        {name: 'taxes_id', type: 'string', isOptional: true}, // JSON array
        {name: 'uom_id', type: 'string', isOptional: true}, // JSON array [id, name]
        {name: 'product_tmpl_id', type: 'string', isOptional: true}, // JSON array [id, name]
        {name: 'to_weight', type: 'boolean', isOptional: true},
        {name: 'available_in_pos', type: 'boolean', isOptional: true, isIndexed: true}, // 🚀 Add index for POS filtering
        {name: 'active', type: 'boolean', isOptional: true, isIndexed: true}, // 🚀 Add index for active filtering
        {name: 'image_128', type: 'string', isOptional: true},
        {name: 'type', type: 'string', isOptional: true},
        {name: 'description_sale', type: 'string', isOptional: true},
        {name: 'description', type: 'string', isOptional: true},
        {name: 'write_date', type: 'string', isOptional: true, isIndexed: true}, // 🚀 Add index for date sorting
      ],
    }),
    tableSchema({
      name: 'product_lots',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'product_id', type: 'number', isIndexed: true}, // Change to number
        {name: 'product_name', type: 'string', isOptional: true},
        {name: 'quantity', type: 'number'},
        {name: 'location_id', type: 'number'},
        {name: 'location_name', type: 'string', isOptional: true},
        {name: 'expiration_date', type: 'string', isOptional: true},
        {name: 'use_date', type: 'string', isOptional: true},
        {name: 'removal_date', type: 'string', isOptional: true},
        {name: 'alert_date', type: 'string', isOptional: true},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'customer_payments',
      columns: [
        {name: 'odoo_id', type: 'number', isOptional: true},
        {name: 'reference', type: 'string'},
        {name: 'customer_id', type: 'number', isIndexed: true},
        {name: 'customer_name', type: 'string'},
        {name: 'amount', type: 'number'},
        {name: 'payment_method_id', type: 'number'},
        {name: 'payment_method_name', type: 'string'},
        {name: 'payment_date', type: 'number'},
        {name: 'description', type: 'string', isOptional: true},
        {name: 'check_image', type: 'string', isOptional: true}, // 🚀 Add check image field
        {name: 'check_date', type: 'string', isOptional: true}, // 🚀 Add check date field
        {name: 'check_no', type: 'string', isOptional: true}, // 🚀 Add check number field
        {name: 'status', type: 'string'}, // 'draft', 'validated', 'cancelled'
        {name: 'user_id', type: 'number'},
        {name: 'user_name', type: 'string'},
        {name: 'session_id', type: 'number'},
        {name: 'company_id', type: 'number'},
        {name: 'is_synced', type: 'boolean'},
        {name: 'needs_sync', type: 'boolean'},
        {name: 'outstanding_reduced', type: 'boolean', isOptional: true}, // 🚀 Track if outstanding has been reduced
        // 🆔 App Payment ID for duplicate prevention in Odoo backend
        {name: 'app_payment_id', type: 'string', isOptional: true, isIndexed: true},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'companies',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'street', type: 'string', isOptional: true},
        {name: 'street2', type: 'string', isOptional: true},
        {name: 'city', type: 'string', isOptional: true},
        {name: 'state_id', type: 'number', isOptional: true},
        {name: 'zip', type: 'string', isOptional: true},
        {name: 'country_id', type: 'number', isOptional: true},
        {name: 'phone', type: 'string', isOptional: true},
        {name: 'mobile', type: 'string', isOptional: true},
        {name: 'email', type: 'string', isOptional: true},
        {name: 'website', type: 'string', isOptional: true},
        {name: 'vat', type: 'string', isOptional: true},
        {name: 'company_registry', type: 'string', isOptional: true},
        {name: 'logo', type: 'string', isOptional: true},
        {name: 'currency_id', type: 'number', isOptional: true},
        {name: 'currency_name', type: 'string', isOptional: true},
        {name: 'currency_symbol', type: 'string', isOptional: true},
        {name: 'is_active', type: 'boolean'},
      ],
    }),
    tableSchema({
      name: 'free_issue_lists',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'line_ids', type: 'string'},
        {name: 'is_active', type: 'boolean'},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'free_issue_rules',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'pos_free_issue_id', type: 'number', isIndexed: true},
        {name: 'product_ids', type: 'string'},
        {name: 'qualify_product_ids', type: 'string'},
        {name: 'quantity', type: 'number'},
        {name: 'free_quantity', type: 'number'},
        {name: 'is_active', type: 'boolean'},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'free_issue_products',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'image_128', type: 'string', isOptional: true},
        {name: 'categ_id', type: 'string'}, // JSON array [id, name]
        {name: 'tracking', type: 'string', isOptional: true},
        {name: 'is_active', type: 'boolean'},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'pricelists',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'name', type: 'string'},
        {name: 'currency_id', type: 'number', isOptional: true},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'pricelist_items',
      columns: [
        {name: 'odoo_id', type: 'number'},
        {name: 'pricelist_id', type: 'number', isIndexed: true},
        {name: 'display_applied_on', type: 'string'},
        {name: 'product_tmpl_id', type: 'number', isOptional: true},
        {name: 'product_id', type: 'number', isOptional: true}, // We'll resolve this from product_tmpl_id
        {name: 'min_quantity', type: 'number', isOptional: true},
        {name: 'compute_price', type: 'string'},
        {name: 'fixed_price', type: 'number', isOptional: true},
        {name: 'created_at', type: 'number'},
        {name: 'updated_at', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'cash_moves',
      columns: [
        {name: 'session_id', type: 'number', isIndexed: true},
        {name: 'move_type', type: 'string'},
        {name: 'amount', type: 'number'},
        {name: 'reason', type: 'string'},
        {name: 'is_synced', type: 'boolean', isIndexed: true},
        {name: 'created_at', type: 'number'},
      ],
    }),
  ],
});
