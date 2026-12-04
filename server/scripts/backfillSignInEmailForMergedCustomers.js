
import '../loadEnv.js';
import mongoose from 'mongoose';
import Customer from '../models/Customer.js';

const APPLY = process.argv.includes('--apply');

const PAIRS = [
  ['CUST-000120997', 'agustin@crossfitalioth.com'],
  ['CUST-000122578', 'fpts2fqznx@privaterelay.appleid.com'],
  ['CUST-000123640', 'fxfnxrc8z2@privaterelay.appleid.com'],
  ['CUST-000122958', 'noursi.ghassan@gmail.com'],
  ['CUST-000122875', 'pavlinahara@icloud.com'],
  ['CUST-000124012', 'sandilinafarha@gmail.com']
];

const run = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`${APPLY ? 'APPLYING' : 'DRY RUN'} — ${PAIRS.length} pair(s)\n`);

  for (const [customerId, signInEmail] of PAIRS) {
    const customer = await Customer.findOne({ customerId });
    if (!customer) { console.log(`SKIP  ${customerId}: not found`); continue; }

    const clash = await Customer.findOne({ email: signInEmail, _id: { $ne: customer._id } }).select('customerId');
    if (clash) {
      console.log(`SKIP  ${customerId}: ${signInEmail} is already used by ${clash.customerId} — needs manual review, not touching either record`);
      continue;
    }

    console.log(`${customerId}: email ${customer.email || '(none)'} -> ${signInEmail}`);
    if (APPLY) {
      await Customer.updateOne({ _id: customer._id }, { $set: { email: signInEmail } });
    }
  }

  if (!APPLY) console.log('\nDry run only — nothing was changed. Re-run with --apply to write these changes.');
  await mongoose.disconnect();
};

run().catch((err) => { console.error('Backfill failed:', err); process.exitCode = 1; mongoose.disconnect(); });
