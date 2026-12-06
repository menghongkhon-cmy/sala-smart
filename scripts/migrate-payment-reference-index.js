require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });

const mongoose = require('mongoose');
mongoose.set('autoIndex', false);

const PaymentRequest = require('../server/models/PaymentRequest');
const { connectDB } = require('../server/db');

const OLD_INDEX_NAME = 'schoolId_1_method_1_transactionReference_1';
const ACTIVE_STATUSES = ['pending', 'confirmed', 'verified', 'paid'];

async function migratePaymentReferenceIndex() {
  try {
    await connectDB();

    const collection = PaymentRequest.collection;
    await collection.createIndex(
      { schoolId: 1, transactionReference: 1 },
      {
        name: 'schoolId_1_transactionReference_1',
        unique: true,
        partialFilterExpression: { status: { $in: ACTIVE_STATUSES } },
      }
    );

    const indexes = await collection.indexes();
    const oldIndex = indexes.find(index => index.name === OLD_INDEX_NAME);
    if (oldIndex) {
      await collection.dropIndex(OLD_INDEX_NAME);
    }

    console.log('Payment transaction reference index migration completed');
  } finally {
    await mongoose.connection.close();
  }
}

migratePaymentReferenceIndex().catch(error => {
  console.error('Payment transaction reference index migration failed:', error);
  process.exitCode = 1;
});
