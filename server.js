require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const morgan = require('morgan');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { 
  initDb, 
  User, 
  Account, 
  Transaction, 
  Referral, 
  Email, 
  seedDefaultAccountsForUser 
} = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'altmash-super-secret-jwt-key-2026';

// Middleware
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// Serve frontend static assets from workspace directory
app.use(express.static(path.join(__dirname)));

// JWT Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) return res.status(401).json({ error: 'Access token required' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

// Admin Check Middleware
async function requireAdmin(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
    if (!user || user.is_admin !== 1) {
      return res.status(403).json({ error: 'Admin privileges required' });
    }
    next();
  } catch (err) {
    res.status(500).json({ error: 'Internal server error checking privileges' });
  }
}

// ============================================================================
// AUTHENTICATION ENDPOINTS
// ============================================================================

// Register User
app.post('/api/auth/register', async (req, res) => {
  const { 
    email, password, first_name, last_name, phone, 
    country, address, zip_code, city, state, referral_code 
  } = req.body;

  if (!email || !password || !first_name || !last_name) {
    return res.status(400).json({ error: 'Missing required signup fields' });
  }

  const normalizedEmail = email.toLowerCase().trim();

  try {
    // Check if user exists
    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Hash Password
    const password_hash = await bcrypt.hash(password, 10);

    // Track referral if referral code was passed
    let referrer_id = null;
    if (referral_code) {
      // Decode user ID from referral code (e.g. ALT-[mongodb hex id])
      const refMatch = referral_code.match(/ALT-([a-fA-F0-9]{24})/i);
      if (refMatch) {
        const parsedRefId = refMatch[1];
        const refUser = await User.findById(parsedRefId);
        if (refUser) {
          referrer_id = refUser._id;
        }
      }
    }

    // Create user
    const user = new User({
      email: normalizedEmail,
      password_hash,
      first_name,
      last_name,
      phone,
      country,
      address,
      zip_code,
      city,
      state,
      referrer_id,
      kyc_status: 'NONE'
    });
    await user.save();

    // Seed default mockup accounts for the new trader so dashboard matches original layout
    await seedDefaultAccountsForUser(user._id);

    // Create an automatic referral commission record if there's a referrer
    if (referrer_id) {
      const referral = new Referral({
        referrer_id,
        referred_id: user._id,
        commission_amount: 0,
        payout_status: 'UNPAID'
      });
      await referral.save();
    }

    // Log welcome email
    const welcomeEmail = new Email({
      user_id: user._id,
      subject: 'Welcome to Alt-Mash Trader Funding',
      body: `Hello ${first_name}, welcome aboard! We are excited to support your path to funding.`
    });
    await welcomeEmail.save();

    // Issue JWT
    const token = jwt.sign({ id: user._id, email: normalizedEmail, first_name, last_name }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({ 
      token, 
      user: { id: user._id, email: normalizedEmail, first_name, last_name } 
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create trader profile' });
  }
});

// Login User
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  const normalizedEmail = email.toLowerCase().trim();

  try {
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(400).json({ error: 'Invalid login credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid login credentials' });
    }

    const token = jwt.sign(
      { id: user._id, email: user.email, first_name: user.first_name, last_name: user.last_name, is_admin: user.is_admin }, 
      JWT_SECRET, 
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        is_admin: user.is_admin
      }
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Authentication failed' });
  }
});

// Get Current User Profile
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password_hash');
    if (!user) return res.status(404).json({ error: 'User profile not found' });

    res.json({
      id: user._id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      phone: user.phone,
      country: user.country,
      address: user.address,
      zip_code: user.zip_code,
      city: user.city,
      state: user.state,
      kyc_status: user.kyc_status,
      is_admin: user.is_admin,
      created_at: user.created_at,
      referral_code: `ALT-${user._id}`
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user state' });
  }
});

// ============================================================================
// KYC ENDPOINTS
// ============================================================================

// Submit KYC
app.post('/api/kyc/submit', authenticateToken, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user.id, { kyc_status: 'APPROVED' });
    
    const kycEmail = new Email({
      user_id: req.user.id,
      subject: 'KYC Verification Approved',
      body: 'Congratulations, your identity documents have been verified successfully.'
    });
    await kycEmail.save();

    res.json({ status: 'APPROVED', message: 'KYC identity verified and approved instantly.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to process KYC document' });
  }
});

