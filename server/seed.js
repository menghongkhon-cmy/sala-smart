const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

/**
 * Demo Data Seeder for Sala Smart
 * Run with: npm run seed (resets existing data)
 * Update only the parent demo account with: npm run seed:parent
 *
 * Creates:
 * - 16 classes (1A-8B)
 * - 320 fictional students at $40/month
 * - 3 months of invoices with mixed statuses
 * - 2 weeks of attendance
 * - Sample expenses
 * - Demo accounts (owner, admin, 16 teachers, parent)
 */

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const { connectDB } = require('./db');
const User = require('./models/User');
const Class = require('./models/Class');
const Student = require('./models/Student');
const Invoice = require('./models/Invoice');
const Payment = require('./models/Payment');
const Attendance = require('./models/Attendance');
const Expense = require('./models/Expense');
const Counter = require('./models/Counter');
const { exportParentsDirectory } = require('../scripts/export-parents');

const SEED_PASSWORD = 'demo123';
const CLASS_PARENT_PASSWORD = '123456';
const TEACHER_PASSWORD = 'teacher123';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const TEACHER_SEEDS = [
  { gradeLevel: 1, section: 'A', name: 'សុខ ចាន់ណា (Sok Channa)', email: 'sok.channa.salasmart@gmail.com', baseMonthlySalaryCents: 35000, bankName: 'ABA Bank', bankAccountNumber: '001 482 910' },
  { gradeLevel: 1, section: 'B', name: 'កែវ សុភា (Keo Sophea)', email: 'keo.sophea.salasmart@gmail.com', baseMonthlySalaryCents: 35500, bankName: 'ACLEDA Bank', bankAccountNumber: '002 739 104' },
  { gradeLevel: 2, section: 'A', name: 'លី ដារ៉ា (Ly Dara)', email: 'ly.dara.salasmart@gmail.com', baseMonthlySalaryCents: 36000, bankName: 'ABA Bank', bankAccountNumber: '003 186 527' },
  { gradeLevel: 2, section: 'B', name: 'ហេង ម៉ាលី (Heng Maly)', email: 'heng.maly.salasmart@gmail.com', baseMonthlySalaryCents: 36500, bankName: 'ACLEDA Bank', bankAccountNumber: '004 925 318' },
  { gradeLevel: 3, section: 'A', name: 'ចាន់ វុទ្ធី (Chan Vuthy)', email: 'chan.vuthy.salasmart@gmail.com', baseMonthlySalaryCents: 37000, bankName: 'ABA Bank', bankAccountNumber: '005 374 860' },
  { gradeLevel: 3, section: 'B', name: 'អ៊ុក បុប្ផា (Ouk Bopha)', email: 'ouk.bopha.salasmart@gmail.com', baseMonthlySalaryCents: 37500, bankName: 'ACLEDA Bank', bankAccountNumber: '006 518 243' },
  { gradeLevel: 4, section: 'A', name: 'ឈុន រតនា (Chhun Ratana)', email: 'chhun.ratana.salasmart@gmail.com', baseMonthlySalaryCents: 38000, bankName: 'ABA Bank', bankAccountNumber: '007 642 195' },
  { gradeLevel: 4, section: 'B', name: 'មាស សុខា (Meas Sokha)', email: 'meas.sokha.salasmart@gmail.com', baseMonthlySalaryCents: 38500, bankName: 'ACLEDA Bank', bankAccountNumber: '008 307 451' },
  { gradeLevel: 5, section: 'A', name: 'ពេជ្រ ពិសិដ្ឋ (Pich Piseth)', email: 'pich.piseth.salasmart@gmail.com', baseMonthlySalaryCents: 39000, bankName: 'ABA Bank', bankAccountNumber: '009 841 726' },
  { gradeLevel: 5, section: 'B', name: 'ងួន ស្រីមុំ (Nguon Sreymom)', email: 'nguon.sreymom.salasmart@gmail.com', baseMonthlySalaryCents: 39500, bankName: 'ACLEDA Bank', bankAccountNumber: '010 256 938' },
  { gradeLevel: 6, section: 'A', name: 'តាន់ វិបុល (Tan Vibol)', email: 'tan.vibol.salasmart@gmail.com', baseMonthlySalaryCents: 40000, bankName: 'ABA Bank', bankAccountNumber: '011 493 207' },
  { gradeLevel: 6, section: 'B', name: 'ស៊ុន ចន្ធូ (Sun Chanthou)', email: 'sun.chanthou.salasmart@gmail.com', baseMonthlySalaryCents: 40500, bankName: 'ACLEDA Bank', bankAccountNumber: '012 768 514' },
  { gradeLevel: 7, section: 'A', name: 'ឃឹម សុវណ្ណ (Khim Sovann)', email: 'khim.sovann.salasmart@gmail.com', baseMonthlySalaryCents: 41000, bankName: 'ABA Bank', bankAccountNumber: '013 125 649' },
  { gradeLevel: 7, section: 'B', name: 'យ៉ែម នារី (Yem Neary)', email: 'yem.neary.salasmart@gmail.com', baseMonthlySalaryCents: 41500, bankName: 'ACLEDA Bank', bankAccountNumber: '014 936 082' },
  { gradeLevel: 8, section: 'A', name: 'ផាន់ រិទ្ធី (Phan Rithy)', email: 'phan.rithy.salasmart@gmail.com', baseMonthlySalaryCents: 42000, bankName: 'ABA Bank', bankAccountNumber: '015 584 371' },
  { gradeLevel: 8, section: 'B', name: 'នួន កញ្ញា (Nuon Kanha)', email: 'nuon.kanha.salasmart@gmail.com', baseMonthlySalaryCents: 42000, bankName: 'ACLEDA Bank', bankAccountNumber: '016 290 853' },
];

