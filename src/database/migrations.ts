import { schemaMigrations, addColumns, createTable } from '@nozbe/watermelondb/Schema/migrations';

export default schemaMigrations({
  migrations: [
    {
      toVersion: 20,
      steps: [
        addColumns({
          table: 'journals',
          columns: [
            { name: 'is_allow_for_app', type: 'boolean', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 21,
      steps: [
        addColumns({
          table: 'payment_methods',
          columns: [
            { name: 'payment_direction', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 22,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'day_outstanding', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 23,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'total_due', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 24,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'customer_code', type: 'string', isOptional: true },
            { name: 'address_code', type: 'string', isOptional: true },
            { name: 'street_custom', type: 'string', isOptional: true },
            { name: 'village_name', type: 'string', isOptional: true },
            { name: 'city_custom', type: 'string', isOptional: true },
            { name: 'google_location', type: 'string', isOptional: true },
            { name: 'shop_front_photo', type: 'string', isOptional: true },
            { name: 'shop_front_photo_filename', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'offline_customers',
          columns: [
            { name: 'customer_code', type: 'string', isOptional: true },
            { name: 'address_code', type: 'string', isOptional: true },
            { name: 'street_custom', type: 'string', isOptional: true },
            { name: 'village_name', type: 'string', isOptional: true },
            { name: 'city_custom', type: 'string', isOptional: true },
            { name: 'google_location', type: 'string', isOptional: true },
            { name: 'shop_front_photo', type: 'string', isOptional: true },
            { name: 'shop_front_photo_filename', type: 'string', isOptional: true },
            { name: 'discount_precentage', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 25,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'mobile', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'offline_customers',
          columns: [
            { name: 'mobile', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 26,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'is_company', type: 'boolean', isOptional: true },
          ],
        }),
        addColumns({
          table: 'offline_customers',
          columns: [
            { name: 'is_company', type: 'boolean', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 27,
      steps: [
        addColumns({
          table: 'customer_payments',
          columns: [
            { name: 'check_image', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 28,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'discount_type', type: 'string', isOptional: true },
            { name: 'discount_percentage', type: 'number', isOptional: true },
            { name: 'discount_amount', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 29,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'subtotal_before_discount', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 30,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            { name: 'refund_reason', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 31,
      steps: [
        addColumns({
          table: 'customer_payments',
          columns: [
            { name: 'check_date', type: 'string', isOptional: true },
            { name: 'check_no', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 32,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'unpaid_invoices_count', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 33,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'app_order_id', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'customer_payments',
          columns: [
            { name: 'app_payment_id', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 34,
      steps: [
        addColumns({
          table: 'customer_payments',
          columns: [
            { name: 'pos_due_order_ids', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 35,
      steps: [
        createTable({
          name: 'pos_due_orders',
          columns: [
            { name: 'odoo_id', type: 'number', isIndexed: true },
            { name: 'customer_id', type: 'number', isIndexed: true },
            { name: 'pos_reference', type: 'string' },
            { name: 'date_order', type: 'string' },
            { name: 'amount_total', type: 'number' },
            { name: 'invoice_amount_residual', type: 'number' },
            { name: 'account_move_id', type: 'number' },
            { name: 'invoice_payment_state', type: 'string' },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 36,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'refunded_order_id', type: 'number', isOptional: true, isIndexed: true },
          ],
        }),
        addColumns({
          table: 'order_lines',
          columns: [
            { name: 'refunded_orderline_id', type: 'number', isOptional: true, isIndexed: true },
          ],
        }),
      ],
    },
    {
      toVersion: 37,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            { name: 'sync_confirmed', type: 'boolean', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 38,
      steps: [
        addColumns({
          table: 'payment_lines',
          columns: [
            { name: 'cheque_number', type: 'string', isOptional: true },
            { name: 'cheque_date', type: 'string', isOptional: true },
            { name: 'cheque_image', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 39,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            { name: 'category_id', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 40,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            { name: 'refund_type', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
  ],
});
