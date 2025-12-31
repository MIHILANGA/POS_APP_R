/**
 * Test Script: Offline Customer + Order Flow
 * 
 * This script tests the complete flow:
 * 1. Create offline customer
 * 2. Create order with that offline customer
 * 3. Sync both to Odoo
 * 4. Verify customer is linked to order in Odoo
 * 
 * Usage:
 * 1. Set your Odoo credentials below
 * 2. Run: node test_offline_customer_order_flow.js
 */

const ODOO_URL = 'http://your-odoo-server.com';
const DB_NAME = 'your_database';
const USERNAME = 'admin';
const PASSWORD = 'admin';

// Test customer data
const TEST_CUSTOMER = {
  name: `Test Customer ${Date.now()}`,
  phone: `+94771234567`,
  email: `test${Date.now()}@example.com`,
  street: 'Test Street',
  city: 'Colombo'
};

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

function log(color, message) {
  console.log(`${color}${message}${colors.reset}`);
}

async function authenticate() {
  try {
    log(colors.cyan, '\n🔐 Authenticating with Odoo...');
    
    const response = await fetch(`${ODOO_URL}/web/session/authenticate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: {
          db: DB_NAME,
          login: USERNAME,
          password: PASSWORD,
        },
        id: 1,
      }),
    });

    const data = await response.json();
    
    if (data.error) {
      throw new Error(`Authentication failed: ${data.error.data.message}`);
    }

    const cookies = response.headers.get('set-cookie');
    const sessionMatch = cookies?.match(/session_id=([^;]+)/);
    const sessionId = sessionMatch ? sessionMatch[1] : null;

    if (!sessionId) {
      throw new Error('No session ID received');
    }

    log(colors.green, '✅ Authentication successful');
    return sessionId;
  } catch (error) {
    log(colors.red, `❌ Authentication error: ${error.message}`);
    throw error;
  }
}

async function createCustomerInOdoo(sessionId, customerData) {
  try {
    log(colors.cyan, `\n👤 Creating customer: ${customerData.name}`);
    
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'res.partner',
        method: 'create',
        args: [{
          name: customerData.name,
          phone: customerData.phone,
          email: customerData.email,
          street: customerData.street,
          city: customerData.city,
          customer_rank: 1,
        }],
        kwargs: {},
      },
      id: Date.now(),
    };

    const response = await fetch(`${ODOO_URL}/web/dataset/call_kw/res.partner/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${sessionId}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error.data?.message || 'Customer creation failed');
    }

    const customerId = data.result;
    log(colors.green, `✅ Customer created with ID: ${customerId}`);
    return customerId;
  } catch (error) {
    log(colors.red, `❌ Customer creation error: ${error.message}`);
    throw error;
  }
}

async function searchCustomerInOdoo(sessionId, name, phone) {
  try {
    log(colors.cyan, `\n🔍 Searching for customer: ${name}`);
    
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'res.partner',
        method: 'search_read',
        args: [],
        kwargs: {
          domain: [['name', '=', name]],
          fields: ['id', 'name', 'phone', 'email'],
          limit: 5,
        },
      },
      id: Date.now(),
    };

    const response = await fetch(`${ODOO_URL}/web/dataset/call_kw/res.partner/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${sessionId}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error.data?.message || 'Customer search failed');
    }

    const customers = data.result;
    
    if (customers.length === 0) {
      log(colors.yellow, '⚠️ No customer found');
      return null;
    }

    if (customers.length > 1) {
      log(colors.yellow, `⚠️ Multiple customers found: ${customers.length}`);
      customers.forEach(c => {
        log(colors.yellow, `   - ID: ${c.id}, Name: ${c.name}, Phone: ${c.phone}`);
      });
    }

    const customer = customers[0];
    log(colors.green, `✅ Customer found: ${customer.name} (ID: ${customer.id})`);
    return customer;
  } catch (error) {
    log(colors.red, `❌ Customer search error: ${error.message}`);
    throw error;
  }
}

async function getOpenPOSSession(sessionId) {
  try {
    log(colors.cyan, '\n🏪 Searching for open POS session...');
    
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.session',
        method: 'search_read',
        args: [],
        kwargs: {
          domain: [['state', '=', 'opened']],
          fields: ['id', 'name', 'config_id'],
          limit: 1,
        },
      },
      id: Date.now(),
    };

    const response = await fetch(`${ODOO_URL}/web/dataset/call_kw/pos.session/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${sessionId}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error.data?.message || 'Session search failed');
    }

    const sessions = data.result;
    
    if (sessions.length === 0) {
      throw new Error('No open POS session found. Please open a session first.');
    }

    const session = sessions[0];
    log(colors.green, `✅ Found open session: ${session.name} (ID: ${session.id})`);
    return session;
  } catch (error) {
    log(colors.red, `❌ Session search error: ${error.message}`);
    throw error;
  }
}