// ============================================================================
// PAYMENT & CHALLENGE PURCHASE ENDPOINTS
// ============================================================================

// Checkout / Purchase Challenge
app.post('/api/payment/checkout', authenticateToken, async (req, res) => {
  const { accountSize, model, price } = req.body;

  if (!accountSize || !model || !price) {
    return res.status(400).json({ error: 'Missing challenge checkout options' });
  }

  try {
    // Generate simulated MT5 details
    const mt5Login = String(Math.floor(100000 + Math.random() * 900000));
    const mt5Password = 'AltPass_' + Math.random().toString(36).substring(2, 8) + '!';
    const mt5Investor = 'InvPass_' + Math.random().toString(36).substring(2, 8);
    const mt5Server = 'AltMashTrader-Live';
    
    // Drawdown params
    let dailyLossPct = 0.03; // 3%
    let overallLossPct = 0.05; // 5%
    let initialPhase = 'Funded';

    if (model === '1-step') {
      dailyLossPct = 0.03;
      overallLossPct = 0.06;
      initialPhase = 'Phase 1';
    } else if (model === '2-step') {
      dailyLossPct = 0.05;
      overallLossPct = 0.10;
      initialPhase = 'Phase 1';
    }

    const maxDailyLoss = accountSize * dailyLossPct;
    const maxOverallLoss = accountSize * overallLossPct;

    // Create Account record
    const account = new Account({
      user_id: req.user.id,
      mt5_login: mt5Login,
      mt5_password: mt5Password,
      mt5_investor_password: mt5Investor,
      mt5_server: mt5Server,
      account_size: accountSize,
      model,
      phase: initialPhase,
      balance: accountSize,
      equity: accountSize,
      max_daily_loss: maxDailyLoss,
      max_overall_loss: maxOverallLoss,
      status: 'ACTIVE'
    });
    await account.save();

    // Create Transaction record
    const refId = 'TXN-' + Math.random().toString(36).substring(2, 12).toUpperCase();
    const txn = new Transaction({
      user_id: req.user.id,
      account_id: account._id,
      type: 'PURCHASE',
      amount: price,
      status: 'COMPLETED',
      payment_gateway: 'STRIPE',
      reference_id: refId
    });
    await txn.save();

    // Handle affiliate commissions if user has a referrer
    const currentUser = await User.findById(req.user.id);
    if (currentUser && currentUser.referrer_id) {
      const commission = price * 0.15;
      
      // Update or create referral record
      await Referral.findOneAndUpdate(
        { referrer_id: currentUser.referrer_id, referred_id: req.user.id },
        { $inc: { commission_amount: commission } },
        { upsert: true, new: true }
      );

      // Log email to referrer about commission
      const commissionEmail = new Email({
        user_id: currentUser.referrer_id,
        subject: 'New Referral Commission Earned!',
        body: `Congratulations, your referred client purchased a challenge. You earned a commission of $${commission.toFixed(2)}.`
      });
      await commissionEmail.save();
    }

    // Log account email with credentials
    const credentialsEmail = new Email({
      user_id: req.user.id,
      subject: 'Your MT5 Credentials - Alt-Mash Trader',
      body: `Welcome! Your MT5 login credentials are: Login: ${mt5Login}, Password: ${mt5Password}, Server: ${mt5Server}`
    });
    await credentialsEmail.save();

    res.status(201).json({
      success: true,
      message: 'Challenge purchased and MT5 credentials provisioned.',
      account: {
        id: account._id,
        mt5_login: mt5Login,
        mt5_password: mt5Password,
        mt5_investor_password: mt5Investor,
        mt5_server: mt5Server,
        account_size: accountSize,
        balance: accountSize,
        equity: accountSize,
        status: 'ACTIVE'
      }
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to complete challenge purchase' });
  }
});

// View transaction history
app.get('/api/payment/history', authenticateToken, async (req, res) => {
  try {
    const list = await Transaction.find({ user_id: req.user.id }).sort({ created_at: -1 });
    res.json(list.map(t => ({
      id: t._id,
      user_id: t.user_id,
      account_id: t.account_id,
      type: t.type,
      amount: t.amount,
      status: t.status,
      payment_gateway: t.payment_gateway,
      reference_id: t.reference_id,
      created_at: t.created_at
    })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve transactions' });
  }
});

// ============================================================================
// MT5 MANAGER / SIMULATOR ENDPOINTS
// ============================================================================

// Fetch user accounts
app.get('/api/mt5/accounts', authenticateToken, async (req, res) => {
  try {
    const accounts = await Account.find({ user_id: req.user.id }).sort({ _id: -1 });
    res.json(accounts.map(acc => ({
      id: acc._id,
      user_id: acc.user_id,
      mt5_login: acc.mt5_login,
      mt5_password: acc.mt5_password,
      mt5_investor_password: acc.mt5_investor_password,
      mt5_server: acc.mt5_server,
      account_size: acc.account_size,
      model: acc.model,
      phase: acc.phase,
      balance: acc.balance,
      equity: acc.equity,
      max_daily_loss: acc.max_daily_loss,
      max_overall_loss: acc.max_overall_loss,
      status: acc.status,
      created_at: acc.created_at
    })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch accounts' });
  }
});

// Update Account Balance & Equity (simulator execution logs)
app.post('/api/mt5/update-metrics', authenticateToken, async (req, res) => {
  const { accountId, balance, equity, status } = req.body;
  if (!accountId || balance === undefined || equity === undefined) {
    return res.status(400).json({ error: 'Missing balance/equity updates' });
  }

  try {
    // Validate account belongs to user
    const acc = await Account.findOne({ _id: accountId, user_id: req.user.id });
    if (!acc) return res.status(404).json({ error: 'Trading account not found' });

    // Check drawdown breach conditions
    let targetStatus = status || acc.status;
    const dailyLoss = acc.account_size - equity;
    const maxDailyLimit = acc.max_daily_loss;
    const maxOverallLimit = acc.max_overall_loss;

    if (targetStatus === 'ACTIVE') {
      if (dailyLoss >= maxDailyLimit || (acc.account_size - equity) >= maxOverallLimit) {
        targetStatus = 'BREACHED';
        
        // Log email about breach
        const breachEmail = new Email({
          user_id: req.user.id,
          subject: `Trading Rule Breach - Account #${acc.mt5_login}`,
          body: `Alert: Your MT5 Account #${acc.mt5_login} breached drawdown parameters and is set to INACTIVE.`
        });
        await breachEmail.save();
      }
    }

    acc.balance = balance;
    acc.equity = equity;
    acc.status = targetStatus;
    await acc.save();

    res.json({ success: true, balance, equity, status: targetStatus });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to sync account metrics' });
  }
});

// ============================================================================
// CRM & REFERRALS ENDPOINTS
// ============================================================================

// Get Referral stats
app.get('/api/affiliate/stats', authenticateToken, async (req, res) => {
  try {
    const referrals = await Referral.find({ referrer_id: req.user.id })
      .populate('referred_id', 'first_name last_name email')
      .sort({ created_at: -1 });

    let totalEarned = 0;
    let unpaidAmount = 0;

    const mappedReferrals = referrals.map(ref => {
      totalEarned += ref.commission_amount;
      if (ref.payout_status === 'UNPAID') {
        unpaidAmount += ref.commission_amount;
      }
      return {
        id: ref._id,
        commission_amount: ref.commission_amount,
        payout_status: ref.payout_status,
        created_at: ref.created_at,
        first_name: ref.referred_id ? ref.referred_id.first_name : 'N/A',
        last_name: ref.referred_id ? ref.referred_id.last_name : 'N/A',
        email: ref.referred_id ? ref.referred_id.email : 'N/A'
      };
    });

    res.json({
      referrals: mappedReferrals,
      total_earned: totalEarned,
      unpaid_amount: unpaidAmount
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve referral dashboard data' });
  }
});

// Request affiliate payout
app.post('/api/affiliate/payout', authenticateToken, async (req, res) => {
  try {
    const referrals = await Referral.find({ referrer_id: req.user.id, payout_status: 'UNPAID' });
    const amount = referrals.reduce((sum, r) => sum + r.commission_amount, 0);

    if (amount <= 0) {
      return res.status(400).json({ error: 'No unpaid commission balance available.' });
    }

    // Set referrals to paid
    await Referral.updateMany({ referrer_id: req.user.id, payout_status: 'UNPAID' }, { payout_status: 'PAID' });

    // Insert payout transaction record
    const refId = 'PAY-' + Math.random().toString(36).substring(2, 12).toUpperCase();
    const txn = new Transaction({
      user_id: req.user.id,
      type: 'PAYOUT',
      amount,
      status: 'COMPLETED',
      reference_id: refId
    });
    await txn.save();

    // Log email
    const payoutEmail = new Email({
      user_id: req.user.id,
      subject: 'Affiliate Commission Payout Completed',
      body: `Your affiliate payout of $${amount.toFixed(2)} was successfully processed and sent.`
    });
    await payoutEmail.save();

    res.json({ success: true, amount, reference_id: refId });
  } catch (err) {
    res.status(500).json({ error: 'Failed to complete affiliate commission withdrawal' });
  }
});

// ============================================================================
// EMAIL NOTIFICATION ENDPOINTS
// ============================================================================

// Get Emails
app.get('/api/emails/my-emails', authenticateToken, async (req, res) => {
  try {
    const list = await Email.find({ user_id: req.user.id }).sort({ sent_at: -1 });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// ============================================================================
// ADMIN PANEL ENDPOINTS
// ============================================================================

// Get all users
app.get('/api/admin/traders', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const traders = await User.find({ is_admin: 0 }).select('-password_hash').sort({ _id: -1 });
    res.json(traders.map(t => ({
      id: t._id,
      email: t.email,
      first_name: t.first_name,
      last_name: t.last_name,
      phone: t.phone,
      country: t.country,
      kyc_status: t.kyc_status,
      created_at: t.created_at
    })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch traders database' });
  }
});

// Get all trading accounts
app.get('/api/admin/accounts', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const accounts = await Account.find()
      .populate('user_id', 'email first_name last_name')
      .sort({ _id: -1 });

    res.json(accounts.map(acc => ({
      id: acc._id,
      user_id: acc.user_id ? acc.user_id._id : null,
      mt5_login: acc.mt5_login,
      mt5_password: acc.mt5_password,
      mt5_investor_password: acc.mt5_investor_password,
      mt5_server: acc.mt5_server,
      account_size: acc.account_size,
      model: acc.model,
      phase: acc.phase,
      balance: acc.balance,
      equity: acc.equity,
      max_daily_loss: acc.max_daily_loss,
      max_overall_loss: acc.max_overall_loss,
      status: acc.status,
      created_at: acc.created_at,
      trader_email: acc.user_id ? acc.user_id.email : 'N/A',
      first_name: acc.user_id ? acc.user_id.first_name : 'N/A',
      last_name: acc.user_id ? acc.user_id.last_name : 'N/A'
    })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve trading accounts list' });
  }
});

// Update Account Status (e.g. manually reset breach or passed challenge)
app.post('/api/admin/update-status', authenticateToken, requireAdmin, async (req, res) => {
  const { accountId, status, phase } = req.body;
  if (!accountId || !status) return res.status(400).json({ error: 'Account ID and target status required' });

  try {
    const acc = await Account.findById(accountId);
    if (!acc) return res.status(404).json({ error: 'Trading account not found' });

    acc.status = status;
    if (phase) {
      acc.phase = phase;
    }
    await acc.save();

    // Notify user
    const noticeEmail = new Email({
      user_id: acc.user_id,
      subject: 'Account Status Updated by Admin',
      body: `Your MT5 Account #${acc.mt5_login} status has been updated to ${status}${phase ? ' (' + phase + ')' : ''}.`
    });
    await noticeEmail.save();

    res.json({ success: true, message: `Account #${acc.mt5_login} updated successfully.` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to modify account' });
  }
});

// Fetch system emails
app.get('/api/admin/email-logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const emails = await Email.find()
      .populate('user_id', 'email')
      .sort({ sent_at: -1 });

    res.json(emails.map(e => ({
      id: e._id,
      user_id: e.user_id ? e.user_id._id : null,
      subject: e.subject,
      body: e.body,
      sent_at: e.sent_at,
      recipient_email: e.user_id ? e.user_id.email : 'N/A'
    })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to query email logs' });
  }
});

// Fallback HTML routing for Single Page Apps compatibility
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Init database and listen
initDb().then(() => {
  app.listen(PORT, () => {
    console.log(`Backend server successfully running on http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('Failed to initialize database and boot server:', err);
});
