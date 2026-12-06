require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { connectDB } = require('../server/db');
const User = require('../server/models/User');

const ROOT = path.resolve(__dirname, '..');

function escapeCsv(value) {
  const rawText = String(value ?? '');
  const text = /^[\t\r ]*[=+\-@]/.test(rawText) ? `'${rawText}` : rawText;
  return `"${text.replace(/"/g, '""')}"`;
}

function escapeMarkdown(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function childLabel(student) {
  if (!student) return '';
  const name = [student.nameKh, student.nameEn].filter(Boolean).join(' / ');
  return [student.code, name].filter(Boolean).join(' ');
}

function classLabel(student) {
  const classDoc = student?.classId;
  return classDoc?.name || (classDoc?.gradeLevel && classDoc?.section
    ? `${classDoc.gradeLevel}${classDoc.section}`
    : '');
}

function toDirectoryRow(parent, index) {
  const students = parent.studentIds || [];
  const childOne = childLabel(students[0]);
  const remainingChildren = students.slice(1).map(childLabel).filter(Boolean);
  const childTwo = remainingChildren.join('; ');
  const classes = [...new Set(students.map(classLabel).filter(Boolean))].join(', ');

  return {
    number: index + 1,
    name: parent.name,
    email: parent.email,
    childOne,
    childTwo,
    className: classes,
  };
}

async function exportParentsDirectory({ closeConnection = true } = {}) {
  try {
    await connectDB();
    const parents = await User.find({ role: 'parent' })
      .select('name email studentIds')
      .populate({
        path: 'studentIds',
        select: 'code nameKh nameEn classId',
        populate: { path: 'classId', select: 'name gradeLevel section' },
      })
      .sort({ email: 1, name: 1 })
      .lean();
    const rows = parents.map(toDirectoryRow);
    const headers = ['No', 'Parent Name', 'Parent Gmail', 'Child 1 (Code & Name)', 'Child 2 (Code & Name)', 'Class'];
    const csv = [
      headers.map(escapeCsv).join(','),
      ...rows.map(row => [
        row.number,
        row.name,
        row.email,
        row.childOne,
        row.childTwo,
        row.className,
      ].map(escapeCsv).join(',')),
    ].join('\r\n');
    const markdown = [
      '# Parent & Student Directory',
      '',
      `Generated from the database. Parent accounts found: ${rows.length}.`,
      '',
      '| No | Parent Name | Parent Gmail | Child 1 (Code & Name) | Child 2 (Code & Name) | Class |',
      '| ---: | --- | --- | --- | --- | --- |',
      ...rows.map(row => `| ${row.number} | ${escapeMarkdown(row.name)} | ${escapeMarkdown(row.email)} | ${escapeMarkdown(row.childOne)} | ${escapeMarkdown(row.childTwo)} | ${escapeMarkdown(row.className)} |`),
      '',
      'For account security, this directory does not contain passwords. Use the authorized password reset flow to set or change credentials.',
      '',
    ].join('\n');

    fs.writeFileSync(path.join(ROOT, 'parents-directory.csv'), `\uFEFF${csv}`, 'utf8');
    fs.writeFileSync(path.join(ROOT, 'PARENTS_LIST.md'), markdown, 'utf8');

    console.log(`Parent directory (${rows.length} accounts; passwords excluded):`);
    console.log(headers.join(' | '));
    for (const row of rows) {
      console.log([
        row.number,
        row.name,
        row.email,
        row.childOne,
        row.childTwo,
        row.className,
      ].join(' | '));
    }
    console.log('Wrote parents-directory.csv and PARENTS_LIST.md');
    return rows.length;
  } finally {
    if (closeConnection) await require('mongoose').connection.close();
  }
}

if (require.main === module) {
  exportParentsDirectory().catch(error => {
    console.error('Parent directory export failed:', error);
    process.exitCode = 1;
  });
}

module.exports = { exportParentsDirectory };
