const http = require('http');

const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;

// Helper wrapper for making HTTP requests returning Promise
function request(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: PORT,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json',
      }
    };

    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve({
            statusCode: res.statusCode,
            body: data ? JSON.parse(data) : {}
          });
        } catch (e) {
          resolve({
            statusCode: res.statusCode,
            body: { raw: data }
          });
        }
      });
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('====================================================');
  console.log('STARTING AUTOMATED BACKEND INTEGRATION TEST SUITE');
  console.log('====================================================\n');

  let testTraderToken = null;
  let adminToken = null;
  let testAccountId = null;
  const testEmail = `trader_${Math.floor(Math.random() * 10000)}@altmash.com`;

  try {
    // 1. TEST USER REGISTRATION
    console.log('Testing User Registration (POST /api/auth/register)...');
    const regRes = await request('POST', '/api/auth/register', {
      email: testEmail,
      password: 'SecurePassword2026!',
      first_name: 'Test',
      last_name: 'Trader',
      phone: '1234567890',
      country: 'US',
      address: '123 Trading Way',
      zip_code: '10001',
      city: 'New York',
      state: 'NY'
    });

    if (regRes.statusCode === 201 && regRes.body.token) {
      console.log('✅ User Registration SUCCESS.');
      testTraderToken = regRes.body.token;
    } else {
      throw new Error(`User Registration FAILED: ${JSON.stringify(regRes.body)}`);
    }

    // 2. TEST USER LOGIN
    console.log('\nTesting User Login (POST /api/auth/login)...');
    const loginRes = await request('POST', '/api/auth/login', {
      email: testEmail,
      password: 'SecurePassword2026!'
    });

    if (loginRes.statusCode === 200 && loginRes.body.token) {
      console.log('✅ User Login SUCCESS.');
    } else {
      throw new Error(`User Login FAILED: ${JSON.stringify(loginRes.body)}`);
    }

    // 3. TEST USER PROFILE RETRIEVAL
    console.log('\nTesting Profile Fetch (GET /api/auth/me)...');
    const meRes = await request('GET', '/api/auth/me', null, testTraderToken);
    if (meRes.statusCode === 200 && meRes.body.email === testEmail) {
      console.log(`✅ Profile Retrieval SUCCESS. Referral Code: ${meRes.body.referral_code}`);
    } else {
      throw new Error(`Profile Retrieval FAILED: ${JSON.stringify(meRes.body)}`);
    }

    // 4. TEST KYC DOCUMENT SUBMISSION
    console.log('\nTesting KYC Document Submission (POST /api/kyc/submit)...');
    const kycRes = await request('POST', '/api/kyc/submit', null, testTraderToken);
    if (kycRes.statusCode === 200 && kycRes.body.status === 'APPROVED') {
      console.log('✅ KYC Verification SUCCESS.');
    } else {
      throw new Error(`KYC Verification FAILED: ${JSON.stringify(kycRes.body)}`);
    }

    // 5. TEST CHALLENGE CHECKOUT / PAYMENT GATEWAY
    console.log('\nTesting Challenge Checkout / Purchase (POST /api/payment/checkout)...');
    const checkoutRes = await request('POST', '/api/payment/checkout', {
      accountSize: 100000,
      model: '2-step',
      price: 499
    }, testTraderToken);

    if (checkoutRes.statusCode === 201 && checkoutRes.body.account) {
      testAccountId = checkoutRes.body.account.id;
      console.log(`✅ Challenge Purchase SUCCESS. MT5 Login: ${checkoutRes.body.account.mt5_login}, Password: ${checkoutRes.body.account.mt5_password}`);
    } else {
      throw new Error(`Challenge Purchase FAILED: ${JSON.stringify(checkoutRes.body)}`);
    }

    // 6. TEST MT5 USER ACCOUNTS FETCHING
    console.log('\nTesting User Accounts Fetching (GET /api/mt5/accounts)...');
    const accsRes = await request('GET', '/api/mt5/accounts', null, testTraderToken);
    if (accsRes.statusCode === 200 && accsRes.body.length > 0) {
      console.log(`✅ User Accounts Fetch SUCCESS. Accounts Found: ${accsRes.body.length}`);
    } else {
      throw new Error(`User Accounts Fetch FAILED: ${JSON.stringify(accsRes.body)}`);
    }

    // 7. TEST METRICS SYNC / DRAWDOWN CONDITIONS
    console.log('\nTesting MT5 Metrics Sync (POST /api/mt5/update-metrics)...');
    const updateRes = await request('POST', '/api/mt5/update-metrics', {
      accountId: testAccountId,
      balance: 102500,
      equity: 103000
    }, testTraderToken);

    if (updateRes.statusCode === 200 && updateRes.body.balance === 102500) {
      console.log('✅ MT5 Metrics Sync SUCCESS.');
    } else {
      throw new Error(`MT5 Metrics Sync FAILED: ${JSON.stringify(updateRes.body)}`);
    }

    // 8. TEST ADMIN PRIVILEGES
    console.log('\nTesting Admin Login (POST /api/auth/login)...');
    const adminLogin = await request('POST', '/api/auth/login', {
      email: 'admin@altmash.com',
      password: 'Admin@Altmash2026'
    });

    if (adminLogin.statusCode === 200 && adminLogin.body.token) {
      console.log('✅ Admin Login SUCCESS.');
      adminToken = adminLogin.body.token;
    } else {
      throw new Error(`Admin Login FAILED: ${JSON.stringify(adminLogin.body)}`);
    }

    console.log('\nTesting Admin Global Accounts View (GET /api/admin/accounts)...');
    const adminAccs = await request('GET', '/api/admin/accounts', null, adminToken);
    if (adminAccs.statusCode === 200 && adminAccs.body.length > 0) {
      console.log(`✅ Admin Global Accounts View SUCCESS. Global MT5 accounts logged: ${adminAccs.body.length}`);
    } else {
      throw new Error(`Admin Global Accounts View FAILED: ${JSON.stringify(adminAccs.body)}`);
    }

    console.log('\nTesting Admin Status Override (POST /api/admin/update-status)...');
    const statusOverride = await request('POST', '/api/admin/update-status', {
      accountId: testAccountId,
      status: 'ACTIVE',
      phase: 'Phase 2'
    }, adminToken);

    if (statusOverride.statusCode === 200 && statusOverride.body.success) {
      console.log('✅ Admin Status Override SUCCESS.');
    } else {
      throw new Error(`Admin Status Override FAILED: ${JSON.stringify(statusOverride.body)}`);
    }

    console.log('\nTesting Admin System Email Audit Logs (GET /api/admin/email-logs)...');
    const emailLogs = await request('GET', '/api/admin/email-logs', null, adminToken);
    if (emailLogs.statusCode === 200 && emailLogs.body.length > 0) {
      console.log(`✅ Admin Email Logs SUCCESS. Total system notifications sent: ${emailLogs.body.length}`);
    } else {
      throw new Error(`Admin Email Logs FAILED: ${JSON.stringify(emailLogs.body)}`);
    }

    console.log('\n====================================================');
    console.log('🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉');
    console.log('====================================================');
    process.exit(0);

  } catch (err) {
    console.error('\n❌ TEST SUITE FAILURE:', err.message);
    process.exit(1);
  }
}

// Run test suite
runTests();
