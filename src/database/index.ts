import { Database } from '@nozbe/watermelondb';
import SQLiteAdapter from '@nozbe/watermelondb/adapters/sqlite';
import schema from './schema';
import Customer from './models/Customer';
import OfflineCustomer from './models/OfflineCustomer';

const adapter = new SQLiteAdapter({
  schema,
});

const database = new Database({
  adapter,
  modelClasses: [Customer,OfflineCustomer],
  actionsEnabled: true,
} as any );

export default database;