// Fictional Khmer names
const KHMER_FIRST_NAMES = [
  'សុខ', 'ស្រី', 'សុខា', 'សុខម្យ', 'សុខវិសាល',
  'ចំណាយ', 'ចំណាយសុខ', 'ចំណាយស្រី', 'ចំណាយវិសាល',
  'វិសាល', 'វិសាលសុខ', 'វិសាលស្រី',
  'រតនៈ', 'រតនៈសុខ', 'រតនៈស្រី',
  'សុភាព', 'សុភាពសុខ', 'សុភាពស្រី',
  'សុខាន់', 'សុខាន់សុខ', 'សុខាន់ស្រី',
  'បូក', 'បូកសុខ', 'បូកស្រី',
  'លីន', 'លីនសុខ', 'លីនស្រី',
  'ស៊ី', 'ស៊ីសុខ', 'ស៊ីស្រី',
  'ហ៊ុន', 'ហ៊ុនសុខ', 'ហ៊ុនស្រី',
];

const KHMER_LAST_NAMES = [
  'ហ្វី', 'ហ្វីសុខ', 'ហ្វីស្រី',
  'លី', 'លីសុខ', 'លីស្រី',
  'សុខ', 'ស្រី', 'វិសាល',
  'ចំណាយ', 'រតនៈ', 'សុភាព',
];

const ENGLISH_FIRST_NAMES = [
  'Sokha', 'Srey', 'Sokha', 'Sokha', 'Sokha',
  'Chamnay', 'Chamnay', 'Chamnay', 'Chamnay',
  'Visal', 'Visal', 'Visal',
  'Rattana', 'Rattana', 'Rattana',
  'Sopheap', 'Sopheap', 'Sopheap',
  'Sokhan', 'Sokhan', 'Sokhan',
  'Bok', 'Bok', 'Bok',
  'Lin', 'Lin', 'Lin',
  'Si', 'Si', 'Si',
  'Hun', 'Hun', 'Hun',
];

const ENGLISH_LAST_NAMES = [
  'Heng', 'Ly', 'Sok', 'Cham', 'Visal',
  'Rattana', 'Sopheap', 'Hun', 'Kim', 'Chhay',
];

const GUARDIAN_NAMES = [
  'លោក សុខ ហ្វី', 'លោក ស្រី លី', 'លោក វិសាល សុខ',
  'លោក ចំណាយ ចំណាយ', 'លោក រតនៈ រតនៈ', 'លោក សុភាព សុភាព',
  'លោក បូក បូក', 'លោក លីន លីន', 'លោក ស៊ី ស៊ី',
  'លោក ហ៊ុន ហ៊ុន', 'លោក សុខាន់ សុខាន់',
];

const GUARDIAN_PHONES = [
  '012 345 678', '012 345 679', '012 345 680', '012 345 681', '012 345 682',
  '012 345 683', '012 345 684', '012 345 685', '012 345 686', '012 345 687',
  '012 345 688', '012 345 689', '012 345 690', '012 345 691', '012 345 692',
];

