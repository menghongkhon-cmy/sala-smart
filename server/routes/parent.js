const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const PaymentRequest = require('../models/PaymentRequest');
const StudentFeeCharge = require('../models/StudentFeeCharge');
const Student = require('../models/Student');
const Notification = require('../models/Notification');
const { auth, requireParent } = require('../middleware/auth');
const { receivePaymentReceipt } = require('../services/paymentReceiptStorage');
const { verifyReceipt } = require('../services/receiptAiVerifier');
const { sendPaymentReceiptToTelegram } = require('../services/telegramNotifier');

function duplicateReferenceMessage() {
  return 'លេខយោងប្រតិបត្តិការនេះមានរួចហើយ / This transaction reference has already been submitted';
}

function duplicateKeyMessage(error) {
  const fields = [...new Set([
    ...Object.keys(error.keyPattern || {}),
    ...Object.keys(error.keyValue || {}),
  ])];
  if (fields.includes('studentId') && fields.includes('month')) {
    return 'An invoice already exists for this student and month';
  }
  if (fields.includes('transactionReference') || fields.includes('referenceNumber')) {
    return 'This transaction reference has already been submitted';
  }
  if (fields.length) return `Duplicate value for ${fields.join(', ')}`;
  return 'A record with these values already exists';
}

function normalizeDetectedReference(value) {
  const reference = String(value || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!reference
    || reference.length > 120
    || /[\u0000-\u001f\u007f]/.test(reference)
    || !/[\p{L}\p{N}]/u.test(reference)) {
    return '';
  }
  return reference;
}

router.get('/portal', auth, requireParent, async (req, res) => {
  try {
    const studentIds = req.user.studentIds || [];
    if (studentIds.length === 0) {
      return res.json({
        students: [],
        attendance: [],
        absenceNotifications: [],
        notifications: [],
        invoices: [],
        payments: [],
        paymentRequests: [],
      });
    }

    const [students, attendance, invoices, payments, paymentRequests] = await Promise.all([
      Student.find({ _id: { $in: studentIds } })
        .populate('classId', 'name gradeLevel section')
        .sort({ nameKh: 1 })
        .lean(),
      Attendance.find({
        studentId: { $in: studentIds },
        $or: [{ sentToFamily: true }, { sentToParent: true }, { sentToParents: true }],
      })
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section')
        .populate('recordedBy', 'name')
        .populate('markedBy', 'name')
        .populate('notifiedBy', 'name')
        .sort({ date: -1 })
        .limit(500)
        .lean(),
      Invoice.find({ studentId: { $in: studentIds } })
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section')
        .sort({ month: -1 })
        .limit(100)
        .lean(),
      Payment.find({ studentId: { $in: studentIds }, voided: false })
        .populate('studentId', 'code nameKh nameEn')
        .populate('invoiceId', 'number month')
        .populate('studentFeeChargeId', 'itemNameKm itemNameEn category')
        .sort({ paidAt: -1 })
        .limit(100)
        .lean(),
      PaymentRequest.find({ parentId: req.user._id })
        .populate('studentId', 'code nameKh nameEn')
        .populate('invoiceId', 'number month')
        .populate('studentFeeChargeId', 'itemNameKm itemNameEn category')
        .populate('paymentId', 'receiptNo paidAt')
        .sort({ requestedAt: -1 })
        .limit(100)
        .lean(),
    ]);
    const invoicesWithBalances = invoices.map(invoice => {
      const remainingCents = Math.max(
        0,
        invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0)
      );
      return {
        ...invoice,
        remainingCents,
        paidAmount: (invoice.paidCents || 0) / 100,
        remainingBalance: remainingCents / 100,
        pendingPaymentCents: invoice.pendingPaymentCents || 0,
        availableCents: Math.max(0, remainingCents - (invoice.pendingPaymentCents || 0)),
        status: remainingCents === 0 ? 'paid' : invoice.paidCents > 0 ? 'partial' : 'unpaid',
      };
    });
    const absenceNotifications = attendance.filter(record =>
      (record.sentToFamily || record.sentToParent || record.sentToParents)
      && ['absent', 'excused', 'permission'].includes(record.status)
    );
    const notifications = await Notification.find({
      recipientId: req.user._id,
      type: 'attendance',
      attendanceId: { $in: absenceNotifications.map(record => record._id) },
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      students,
      attendance,
      absenceNotifications,
      notifications,
      invoices: invoicesWithBalances,
      payments,
      paymentRequests,
    });
  } catch (error) {
    console.error('Get parent portal error:', error);
    res.status(500).json({ error: 'Failed to fetch parent portal data' });
  }
});

