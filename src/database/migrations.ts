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
  ],
});
