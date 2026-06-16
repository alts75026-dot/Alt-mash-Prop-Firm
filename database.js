const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// 1. SCHEMAS DEFINITIONS

const userSchema = new mongoose.Schema({
  email: { type: String, unique: true, required: true },
  password_hash: { type: String, required: true },
  first_name: { type: String, required: true },
  last_name: { type: String, required: true },
  phone: String,
  country: String,
  address: String,
  zip_code: String,
  city: String,
  state: String,
  kyc_status: { type: String, default: 'NONE' }, // 'NONE', 'PENDING', 'APPROVED', 'REJECTED'
  referrer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  is_admin: { type: Number, default: 0 }, // 0 for user, 1 for admin
  created_at: { type: Date, default: Date.now }
});

const accountSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  mt5_login: { type: String, unique: true, required: true },
  mt5_password: { type: String, required: true },
  mt5_investor_password: { type: String, required: true },
  mt5_server: { type: String, required: true },
  account_size: { type: Number, required: true },
  model: { type: String, required: true }, // 'instant', '1-step', '2-step'
  phase: { type: String, required: true }, // 'Phase 1', 'Phase 2', 'Funded'
  balance: { type: Number, required: true },
  equity: { type: Number, required: true },
  max_daily_loss: { type: Number, required: true },
  max_overall_loss: { type: Number, required: true },
  status: { type: String, default: 'ACTIVE' }, // 'ACTIVE', 'BREACHED', 'PASSED'
  created_at: { type: Date, default: Date.now }
});

const transactionSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  account_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  type: { type: String, required: true }, // 'PURCHASE', 'PAYOUT', 'REFUND'
  amount: { type: Number, required: true },
  status: { type: String, default: 'COMPLETED' }, // 'PENDING', 'COMPLETED', 'FAILED'
  payment_gateway: { type: String, default: 'STRIPE' },
  reference_id: { type: String, unique: true },
  created_at: { type: Date, default: Date.now }
});

const referralSchema = new mongoose.Schema({
  referrer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  referred_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  commission_amount: { type: Number, default: 0 },
  payout_status: { type: String, default: 'UNPAID' }, // 'UNPAID', 'PAID'
  created_at: { type: Date, default: Date.now }
});

const emailSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  subject: { type: String, required: true },
  body: { type: String, required: true },
  sent_at: { type: Date, default: Date.now }
});

// 2. MONGOOSE MODELS
const User = mongoose.model('User', userSchema);
const Account = mongoose.model('Account', accountSchema);
const Transaction = mongoose.model('Transaction', transactionSchema);
const Referral = mongoose.model('Referral', referralSchema);
const Email = mongoose.model('Email', emailSchema);

// 3. DATABASE INITIALIZATION & SEEDING

async function initDb() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI environment variable is missing in .env file!');
  }

  // Connect to MongoDB
  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB successfully.');

  // Seed default admin if needed
  const adminCheck = await User.findOne({ email: 'admin@altmash.com' });
  if (!adminCheck) {
    const adminPassHash = await bcrypt.hash('Admin@Altmash2026', 10);
    const admin = new User({
      email: 'admin@altmash.com',
      password_hash: adminPassHash,
      first_name: 'Alt-Mash',
      last_name: 'Admin',
      country: 'US',
      is_admin: 1
    });
    await admin.save();
    console.log('Seeded admin user (admin@altmash.com / Admin@Altmash2026)');
  }

  // Seed default trader if needed
  const userCheck = await User.findOne({ email: 'trader@altmash.com' });
  if (!userCheck) {
    const userPassHash = await bcrypt.hash('Trader2026!', 10);
    const trader = new User({
      email: 'trader@altmash.com',
      password_hash: userPassHash,
      first_name: 'John',
      last_name: 'Trader',
      country: 'US',
      is_admin: 0,
      kyc_status: 'APPROVED'
    });
    await trader.save();

    await seedDefaultAccountsForUser(trader._id);
    console.log('Seeded test trader user (trader@altmash.com / Trader2026!) with the 4 mockup accounts.');
  }
}

async function seedDefaultAccountsForUser(userId) {
  const accountsData = [
    {
      login: '2248235',
      pass: 'Xv#9mT2kP',
      investor: 'Inv#Alt1234',
      server: 'AltMashTrader-Live',
      size: 5000,
      model: 'instant',
      phase: 'Funded',
      balance: 5085.87,
      equity: 5085.87,
      daily: 150,
      overall: 250,
      status: 'ACTIVE'
    },
    {
      login: '2236564',
      pass: 'Bq!7nW3sR',
      investor: 'Inv#Alt5678',
      server: 'AltMashTrader-Live',
      size: 5000,
      model: 'instant',
      phase: 'Funded',
      balance: 4953.32,
      equity: 4953.32,
      daily: 150,
      overall: 250,
      status: 'BREACHED'
    },
    {
      login: '219284',
      pass: 'Lp$4cZ8yN',
      investor: 'Inv#Alt9012',
      server: 'AltMashTrader-Live',
      size: 100000,
      model: '2-step',
      phase: 'Phase 1',
      balance: 95801.78,
      equity: 95801.78,
      daily: 3000,
      overall: 5000,
      status: 'BREACHED'
    },
    {
      login: '2180598',
      pass: 'Ck@6hY1wJ',
      investor: 'Inv#Alt3456',
      server: 'AltMashTrader-Live',
      size: 5000,
      model: 'instant',
      phase: 'Funded',
      balance: 5000.79,
      equity: 5000.79,
      daily: 150,
      overall: 250,
      status: 'BREACHED'
    }
  ];

  for (const acc of accountsData) {
    try {
      const existing = await Account.findOne({ mt5_login: acc.login });
      if (!existing) {
        const doc = new Account({
          user_id: userId,
          mt5_login: acc.login,
          mt5_password: acc.pass,
          mt5_investor_password: acc.investor,
          mt5_server: acc.server,
          account_size: acc.size,
          model: acc.model,
          phase: acc.phase,
          balance: acc.balance,
          equity: acc.equity,
          max_daily_loss: acc.daily,
          max_overall_loss: acc.overall,
          status: acc.status
        });
        await doc.save();
      }
    } catch (err) {
      console.error(`Error seeding account ${acc.login}:`, err.message);
    }
  }
}

module.exports = {
  User,
  Account,
  Transaction,
  Referral,
  Email,
  initDb,
  seedDefaultAccountsForUser
};