router.get('/attendance', auth, requireParent, async (req, res) => {
  try {
    const studentIds = req.user.studentIds || [];
    if (studentIds.length === 0) return res.json([]);

    const records = await Attendance.find({
      studentId: { $in: studentIds },
      $or: [{ sentToFamily: true }, { sentToParent: true }, { sentToParents: true }],
    })
      .populate('studentId', 'code nameKh nameEn')
      .populate('classId', 'name gradeLevel section')
      .sort({ date: -1, createdAt: -1 })
      .lean();

    res.json(records);
  } catch (error) {
    console.error('Get parent attendance error:', error);
    res.status(500).json({ error: 'Failed to fetch family attendance' });
  }
});

router.post('/pay', auth, requireParent, receivePaymentReceipt, async (req, res) => {
  const body = req.body || {};
  let ref = '';
  const submittedAmountUsd = body.amountUsd !== undefined
    ? Number(body.amountUsd)
    : Number(body.amountCents) / 100;
  const amountCents = Math.round(submittedAmountUsd * 100);
  const amountUsd = amountCents / 100;
  const imageBuffer = req.file?.buffer;
  let invoiceForCheck;
  let chargeForCheck;
  let paymentStudent;
  let paymentClassName;
  let paymentDescription;
  let verification;

  console.info('Parent payment request parsed:', {
    bodyKeys: Object.keys(body).filter(key => key !== 'receiptImage'),
    invoiceId: body.invoiceId,
    chargeId: body.chargeId,
    studentId: body.studentId,
    month: body.month,
    amount: body.amount,
    amountUsd: body.amountUsd,
    amountCents: body.amountCents,
    file: req.file ? {
      fieldname: req.file.fieldname,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
    } : null,
  });

  try {
    const { invoiceId, chargeId, method } = body;
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'A payment receipt image is required' });
    }
    if (Boolean(invoiceId) === Boolean(chargeId)) {
      return res.status(400).json({ error: 'Submit exactly one tuition invoice or school fee charge ID' });
    }
    if (invoiceId && !mongoose.Types.ObjectId.isValid(invoiceId)) {
      return res.status(400).json({ error: 'A valid invoice ID is required' });
    }
    if (chargeId && !mongoose.Types.ObjectId.isValid(chargeId)) {
      return res.status(400).json({ error: 'A valid store charge ID is required' });
    }
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      return res.status(400).json({
        error: 'Payment amount must be a positive whole number of cents',
      });
    }
    if (!Number.isFinite(submittedAmountUsd)
      || Math.abs(submittedAmountUsd - amountUsd) > 1e-7) {
      return res.status(400).json({
        error: 'Payment amount must have no more than two decimal places',
      });
    }
    if (!['bank', 'qr'].includes(method)) {
      return res.status(400).json({ error: 'Payment method must be bank or qr' });
    }
    if (!req.user.schoolId && !chargeId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    let availableCents;
    if (chargeId) {
      chargeForCheck = await StudentFeeCharge.findOne({
        _id: chargeId,
        studentId: { $in: req.user.studentIds || [] },
        ...(req.user.schoolId ? { schoolId: req.user.schoolId } : {}),
      })
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section');
      if (!chargeForCheck) {
        return res.status(404).json({ error: 'Store charge not found for a linked student' });
      }
      paymentStudent = chargeForCheck.studentId;
      paymentClassName = chargeForCheck.classId?.name || '';
      paymentDescription = `${chargeForCheck.itemNameEn} / ${chargeForCheck.itemNameKm}`;
      availableCents = Math.max(
        0,
        Math.round((
          chargeForCheck.totalAmountUsd
          - (chargeForCheck.paidAmountUsd || 0)
          - (chargeForCheck.pendingAmountUsd || 0)
        ) * 100)
      );
    } else {
      invoiceForCheck = await Invoice.findOne({
        _id: invoiceId,
        studentId: { $in: req.user.studentIds || [] },
      })
        .populate('studentId', 'code nameKh nameEn')
        .populate('classId', 'name gradeLevel section');
      if (!invoiceForCheck) {
        return res.status(404).json({ error: 'Invoice not found for a linked student' });
      }
      paymentStudent = invoiceForCheck.studentId;
      paymentClassName = invoiceForCheck.classId?.name || '';
      paymentDescription = invoiceForCheck.month;
      availableCents = Math.max(
        0,
        invoiceForCheck.amountCents
          - (invoiceForCheck.discountCents || 0)
          - (invoiceForCheck.paidCents || 0)
          - (invoiceForCheck.pendingPaymentCents || 0)
      );
    }

    const paymentSchoolId = req.user.schoolId || chargeForCheck?.schoolId;
    if (!paymentSchoolId) {
      return res.status(403).json({ error: 'Your account is not assigned to a school' });
    }

    console.info('Parent payment target resolved:', {
      studentId: paymentStudent?._id,
      invoiceId: invoiceForCheck?._id,
      chargeId: chargeForCheck?._id,
      description: paymentDescription,
      amount: amountCents / 100,
    });

    const schoolStudentIds = await Student.find({ schoolId: paymentSchoolId }).distinct('_id');
    const duplicateStudentIds = [...new Set([
      ...schoolStudentIds.map(String),
      ...(req.user.studentIds || []).map(String),
    ])];
    const activeRequestStatuses = ['pending', 'confirmed', 'verified', 'paid'];
    const activePaymentStatuses = ['pending', 'verified', 'paid'];
    const findDuplicate = async session => {
      if (!ref) return false;
      const requestByReference = PaymentRequest.findOne({
        schoolId: paymentSchoolId,
        transactionReference: ref,
        status: { $in: activeRequestStatuses },
      }).select('_id');
      const paymentByReference = Payment.findOne({
        studentId: { $in: duplicateStudentIds },
        $and: [
          { $or: [{ transactionReference: ref }, { referenceNumber: ref }] },
          {
            $or: [
              { status: { $in: activePaymentStatuses } },
              { status: { $exists: false } },
            ],
          },
        ],
        voided: { $ne: true },
      }).select('_id');
      const queries = [requestByReference, paymentByReference];
      if (session) queries.forEach(query => query.session(session));
      const matches = await Promise.all(queries);
      return matches.some(Boolean);
    };

    if (availableCents <= 0 || amountCents > availableCents) {
      return res.status(409).json({
        error: 'Payment amount exceeds the available balance',
      });
    }

    verification = await verifyReceipt({
      imageBuffer: req.file.buffer,
      mimeType: req.file.mimetype,
      amountUsd: amountCents / 100,
      amountKhr: Math.round(amountCents / 100 * 4100),
    });
    ref = normalizeDetectedReference(verification.aiVerification?.detectedRef);
    if (verification.aiVerification) {
      verification.aiVerification.detectedRef = ref;
    }

    if (ref && await findDuplicate()) {
      return res.status(409).json({ error: duplicateReferenceMessage() });
    }

    let savedPaymentRequest;
    let previousRequestNo;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          let invoice;
          let charge;
          let requestStudentId;
          if (chargeId) {
            charge = await StudentFeeCharge.findOne({
              _id: chargeId,
              schoolId: paymentSchoolId,
              studentId: { $in: req.user.studentIds || [] },
            }).session(session);
            if (!charge) {
              throw Object.assign(new Error('Store charge not found for a linked student'), { status: 404 });
            }
            requestStudentId = charge.studentId;
          } else {
            invoice = await Invoice.findOne({
              _id: invoiceId,
              studentId: { $in: req.user.studentIds || [] },
            }).populate('studentId', '_id').session(session);
            if (!invoice) {
              throw Object.assign(new Error('Invoice not found for a linked student'), { status: 404 });
            }
            requestStudentId = invoice.studentId._id;
          }

          if (await findDuplicate(session)) {
            throw Object.assign(new Error(duplicateReferenceMessage()), {
              status: 409,
              duplicateReference: true,
            });
          }

          const currentAvailableCents = charge
            ? Math.max(
              0,
              Math.round((
                charge.totalAmountUsd
                - (charge.paidAmountUsd || 0)
                - (charge.pendingAmountUsd || 0)
              ) * 100)
            )
            : Math.max(
              0,
              invoice.amountCents
                - (invoice.discountCents || 0)
                - (invoice.paidCents || 0)
                - (invoice.pendingPaymentCents || 0)
            );
          if (amountCents > currentAvailableCents) {
            throw Object.assign(new Error('Payment amount exceeds the available balance'), {
              status: 409,
            });
          }

          if (charge) {
            charge.pendingAmountUsd = (
              Math.round((charge.pendingAmountUsd || 0) * 100) + amountCents
            ) / 100;
            await charge.save({ session });
          } else {
            invoice.pendingPaymentCents = (invoice.pendingPaymentCents || 0) + amountCents;
            await invoice.save({ session });
          }

          const paymentRequest = new PaymentRequest({
            ...(previousRequestNo
              ? { requestNo: PaymentRequest.generateUniqueRequestNo(previousRequestNo) }
              : {}),
            schoolId: paymentSchoolId,
            parentId: req.user._id,
            ...(invoice ? { invoiceId: invoice._id } : { studentFeeChargeId: charge._id }),
            studentId: requestStudentId,
            amountCents,
            amountUsd,
            method,
            ...(ref ? { transactionReference: ref } : {}),
            receiptData: imageBuffer,
            receiptMimeType: req.file.mimetype,
            aiStatus: verification.aiStatus,
            aiVerification: verification.aiVerification,
            status: 'pending',
            requestedAt: new Date(),
          });
          paymentRequest.receiptUrl = `/api/payments/requests/${paymentRequest._id}/receipt`;
          try {
            await paymentRequest.save({ session });
          } catch (error) {
            const fields = new Set([
              ...Object.keys(error.keyPattern || {}),
              ...Object.keys(error.keyValue || {}),
            ]);
            if (error.code === 11000 && fields.has('requestNo')) {
              previousRequestNo = paymentRequest.requestNo;
            }
            throw error;
          }
          savedPaymentRequest = paymentRequest;
        });
        break;
      } catch (error) {
        const duplicateFields = new Set([
          ...Object.keys(error.keyPattern || {}),
          ...Object.keys(error.keyValue || {}),
        ]);
        if (attempt === 0 && error.code === 11000 && duplicateFields.has('requestNo')) {
          previousRequestNo = previousRequestNo || error.keyValue?.requestNo;
          continue;
        }
        throw error;
      } finally {
        await session.endSession();
      }
    }

    let telegramNotification;
    try {
      const telegramResponse = await sendPaymentReceiptToTelegram({
        payment: savedPaymentRequest,
        student: paymentStudent,
        parent: req.user,
        receiptBuffer: req.file.buffer,
        mimeType: req.file.mimetype,
        aiResult: verification,
        className: paymentClassName,
        month: invoiceForCheck?.month || '',
        itemDescription: chargeForCheck ? paymentDescription : '',
      });
      console.log('Telegram payment receipt API response:', JSON.stringify(telegramResponse));
      telegramNotification = { sent: true };
    } catch (error) {
      if (error.telegramResponse) {
        console.error('Telegram payment receipt API response:', JSON.stringify(error.telegramResponse));
      } else {
        console.error('Telegram payment receipt notification failed:', error.message);
      }
      telegramNotification = { sent: false, error: error.message };
    }

    const paymentRequestResponse = savedPaymentRequest.toObject();
    delete paymentRequestResponse.receiptData;
    res.status(201).json({
      success: true,
      paymentRequest: paymentRequestResponse,
      telegramNotification,
    });
  } catch (error) {
    console.error('Parent payment error:', error);
    const duplicateFields = new Set([
      ...Object.keys(error.keyPattern || {}),
      ...Object.keys(error.keyValue || {}),
    ]);
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ error: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({
        error: duplicateFields.has('requestNo')
          ? 'Unable to allocate a unique payment request number'
          : duplicateFields.has('transactionReference') || duplicateFields.has('referenceNumber')
            ? duplicateReferenceMessage()
            : duplicateKeyMessage(error),
      });
    }
    res.status(500).json({ error: 'Failed to submit payment for verification' });
  }
});

module.exports = router;
