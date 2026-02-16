import {Database} from '@nozbe/watermelondb';
import SQLiteAdapter from '@nozbe/watermelondb/adapters/sqlite';
import schema from './schema';
import migrations from './migrations';
import Customer from './models/Customer';
import OfflineCustomer from './models/OfflineCustomer';
import PaymentMethod from './models/PaymentMethod';
import Journal from './models/Journal';
import Product from './models/Product';
import Lot from './models/Lot';
import CustomerPayment from './models/CustomerPayment';
import Company from './models/Company';
import FreeIssueList from './models/FreeIssueList';
import FreeIssueRule from './models/FreeIssueRule';
import FreeIssueProduct from './models/FreeIssueProduct';
import Pricelist from './models/Pricelist';
import PricelistItem from './models/PricelistItem';

import Order from './models/Order';
import OrderLine from './models/OrderLine';
import PaymentLine from './models/PaymentLine';
import CashMove from './models/CashMove';

const adapter = new SQLiteAdapter({
  schema,
  migrations, // 🚀 Add migrations support
});

const database = new Database({
  adapter,
  modelClasses: [
    Customer,
    OfflineCustomer,
    PaymentMethod,
    Journal,
    Order,
    OrderLine,
    PaymentLine,
    Product,
    Lot,
    CustomerPayment,
    Company,
    FreeIssueList,
    FreeIssueRule,
    FreeIssueProduct,
    Pricelist,
    PricelistItem,
    CashMove,
  ],
  actionsEnabled: true,
} as any);

export default database;
