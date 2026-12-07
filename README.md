# Sala Smart - School Management System

A web application for private primary schools in Cambodia (Grades 1-6) to manage students, fees, attendance, and expenses.

## Tech Stack

- **Frontend:** Plain HTML, CSS, JavaScript (ES Modules) - no build step
- **Backend:** Node.js (LTS) + Express
- **Database:** MongoDB Atlas with Mongoose
- **Auth:** JWT in httpOnly cookies, bcryptjs for passwords
- **Deploy:** Render (free web service)

## Project Structure

```
sala-smart/
├── server/
│   ├── server.js          # Express app entry point
│   ├── db.js              # MongoDB connection
│   ├── models/            # Mongoose models
│   ├── routes/            # API routes
│   ├── middleware/        # Auth, roles, error handling
│   ├── utils/             # Helpers (money, dates, sequences)
│   └── seed.js            # Demo data seeder
├── public/
│   ├── index.html         # Login page
│   ├── app.html           # Main app (hash routing)
│   ├── css/styles.css     # All styles
│   ├── js/
│   │   ├── api.js         # API client
│   │   ├── router.js      # Hash router
│   │   ├── lang.js        # Khmer translations
│   │   ├── app.js         # Main app controller
│   │   ├── auth.js        # Login logic
│   │   ├── components/    # Reusable UI components
│   │   └── pages/         # Page modules
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 20+ (LTS)
- MongoDB Atlas account (free tier)
- Git

### Local Development

1. **Clone and install dependencies**
   ```bash
   cd sala-smart
   npm install
   ```

2. **Set up environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your MongoDB URI and JWT secret
   ```

3. **Start development server**
   ```bash
   npm run dev
   ```

4. **Open http://localhost:3000**

5. **Seed demo data (optional)**
   ```bash
   npm run seed
   ```

### Demo Accounts (after seeding)

| Role | Email | Password |
|------|-------|----------|
| Owner | owner@demo.test | demo123 |
| Admin | admin@demo.test | demo123 |
| Teacher (1A) | sok.channa.salasmart@gmail.com | teacher123 |

Seeding creates 16 teacher accounts assigned to classes 1A–8B; all use the password `teacher123`.

### Export parent directory

With `MONGODB_URI` configured, run `node scripts/export-parents.js` to query parent accounts and write `parents-directory.csv` and `PARENTS_LIST.md` to the project root. The directory includes linked student names/codes and class names, but never includes passwords. These generated files are excluded from Git because they contain personal information.

## Deployment to Render

### 1. Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/sala-smart.git
git push -u origin main
```

### 2. Create MongoDB Atlas Cluster

1. Go to [MongoDB Atlas](https://cloud.mongodb.com)
2. Create a free M0 cluster
3. Create a database user with read/write access
4. Set Network Access to "Allow access from anywhere" (0.0.0.0/0) for Render
5. Get the connection string: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/sala-smart`

### 3. Create Render Web Service

