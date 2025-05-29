import { appSchema, tableSchema } from '@nozbe/watermelondb';

export default appSchema({
  version: 1,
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
  ],
});
