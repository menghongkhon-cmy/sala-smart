require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../server/models/User');
const Student = require('../server/models/Student');
const Class = require('../server/models/Class');

const ROOT = path.resolve(__dirname, '..');
const PARENT_PASSWORD = 'parent123';
const DEMO_PASSWORD = 'demo123';

function escapeMarkdown(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function studentLabel(student) {
  const name = [student.nameKh, student.nameEn].filter(Boolean).join(' / ');
  return `${student.code}${name ? ` - ${name}` : ''}`;
}

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGO_URI (or MONGODB_URI) environment variable is not set');
  }

  await mongoose.connect(uri);

  try {
    const activeClass = await Class.findOne({ active: true, schoolId: { $ne: null } })
      .sort({ gradeLevel: 1, section: 1 })
      .lean();
    if (!activeClass?.schoolId) {
      throw new Error('No active School could be found from active classes');
    }

    const schoolId = activeClass.schoolId;
    const classIds = await Class.find({ schoolId, active: true }).distinct('_id');
    const students = await Student.find({
      classId: { $in: classIds },
      status: 'active',
    })
      .sort({ code: 1 })
      .select('_id code nameKh nameEn')
      .lean();

    if (students.length < 240) {
      throw new Error(`Need at least 240 active students for 120 parent pairs; found ${students.length}`);
    }

    const selectedStudents = students.slice(0, 240);
    const parentRows = [];

    for (let index = 0; index < 120; index += 1) {
      const pairIndex = index * 2;
      const linkedStudents = selectedStudents.slice(pairIndex, pairIndex + 2);
      const number = String(index + 1).padStart(3, '0');
      const email = `sok.vanna.p${number}@gmail.com`;
      const name = `Parent ${number}`;
      const passwordHash = await bcrypt.hash(PARENT_PASSWORD, 12);

      await User.findOneAndUpdate(
        { email },
        {
          $set: {
            name,
            email,
            schoolId,
            passwordHash,
            role: 'parent',
            active: true,
            studentIds: linkedStudents.map(student => student._id),
            teacherClassId: null,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
      );

      parentRows.push({
        number: index + 1,
        name,
        email,
        password: PARENT_PASSWORD,
        linkedStudents,
      });
    }

    const demoPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
    await User.findOneAndUpdate(
      { email: 'parent@demo.test' },
      {
        $set: {
          name: 'Demo Parent',
          email: 'parent@demo.test',
          schoolId,
          passwordHash: demoPasswordHash,
          role: 'parent',
          active: true,
          studentIds: selectedStudents.slice(0, 2).map(student => student._id),
          teacherClassId: null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );

    const firstParent = await User.findByEmail('sok.vanna.p001@gmail.com');
    if (
      !firstParent
      || !firstParent.active
      || firstParent.role !== 'parent'
      || !(await firstParent.comparePassword(PARENT_PASSWORD))
    ) {
      throw new Error('LOGIN CHECK FAILED: sok.vanna.p001@gmail.com / parent123');
    }
    console.log('LOGIN CHECK PASSED: sok.vanna.p001@gmail.com / parent123');

    const markdown = [
      '# Parents List',
      '',
      '| No | Name | Gmail | Password | Linked Students |',
      '| ---: | --- | --- | --- | --- |',
      ...parentRows.map(row =>
        `| ${row.number} | ${escapeMarkdown(row.name)} | ${escapeMarkdown(row.email)} | ${escapeMarkdown(row.password)} | ${escapeMarkdown(row.linkedStudents.map(studentLabel).join('<br>'))} |`
      ),
      '',
    ].join('\n');

    fs.writeFileSync(path.join(ROOT, 'PARENTS_LIST.md'), markdown, 'utf8');
    console.log(`Created/updated ${parentRows.length} parent accounts and parent@demo.test`);
    console.log(`Wrote ${path.join(ROOT, 'PARENTS_LIST.md')}`);
  } finally {
    await mongoose.connection.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