1. Go to [Render Dashboard](https://dashboard.render.com)
2. Click "New" → "Web Service"
3. Connect your GitHub repo
4. Configure:
   - **Name:** `sala-smart`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment:** Node
   - **Plan:** Free

5. Add Environment Variables:
   ```
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/sala-smart?retryWrites=true&w=majority
   JWT_SECRET=your-super-secret-random-string-min-32-chars
   SEED_PASSWORD=demo123
   NODE_ENV=production
   COOKIE_SECURE=true
   COOKIE_SAME_SITE=none
   ```

### Optional parent payment receipt integrations

Parent payment requests store the receipt image with the payment request, run Gemini receipt checks when configured, and otherwise mark the receipt for manual review. Configure these variables to enable integrations:

```
GEMINI_API_KEY=your-gemini-api-key
TELEGRAM_BOT_TOKEN=your-telegram-bot-token
TELEGRAM_CHAT_ID=your-private-owner-chat-id
```

If `TELEGRAM_CHAT_ID` is omitted, set `TELEGRAM_OWNER_ID` to the owner's Telegram user ID and have that owner send `/start` to the bot. Telegram notifications are best-effort; school confirmation remains a separate manual action.

6. **Health Check Path:** `/api/health`

7. Click "Create Web Service"

### 4. Seed Production Database

Once deployed, run the seed script:
```bash
# In Render shell (from dashboard) or locally with production .env
npm run seed
```

**Note:** The seed script will refuse to run in production unless you explicitly confirm.

### 5. Test Deployment

Visit your Render URL: `https://sala-smart.onrender.com`

- Login with demo accounts
- Verify all features work
- Check health endpoint: `https://sala-smart.onrender.com/api/health`

## Features

### Dashboard
- Key metrics: active students, billed/collected/unpaid, expenses, net income
- Collection progress bar and on-time payment rate
- Income/expense chart (last 6 months)
- Top 10 overdue students with guardian phone

### Classes
- Manage classes (Grade 1-6, sections A/B)
- Assign homeroom teachers
- Set monthly fees

### Students
- List with search, class filter, pagination
- Add/edit students with Khmer/English names
- Guardian contact info
- Mark as left (soft delete)
- Profile with invoices, payments, attendance

### Fees & Payments
- Generate monthly invoices per class or all
- Optional per-student discounts
- Filter by month, class, status
- Record full/partial payments (Cash, Bank, QR)
- Printable receipts with sequential numbers
- Void payments (owner only)

### Extra Classes
- Owners, admins, and accounting staff can manage classes; teachers can view their assigned classes
- Create recurring classes with a teacher, schedule, monthly rate, and term duration
- Enroll students individually or by selecting students from existing school classes
- Project monthly and term revenue from active enrollments
- Generate idempotent monthly fee charges that parents can pay by submitting KHQR receipts
- Review extra-class fees and revenue in Tuition & Fees and Tuition Income reports

### Attendance
- Daily attendance by class
- Three statuses: Present, Permission, Absent
- "All present" shortcut
- Monthly attendance reports

### Expenses
- Categories: salary, rent, utilities, supplies, materials (legacy), maintenance, marketing, tax, other
- Monthly totals and category breakdowns
- The payroll screen records teacher/staff salary payments and non-salary school expenses; salary payouts are synchronized with expenses and monthly/yearly spending summaries.

### Users (Owner only)
- Create accounts with roles
- Reset passwords
- Deactivate/reactivate users

## Permissions

| Feature | Owner | Admin | Teacher |
|---------|-------|-------|---------|
| Dashboard | Full | Full | Own class |
| Users | Manage | No | No |
| Classes | Manage | View | View own |
| Students | Manage | Manage | View own class |
| Fees | Manage | Manage | No |
| Extra Classes | Manage | Manage | View assigned |
| Void payment | Yes | No | No |
| Attendance | All | All | Own class |
| Expenses | Manage | Manage | No |

## Business Rules

- Currency: USD, stored as integer cents
- Timezone: Asia/Phnom_Penh
- One invoice per student per month (unique index)
- Payments never deleted, only voided by owner
- One attendance record per student per date

## API Endpoints

```
POST /api/auth/login          POST /api/auth/logout       GET /api/auth/me
PUT /api/auth/profile         PUT /api/auth/password
GET/POST /api/users           PATCH /api/users/:id
GET /api/salary/summary       GET /api/salary/payments
GET /api/salary/report-expenses?month=YYYY-MM
GET /api/salary               GET /api/salary/staff         POST /api/salary
POST /api/salary/bulk
GET/POST /api/classes         PATCH /api/classes/:id
GET/POST /api/students        GET/PATCH /api/students/:id
GET/POST /api/extra-classes   PUT /api/extra-classes/:id
POST /api/extra-classes/:id/enroll   DELETE /api/extra-classes/:id/enroll/:studentId
POST /api/extra-classes/:id/generate-fees
GET /api/invoices             POST /api/invoices/generate PATCH /api/invoices/:id
POST /api/invoices/:id/payments
GET /api/payments/:id         POST /api/payments/:id/void
GET/PUT /api/attendance       GET /api/attendance/report
GET/POST /api/expenses        PATCH/DELETE /api/expenses/:id
GET /api/dashboard/summary    GET /api/health
```

## Common Issues

### MongoDB Connection Fails
- Check MONGODB_URI in environment variables
- Verify IP whitelist in Atlas (0.0.0.0/0 for Render)
- Ensure database user has correct permissions

### Cookies Not Working on Render
- Set `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none` in production
- Render uses HTTPS automatically

### Seed Script Refuses to Run
- Set `FORCE_SEED=true` environment variable to override production check
- Or run locally with production .env

### Health Check Fails
- Ensure `/api/health` returns 200 OK
- Check server logs for MongoDB connection errors

## License

MIT License - Built for educational purposes