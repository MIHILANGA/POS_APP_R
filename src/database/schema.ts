import { appSchema, tableSchema } from '@nozbe/watermelondb';

export default appSchema({
  version: 5,
  tables: [
    tableSchema({
      name: 'customers',
      columns: [
        { name: 'odoo_id', type: 'number'},
        { name: 'name', type: 'string' },
        { name: 'street', type: 'string', isOptional: true },
        { name: 'street2', type: 'string', isOptional: true },
        { name: 'city', type: 'string', isOptional: true },
        { name: 'phone', type: 'string', isOptional: true },
        { name: 'email', type: 'string', isOptional: true },
        { name: 'credit', type: 'number', isOptional: true },
        { name: 'route_id', type: 'number' },
        { name: 'discount_limit', type: 'number'},
        { name: 'discount_precentage', type: 'number'},
      ],
    }),
    tableSchema({
      name: 'offline_customers',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'street', type: 'string', isOptional: true },
        { name: 'street2', type: 'string', isOptional: true },
        { name: 'city', type: 'string', isOptional: true },
        { name: 'phone', type: 'string', isOptional: true },
        { name: 'email', type: 'string', isOptional: true },
        { name: 'credit', type: 'number', isOptional: true },
        { name: 'route_id', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'payment_methods',
      columns: [
        { name: 'odoo_id', type: 'number' },
        { name: 'name', type: 'string' },
        { name: 'type', type: 'string' },
        { name: 'use_payment_terminal', type: 'boolean' },
        { name: 'is_cash_count', type: 'boolean' },
        { name: 'split_transactions', type: 'boolean' },
        { name: 'outstanding_account_id', type: 'number', isOptional: true },
        { name: 'session_id', type: 'number' },
        { name: 'is_active', type: 'boolean' },
        { name: 'journal_id', type: 'number' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'orders',
      columns: [
        { name: 'odoo_id', type: 'number', isOptional: true },
        { name: 'pos_reference', type: 'string' },
        { name: 'partner_id', type: 'number', isOptional: true },
        { name: 'session_id', type: 'number' },
        { name: 'config_id', type: 'number' },
        { name: 'user_id', type: 'number' },
        { name: 'cashier_name', type: 'string' },
        { name: 'amount_total', type: 'number' },
        { name: 'amount_tax', type: 'number' },
        { name: 'amount_paid', type: 'number' },
        { name: 'amount_return', type: 'number' },
        { name: 'state', type: 'string' },
        { name: 'fiscal_position_id', type: 'number', isOptional: true },
        { name: 'pricelist_id', type: 'number', isOptional: true },
        { name: 'company_id', type: 'number' },
        { name: 'date_order', type: 'number' },
        { name: 'sequence_number', type: 'number' },
        { name: 'note', type: 'string', isOptional: true },
        { name: 'is_synced', type: 'boolean' },
        { name: 'needs_sync', type: 'boolean' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'order_lines', type: 'string' }, // JSON
        { name: 'payment_lines', type: 'string' }, // JSON
        { name: 'statement_ids', type: 'string' }, // JSON
      ]
    }),
    tableSchema({
      name: 'order_lines',
      columns: [
        { name: 'order_id', type: 'string', isIndexed: true },
        { name: 'odoo_id', type: 'number', isOptional: true },
        { name: 'product_id', type: 'number' },
        { name: 'product_name', type: 'string' },
        { name: 'product_uom_id', type: 'number', isOptional: true },
        { name: 'qty', type: 'number' },
        { name: 'price_unit', type: 'number' },
        { name: 'price_subtotal', type: 'number' },
        { name: 'price_subtotal_incl', type: 'number' },
        { name: 'discount', type: 'number' },
        { name: 'full_product_name', type: 'string' },
        { name: 'tax_ids', type: 'string' },
        { name: 'pack_lot_ids', type: 'string', isOptional: true },
      ]
    }),
    tableSchema({
      name: 'payment_lines',
      columns: [
        { name: 'order_id', type: 'string', isIndexed: true },
        { name: 'odoo_id', type: 'number', isOptional: true },
        { name: 'payment_method_id', type: 'number' },
        { name: 'payment_method_name', type: 'string' },
        { name: 'amount', type: 'number' },
        { name: 'payment_date', type: 'string' },
        { name: 'card_type', type: 'string', isOptional: true },
        { name: 'cardholder_name', type: 'string', isOptional: true },
        { name: 'transaction_id', type: 'string', isOptional: true },
        { name: 'payment_status', type: 'string' },
        { name: 'journal_id', type: 'number'},
      ]
    }),
  ]
});