const EXPENSE_NOTES = [
  'ប្រាក់ខែខែនេះ', 'ជួលផ្ទះខែនេះ', 'ថ្លៃអគ្គិសនីនិងទឹក',
  'សម្ភារសិក្សាថ្មី', 'ការកែសម្រួលផ្ទះសិក្សា', 'ផ្សាយកម្មសម្រាប់ចុះឈ្មោះ',
  'ពិធីការបញ្ជាក់', 'ចំណាយផ្សេងៗ',
];

async function getParentStudentIds(schoolId) {
  const students = await Student.find({
    code: { $in: ['S0001', 'S0002'] },
  }).select('_id code classId').populate('classId', 'schoolId').lean();
  const studentsByCode = new Map(students.map(student => [student.code, student]));
  const student1 = studentsByCode.get('S0001');
  const student2 = studentsByCode.get('S0002');

  if (!student1 || !student2) {
    throw new Error('Seeded parent students S0001 and S0002 could not be found');
  }

  const expectedSchoolId = schoolId.toString();
  const belongsToSchool = [student1, student2].every(student =>
    student.classId?.schoolId?.toString() === expectedSchoolId
  );
  if (!belongsToSchool) {
    throw new Error("Parent demo students must belong to the teacher's school");
  }

  return [student1._id, student2._id];
}

