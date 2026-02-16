import {schemaMigrations, addColumns} from '@nozbe/watermelondb/Schema/migrations';

export default schemaMigrations({
  migrations: [
    // Migration from version 19 to 20: Add is_allow_for_app field to journals table
    {
      toVersion: 20,
      steps: [
        addColumns({
          table: 'journals',
          columns: [
            {name: 'is_allow_for_app', type: 'boolean', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 20 to 21: Add payment_direction field to payment_methods table
    {
      toVersion: 21,
      steps: [
        addColumns({
          table: 'payment_methods',
          columns: [
            {name: 'payment_direction', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 21 to 22: Add day_outstanding field to orders table
    {
      toVersion: 22,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            {name: 'day_outstanding', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 22 to 23: Add total_due field to customers table
    {
      toVersion: 23,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            {name: 'total_due', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 23 to 24: Add custom pos_app_config fields
    {
      toVersion: 24,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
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
        addColumns({
          table: 'offline_customers',
          columns: [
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
      ],
    },
    // Migration from version 24 to 25: Add mobile field for second phone number
    {
      toVersion: 25,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            {name: 'mobile', type: 'string', isOptional: true},
          ],
        }),
        addColumns({
          table: 'offline_customers',
          columns: [
            {name: 'mobile', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 25 to 26: Add is_company field for individual/company selection
    {
      toVersion: 26,
      steps: [
        addColumns({
          table: 'customers',
          columns: [
            {name: 'is_company', type: 'boolean', isOptional: true},
          ],
        }),
        addColumns({
          table: 'offline_customers',
          columns: [
            {name: 'is_company', type: 'boolean', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 26 to 27: Add check_image field to customer_payments table
    {
      toVersion: 27,
      steps: [
        addColumns({
          table: 'customer_payments',
          columns: [
            {name: 'check_image', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 27 to 28: Add manual discount fields to orders table
    {
      toVersion: 28,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            {name: 'discount_type', type: 'string', isOptional: true},
            {name: 'discount_percentage', type: 'number', isOptional: true},
            {name: 'discount_amount', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 28 to 29: Add subtotal_before_discount field to orders table
    {
      toVersion: 29,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            {name: 'subtotal_before_discount', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 29 to 30: Add refund_reason field to order_lines table
    {
      toVersion: 30,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            {name: 'refund_reason', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 30 to 31: Add check_date and check_no fields to customer_payments table
    {
      toVersion: 31,
      steps: [
        addColumns({
          table: 'customer_payments',
          columns: [
            {name: 'check_date', type: 'string', isOptional: true},
            {name: 'check_no', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 31 to 32: Add app_order_id and app_payment_id for duplicate prevention
    {
      toVersion: 32,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            {name: 'app_order_id', type: 'string', isOptional: true, isIndexed: true},
          ],
        }),
        addColumns({
          table: 'customer_payments',
          columns: [
            {name: 'app_payment_id', type: 'string', isOptional: true, isIndexed: true},
          ],
        }),
      ],
    },
    // Migration from version 32 to 33: Add line_discount_percentage for line-wise discounts
    {
      toVersion: 33,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            {name: 'line_discount_percentage', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 33 to 34: Add original_price for storing price before discount
    {
      toVersion: 34,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            {name: 'original_price', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 34 to 35: Add cheque payment fields
    {
      toVersion: 35,
      steps: [
        addColumns({
          table: 'payment_lines',
          columns: [
            {name: 'cheque_number', type: 'string', isOptional: true},
            {name: 'cheque_date', type: 'string', isOptional: true},
            {name: 'cheque_image', type: 'string', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 35 to 36: Add refund linking fields for proper Odoo refunds
    {
      toVersion: 36,
      steps: [
        addColumns({
          table: 'order_lines',
          columns: [
            {name: 'refunded_orderline_id', type: 'number', isOptional: true, isIndexed: true},
            {name: 'refunded_qty', type: 'number', isOptional: true},
          ],
        }),
      ],
    },
    // Migration from version 36 to 37: Add order-level refund linking
    {
      toVersion: 37,
      steps: [
        addColumns({
          table: 'orders',
          columns: [
            {name: 'refunded_order_id', type: 'number', isOptional: true, isIndexed: true},
          ],
        }),
      ],
    },
    // Migration from version 37 to 38: Add cash_moves table
    {
      toVersion: 38,
      steps: [
        {
          type: 'create_table',
          schema: {
            name: 'cash_moves',
            columns: [
              {name: 'session_id', type: 'number', isIndexed: true},
              {name: 'move_type', type: 'string'},
              {name: 'amount', type: 'number'},
              {name: 'reason', type: 'string'},
              {name: 'is_synced', type: 'boolean', isIndexed: true},
              {name: 'created_at', type: 'number'},
            ],
          },
        },
      ],
    },
  ],
});
