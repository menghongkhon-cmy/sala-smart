require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });

const mongoose = require('mongoose');
mongoose.set('autoIndex', false);

const Payment = require('../server/models/Payment');
const PaymentRequest = require('../server/models/PaymentRequest');
const { connectDB } = require('../server/db');

const OLD_INDEX_NAME = 'schoolId_1_method_1_transactionReference_1';
const REFERENCE_INDEX_NAME = 'schoolId_1_transactionReference_1';
const ACTIVE_STATUSES = ['pending', 'confirmed', 'verified', 'paid'];

async function migratePaymentReferenceIndex() {
  try {
    await connectDB();

    const requestCollection = PaymentRequest.collection;
    const requestIndexes = await requestCollection.indexes().catch(error => {
      if (error.code === 26 || error.codeName === 'NamespaceNotFound') return [];
      throw error;
    });
    for (const indexName of [OLD_INDEX_NAME, REFERENCE_INDEX_NAME]) {
      if (requestIndexes.some(index => index.name === indexName)) {
        await requestCollection.dropIndex(indexName);
      }
    }
    await requestCollection.createIndex(
      { schoolId: 1, transactionReference: 1 },
      {
        name: REFERENCE_INDEX_NAME,
        unique: true,
        partialFilterExpression: {
          status: { $in: ACTIVE_STATUSES },
          transactionReference: { $type: 'string', $gt: '' },
        },
      }
    );

    const paymentCollection = Payment.collection;
    for (const field of ['transactionReference', 'referenceNumber']) {
      await paymentCollection.updateMany(
        { [field]: { $in: ['', null] } },
        { $unset: { [field]: '' } }
      ).catch(error => {
        if (error.code !== 26 && error.codeName !== 'NamespaceNotFound') throw error;
      });
      const paymentIndexes = await paymentCollection.indexes().catch(error => {
        if (error.code === 26 || error.codeName === 'NamespaceNotFound') return [];
        throw error;
      });
      const fieldIndex = paymentIndexes.find(index =>
        index.key?.[field] === 1 && Object.keys(index.key).length === 1
      );
      if (fieldIndex && (!fieldIndex.unique || !fieldIndex.sparse)) {
        await paymentCollection.dropIndex(fieldIndex.name);
      }
      await paymentCollection.createIndex(
        { [field]: 1 },
        { name: `${field}_1`, unique: true, sparse: true }
      );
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