async function upsertParentUser(schoolId, password, studentIds) {
  const passwordHash = await bcrypt.hash(password, 12);
  const parent = await User.findOneAndUpdate(
    { email: 'parent@demo.test' },
    {
      $set: {
        name: 'មាតាបិតាសិស្ស (Parent Demo)',
        email: 'parent@demo.test',
        passwordHash,
        role: 'parent',
        schoolId,
        studentIds,
        active: true,
        teacherClassId: null,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );

  const verifiedParent = await User.findByEmail(parent.email);
  const linkedStudentIds = (verifiedParent?.studentIds || []).map(id => id.toString());
  const expectedStudentIds = studentIds.map(id => id.toString());
  if (
    !verifiedParent
    || verifiedParent.role !== 'parent'
    || !verifiedParent.active
    || !expectedStudentIds.every(id => linkedStudentIds.includes(id))
    || !(await verifiedParent.comparePassword(password))
  ) {
    throw new Error('Parent demo account credentials or student links failed verification');
  }

  return parent;
}

async function upsertClassParentUsers(schoolId, classes, password = CLASS_PARENT_PASSWORD) {
  const passwordHash = await bcrypt.hash(password, 12);
  const parents = [];

  for (const classDoc of classes) {
    const className = classDoc.name || `${classDoc.gradeLevel}${classDoc.section}`;
    const classSlug = className.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!classSlug) {
      throw new Error(`Cannot create a parent demo account for class "${className}"`);
    }

    const student = await Student.findOne({ classId: classDoc._id, status: 'active' })
      .sort({ code: 1 })
      .select('_id guardianName guardianPhone nameEn')
      .lean();
    if (!student) {
      throw new Error(`No active student found in class ${className} for its parent demo account`);
    }

    const email = `parent.${classSlug}@salasmart.edu.kh`;
    const name = `${student.guardianName || 'មាតាបិតាសិស្ស'} (Parent of ${student.nameEn || className})`;
    const parent = await User.findOneAndUpdate(
      { email, schoolId },
      {
        $set: {
          name,
          email,
          phone: student.guardianPhone || '',
          passwordHash,
          role: 'parent',
          schoolId,
          studentIds: [student._id],
          active: true,
          teacherClassId: null,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );

    const verifiedParent = await User.findByEmail(email);
    if (
      !verifiedParent
      || verifiedParent.role !== 'parent'
      || !verifiedParent.active
      || !verifiedParent.studentIds.some(id => id.toString() === student._id.toString())
      || !(await verifiedParent.comparePassword(password))
    ) {
      throw new Error(`Parent demo account ${email} failed verification`);
    }
    parents.push(parent);
  }

  return parents;
}

async function seed() {
  console.log('🌱 Starting database seed...');

  // Safety check for production
  if (IS_PRODUCTION && process.env.FORCE_SEED !== 'true') {
    console.error('❌ Seed refused to run in production.');
    console.error('   Set FORCE_SEED=true to override (not recommended).');
    process.exit(1);
  }

  try {
    await connectDB();
    const schoolId = new mongoose.Types.ObjectId();

    // Clear existing data
    console.log('🧹 Clearing existing data...');
    await Promise.all([
      User.deleteMany({}),
      Class.deleteMany({}),
      Student.deleteMany({}),
      Invoice.deleteMany({}),
      Payment.deleteMany({}),
      Attendance.deleteMany({}),
      Expense.deleteMany({}),
      Counter.deleteMany({}),
    ]);

    // Reset counters
    await Counter.insertMany([
      { _id: 'studentCode', seq: 0 },
      { _id: 'invoiceNumber', seq: 0 },
      { _id: 'receiptNumber', seq: 0 },
    ]);

    // 1. Create demo users
    console.log('👥 Creating demo users...');
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
    const upsertDemoUser = (email, name, role, fields = {}) => User.findOneAndUpdate(
      { email },
      {
        $set: {
          name,
          email,
          schoolId,
          passwordHash,
          role,
          active: true,
          ...fields,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    await upsertDemoUser('owner@demo.test', 'ម្ចាស់ ឬនាយក', 'owner');
    await upsertDemoUser('admin@demo.test', 'ម្ចាស់ ឬនាយក', 'owner');
    const admin = await upsertDemoUser('staff@demo.test', 'រដ្ឋបាល ឬគណនេយ្យ', 'admin');

    // 2. Upsert 16 teachers and their assigned classes (1A-8B)
    console.log('🏫 Creating classes...');
    const classes = [];
    const teachers = [];
    const teacherPasswordHash = await bcrypt.hash(TEACHER_PASSWORD, 12);

    for (const teacherSeed of TEACHER_SEEDS) {
      const teacher = await User.findOneAndUpdate(
        { email: teacherSeed.email },
        {
          $set: {
            name: teacherSeed.name,
            email: teacherSeed.email,
            baseMonthlySalaryCents: teacherSeed.baseMonthlySalaryCents,
            bankName: teacherSeed.bankName,
            bankAccountNumber: teacherSeed.bankAccountNumber,
            schoolId,
            passwordHash: teacherPasswordHash,
            role: 'teacher',
            active: true,
            teacherClassId: null,
            studentIds: [],
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
      );
      teachers.push(teacher);

      const classDoc = await Class.findOneAndUpdate(
        { schoolId, gradeLevel: teacherSeed.gradeLevel, section: teacherSeed.section },
        {
          $set: {
            name: `${teacherSeed.gradeLevel}${teacherSeed.section}`,
            gradeLevel: teacherSeed.gradeLevel,
            section: teacherSeed.section,
            schoolId,
            teacherId: teacher._id,
            monthlyFeeCents: 4000,
            active: true,
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
      );

      await User.findByIdAndUpdate(teacher._id, { teacherClassId: classDoc._id });
      classes.push(classDoc);
    }

    // 3. Create 320 students (20 per class)
    console.log('👨‍🎓 Creating students...');
    let studentIndex = 0;

    for (const classDoc of classes) {
      for (let i = 0; i < 20; i++) {
        const firstNameIdx = studentIndex % KHMER_FIRST_NAMES.length;
        const lastNameIdx = studentIndex % KHMER_LAST_NAMES.length;

        const nameKh = `${KHMER_LAST_NAMES[lastNameIdx]} ${KHMER_FIRST_NAMES[firstNameIdx]}`;
        const nameEn = `${ENGLISH_LAST_NAMES[lastNameIdx % ENGLISH_LAST_NAMES.length]} ${ENGLISH_FIRST_NAMES[firstNameIdx]}`;
        const gender = studentIndex % 2 === 0 ? 'male' : 'female';

        // Random birth date between 2014-2019 (ages 7-12)
        const birthYear = 2014 + Math.floor(Math.random() * 6);
        const birthMonth = 1 + Math.floor(Math.random() * 12);
        const birthDay = 1 + Math.floor(Math.random() * 28);
        const dateOfBirth = new Date(birthYear, birthMonth - 1, birthDay);

        const guardianIdx = studentIndex % GUARDIAN_NAMES.length;
        const phoneIdx = studentIndex % GUARDIAN_PHONES.length;

        await Student.create({
          code: `S${String(studentIndex + 1).padStart(4, '0')}`,
          nameKh,
          nameEn,
          gender,
          dateOfBirth,
          classId: classDoc._id,
          guardianName: GUARDIAN_NAMES[guardianIdx],
          guardianPhone: GUARDIAN_PHONES[phoneIdx],
          status: 'active',
          enrollmentDate: new Date('2024-01-15'),
        });

        studentIndex++;
      }
    }

    // 4. Generate invoices for last 3 months
    console.log('📄 Generating invoices...');
    const phnomPenhNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' }));
    const months = [];
    for (let i = 2; i >= 0; i--) {
      const d = new Date(phnomPenhNow.getFullYear(), phnomPenhNow.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }

    for (const month of months) {
      const dueDate = new Date(month + '-15');
      dueDate.setMonth(dueDate.getMonth() + 1); // Due next month 15th

      // Random discounts for some students
      const discountMap = {};
      const allStudents = await Student.find({ status: 'active' }).lean();
      for (const student of allStudents) {
        if (Math.random() < 0.1) { // 10% get discount
          discountMap[student._id.toString()] = 500; // $5 discount
        }
      }

      await Invoice.generateForAllClasses(month, dueDate, discountMap);
    }

    // 5. Record payments (mixed statuses)
    console.log('💰 Recording payments...');
    const allInvoices = await Invoice.find().lean();

    for (const invoice of allInvoices) {
      const balance = invoice.amountCents - invoice.discountCents;
      const rand = Math.random();

      if (rand < 0.5) {
        // 50% fully paid
        await Payment.recordPayment({
          invoiceId: invoice._id,
          studentId: invoice.studentId,
          amountCents: balance,
          method: ['cash', 'bank', 'qr'][Math.floor(Math.random() * 3)],
          paidAt: new Date(invoice.dueDate.getTime() - Math.random() * 10 * 24 * 60 * 60 * 1000),
          receivedBy: admin._id,
          note: 'បង់បំពេញ',
        });
      } else if (rand < 0.7) {
        // 20% partially paid
        const partialAmount = Math.floor(balance * (0.3 + Math.random() * 0.5));
        await Payment.recordPayment({
          invoiceId: invoice._id,
          studentId: invoice.studentId,
          amountCents: partialAmount,
          method: ['cash', 'bank', 'qr'][Math.floor(Math.random() * 3)],
          paidAt: new Date(invoice.dueDate.getTime() - Math.random() * 10 * 24 * 60 * 60 * 1000),
          receivedBy: admin._id,
          note: 'បង់ចំនួនបន្ត',
        });
      }
      // 30% unpaid
    }

    const parentStudentIds = await getParentStudentIds(schoolId);
    const parentStudentPayment = await Payment.findOne({
      voided: false,
      studentId: { $in: parentStudentIds },
    }).select('_id').lean();
    if (!parentStudentPayment) {
      const parentInvoices = await Invoice.find({ studentId: { $in: parentStudentIds } }).lean();
      const invoice = parentInvoices.find(item =>
        item.amountCents - (item.discountCents || 0) - (item.paidCents || 0) > 0
      );
      if (!invoice) {
        throw new Error('No unpaid invoice found for parent demo students');
      }
      const balanceCents = invoice.amountCents - (invoice.discountCents || 0) - (invoice.paidCents || 0);
      await Payment.recordPayment({
        invoiceId: invoice._id,
        studentId: invoice.studentId,
        amountCents: balanceCents,
        method: 'cash',
        paidAt: new Date(),
        receivedBy: admin._id,
        note: 'បង់បំពេញ',
      });
    }

    await upsertParentUser(schoolId, SEED_PASSWORD, parentStudentIds);
    const classParents = await upsertClassParentUsers(schoolId, classes);

    // 6. Create attendance for last 2 weeks
    console.log('📅 Creating attendance...');
    const allStudents = await Student.find({ status: 'active' }).lean();
    const studentByClass = new Map();
    const teacherByClass = new Map(
      classes.map((classDoc, index) => [classDoc._id.toString(), teachers[index]._id])
    );

    for (const student of allStudents) {
      const classId = student.classId.toString();
      if (!studentByClass.has(classId)) {
        studentByClass.set(classId, []);
      }
      studentByClass.get(classId).push(student);
    }

    for (let i = 13; i >= 0; i--) {
      const date = new Date(phnomPenhNow);
      date.setDate(date.getDate() - i);
      // Keep today's sample attendance available even when seeding on a weekend.
      if (i !== 0 && (date.getDay() === 0 || date.getDay() === 6)) continue;

      const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

      for (const [classId, students] of studentByClass) {
        const records = students.map(student => {
          const rand = Math.random();
          let status = 'present';
          if (rand < 0.05) status = 'absent';
          else if (rand < 0.15) status = 'excused';

          return {
            studentId: student._id,
            classId,
            date: dateStr,
            status,
          };
        });

        await Attendance.saveAttendance(records, teacherByClass.get(classId) || teachers[0]._id, schoolId);
      }
    }

    // 7. Create sample expenses
    console.log('💸 Creating expenses...');
    const categories = ['salary', 'rent', 'utilities', 'materials', 'maintenance', 'marketing', 'tax', 'other'];

    for (let i = 0; i < 30; i++) {
      const date = new Date(phnomPenhNow);
      date.setDate(date.getDate() - Math.floor(Math.random() * 90));

      await Expense.create({
        category: categories[Math.floor(Math.random() * categories.length)],
        amountCents: Math.floor(Math.random() * 50000) + 5000, // $50-$500
        date,
        note: EXPENSE_NOTES[Math.floor(Math.random() * EXPENSE_NOTES.length)],
        createdBy: admin._id,
      });
    }

    await exportParentsDirectory({ closeConnection: false });

    console.log('✅ Seed completed successfully!');
    console.log('');
    console.log('📋 Demo Accounts:');
    console.log('   Owner / Principal: owner@demo.test / ' + SEED_PASSWORD);
    console.log('   Owner alias: admin@demo.test / ' + SEED_PASSWORD);
    console.log('   Admin / Accountant: staff@demo.test / ' + SEED_PASSWORD);
    console.log('   Parent: parent@demo.test / ' + SEED_PASSWORD);
    console.log(`   Class parents: ${classParents.length} accounts / ${CLASS_PARENT_PASSWORD}`);
    for (const classDoc of classes) {
      const className = classDoc.name || `${classDoc.gradeLevel}${classDoc.section}`;
      const classSlug = className.toLowerCase().replace(/[^a-z0-9]/g, '');
      console.log(`      parent.${classSlug}@salasmart.edu.kh (${className})`);
    }
    console.log(`   Teachers: ${TEACHER_SEEDS.length} accounts / ${TEACHER_PASSWORD}`);
    for (const teacher of TEACHER_SEEDS) {
      console.log(`      ${teacher.name}: ${teacher.email}`);
    }
    console.log('');
    console.log('📊 Data Created:');
    console.log(`   ${classes.length} classes (1A-8B)`);
    console.log(`   ${studentIndex} students`);
    console.log(`   ${months.length} months of invoices`);
    console.log(`   Attendance for 2 weeks`);
    console.log(`   30 sample expenses`);

  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
    process.exit(0);
  }
}

async function seedParentDemoAccount() {
  try {
    if (IS_PRODUCTION && process.env.FORCE_SEED !== 'true') {
      throw new Error('Parent demo seed refused in production; set FORCE_SEED=true to override');
    }

    await connectDB();
    const owner = await User.findOne({ email: 'owner@demo.test' }).select('schoolId').lean();
    if (!owner?.schoolId) {
      throw new Error('Seeded owner account owner@demo.test was not found');
    }

    const studentIds = await getParentStudentIds(owner.schoolId);
    await upsertParentUser(owner.schoolId, SEED_PASSWORD, studentIds);
    const classes = await Class.find({ schoolId: owner.schoolId, active: true })
      .sort({ gradeLevel: 1, section: 1 });
    const classParents = await upsertClassParentUsers(owner.schoolId, classes);

    console.log('✅ Parent demo account upserted successfully.');
    console.log(`   Parent: parent@demo.test / ${SEED_PASSWORD}`);
    console.log(`   Class parents: ${classParents.length} accounts / ${CLASS_PARENT_PASSWORD}`);
    for (const classDoc of classes) {
      const className = classDoc.name || `${classDoc.gradeLevel}${classDoc.section}`;
      const classSlug = className.toLowerCase().replace(/[^a-z0-9]/g, '');
      console.log(`      parent.${classSlug}@salasmart.edu.kh (${className})`);
    }
  } catch (error) {
    console.error('❌ Parent demo seed failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
}

// Run if called directly
if (require.main === module) {
  if (process.argv.includes('--parent-only')) {
    seedParentDemoAccount();
  } else {
    seed();
  }
}

module.exports = { seed, seedParentDemoAccount };