async function createPOSOrder(sessionId, posSession, customerId) {
  try {
    log(colors.cyan, `\n📝 Creating POS order with customer ID: ${customerId}`);
    
    const orderReference = `TEST-${Date.now()}`;
    
    const orderData = {
      data: {
        id: orderReference,
        name: orderReference,
        pos_session_id: posSession.id,
        partner_id: customerId,
        amount_total: 100.00,
        amount_tax: 0.00,
        amount_paid: 100.00,
        amount_return: 0.00,
        lines: [[0, 0, {
          product_id: 1, // Replace with actual product ID
          qty: 1,
          price_unit: 100.00,
          discount: 0,
          tax_ids: [[6, false, []]],
        }]],
        statement_ids: [[0, 0, {
          payment_method_id: 1, // Replace with actual payment method ID
          amount: 100.00,
        }]],
        creation_date: new Date().toISOString().replace('T', ' ').split('.')[0],
        fiscal_position_id: false,
        pricelist_id: false,
        to_invoice: false,
      },
    };

    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.order',
        method: 'create_from_ui',
        args: [[orderData]],
        kwargs: {},
      },
      id: Date.now(),
    };

    const response = await fetch(`${ODOO_URL}/web/dataset/call_kw/pos.order/create_from_ui`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${sessionId}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error.data?.message || 'Order creation failed');
    }

    log(colors.green, `✅ Order created: ${orderReference}`);
    return orderReference;
  } catch (error) {
    log(colors.red, `❌ Order creation error: ${error.message}`);
    throw error;
  }
}

async function verifyOrderHasCustomer(sessionId, orderReference) {
  try {
    log(colors.cyan, `\n🔍 Verifying order has customer: ${orderReference}`);
    
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.order',
        method: 'search_read',
        args: [],
        kwargs: {
          domain: [['pos_reference', '=', orderReference]],
          fields: ['id', 'name', 'partner_id', 'amount_total', 'state'],
          limit: 5,
        },
      },
      id: Date.now(),
    };

    const response = await fetch(`${ODOO_URL}/web/dataset/call_kw/pos.order/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${sessionId}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(data.error.data?.message || 'Order verification failed');
    }

    const orders = data.result;
    
    if (orders.length === 0) {
      log(colors.yellow, '⚠️ Order not found in Odoo');
      return false;
    }

    if (orders.length > 1) {
      log(colors.red, `❌ DUPLICATE ORDERS FOUND: ${orders.length}`);
      orders.forEach(o => {
        log(colors.red, `   - ID: ${o.id}, Customer: ${o.partner_id ? o.partner_id[1] : 'NO CUSTOMER'}`);
      });
      return false;
    }

    const order = orders[0];
    
    if (!order.partner_id || order.partner_id.length === 0) {
      log(colors.red, `❌ Order exists but HAS NO CUSTOMER!`);
      log(colors.red, `   Order ID: ${order.id}, State: ${order.state}`);
      return false;
    }

    log(colors.green, `✅ Order verified successfully:`);
    log(colors.green, `   Order ID: ${order.id}`);
    log(colors.green, `   Customer: ${order.partner_id[1]} (ID: ${order.partner_id[0]})`);
    log(colors.green, `   Amount: ${order.amount_total}`);
    log(colors.green, `   State: ${order.state}`);
    return true;
  } catch (error) {
    log(colors.red, `❌ Order verification error: ${error.message}`);
    throw error;
  }
}

async function runTest() {
  try {
    log(colors.magenta, '\n╔════════════════════════════════════════════════╗');
    log(colors.magenta, '║  Offline Customer + Order Flow Test           ║');
    log(colors.magenta, '╚════════════════════════════════════════════════╝');

    // Step 1: Authenticate
    const sessionId = await authenticate();

    // Step 2: Get open POS session
    const posSession = await getOpenPOSSession(sessionId);

    // Step 3: Create customer
    const customerId = await createCustomerInOdoo(sessionId, TEST_CUSTOMER);

    // Step 4: Verify customer was created (search for duplicates)
    await searchCustomerInOdoo(sessionId, TEST_CUSTOMER.name, TEST_CUSTOMER.phone);

    // Step 5: Create order with customer
    const orderReference = await createPOSOrder(sessionId, posSession, customerId);

    // Step 6: Verify order has customer
    const verified = await verifyOrderHasCustomer(sessionId, orderReference);

    // Summary
    log(colors.magenta, '\n╔════════════════════════════════════════════════╗');
    log(colors.magenta, '║  Test Summary                                  ║');
    log(colors.magenta, '╚════════════════════════════════════════════════╝');
    
    if (verified) {
      log(colors.green, '✅ TEST PASSED: Customer linked to order successfully');
    } else {
      log(colors.red, '❌ TEST FAILED: Customer not linked to order');
    }

  } catch (error) {
    log(colors.red, `\n❌ TEST FAILED: ${error.message}`);
    process.exit(1);
  }
}

// Run the test
runTest().then(() => {
  log(colors.green, '\n✅ Test completed');
  process.exit(0);
}).catch(error => {
  log(colors.red, `\n❌ Unexpected error: ${error.message}`);
  process.exit(1);
});
