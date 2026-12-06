const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { generateToken, auth: authMiddleware } = require('../middleware/auth');

const PROFILE_BANK_ROLES = new Set(['teacher', 'admin', 'owner']);
const MAX_AVATAR_BYTES = 1024 * 1024;
const MAX_AVATAR_URL_LENGTH = 1400000;

function publicUser(user) {
  return {
    _id: user._id,
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    avatarUrl: user.avatarUrl || '',
    ...(PROFILE_BANK_ROLES.has(user.role) ? {
      bankName: user.bankName || '',
      bankAccountNumber: user.bankAccountNumber || '',
    } : {}),
    teacherClassId: user.teacherClassId,
    studentIds: user.studentIds,
    schoolId: user.schoolId,
  };
}

function getAvatarUrlError(avatarUrl) {
  if (!avatarUrl) return null;
  if (avatarUrl.length > MAX_AVATAR_URL_LENGTH) return 'Avatar image must be 1 MB or smaller';

  if (/^data:/i.test(avatarUrl)) {
    const match = avatarUrl.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i);
    if (!match) return 'Avatar must be a JPEG, PNG, or WebP data URL';

    const imageBytes = Buffer.from(match[1], 'base64');
    if (imageBytes.length > MAX_AVATAR_BYTES) return 'Avatar image must be 1 MB or smaller';
    if (!imageBytes.length || imageBytes.toString('base64') !== match[1]) {
      return 'Avatar data URL is invalid';
    }
    return null;
  }

  if (avatarUrl.length > 2048) return 'Avatar URL is too long';
  try {
    const url = new URL(avatarUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return 'Avatar URL must use HTTP or HTTPS';
  } catch {
    return 'Avatar URL is invalid';
  }
  return null;
}

function validateProfileString(value, field, maxLength, { required = false } = {}) {
  if (typeof value !== 'string') return `${field} must be a string`;
  const normalized = value.trim();
  if (required && !normalized) return `${field} is required`;
  if (normalized.length > maxLength) return `${field} must be ${maxLength} characters or fewer`;
  return null;
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.COOKIE_SAME_SITE || 'strict',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
};

/**
 * POST /api/auth/login
 * Login with email and password
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (!user.active) {
      return res.status(401).json({ error: 'Account is deactivated' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = generateToken(user);

    res.cookie('token', token, COOKIE_OPTIONS);

    res.json({ user: publicUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

/**
 * PUT /api/auth/profile
 * Update the authenticated user's own profile.
 */
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const body = req.body || {};
    const updates = {};

    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      const error = validateProfileString(body.name, 'Name', 100, { required: true });
      if (error) return res.status(400).json({ error });
      updates.name = body.name.trim();
    }

    if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
      const error = validateProfileString(body.phone, 'Phone', 20);
      if (error) return res.status(400).json({ error });
      updates.phone = body.phone.trim();
    }

    if (Object.prototype.hasOwnProperty.call(body, 'avatarUrl')) {
      if (typeof body.avatarUrl !== 'string') {
        return res.status(400).json({ error: 'Avatar URL must be a string' });
      }
      updates.avatarUrl = body.avatarUrl.trim();
      const error = getAvatarUrlError(updates.avatarUrl);
      if (error) return res.status(400).json({ error });
    }

    const hasBankFields = ['bankName', 'bankAccountNumber']
      .some(field => Object.prototype.hasOwnProperty.call(body, field));
    if (hasBankFields && !PROFILE_BANK_ROLES.has(req.user.role)) {
      return res.status(403).json({ error: 'Bank details cannot be updated for this account' });
    }

    if (PROFILE_BANK_ROLES.has(req.user.role)) {
      for (const [field, maxLength, label] of [
        ['bankName', 100, 'Bank name'],
        ['bankAccountNumber', 40, 'Bank account number'],
      ]) {
        if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
        const error = validateProfileString(body[field], label, maxLength);
        if (error) return res.status(400).json({ error });
        updates[field] = body[field].trim();
      }
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: 'No profile fields were provided' });
    }

    Object.assign(req.user, updates);
    await req.user.save();
    res.json({ user: publicUser(req.user) });
  } catch (error) {
    console.error('Update profile error:', error);
    if (error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

/**
 * PUT /api/auth/password
 * Change the authenticated user's password.
 */
router.put('/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ error: 'Current password is required' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const passwordMatches = await bcrypt.compare(currentPassword, req.user.passwordHash);
    if (!passwordMatches) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    req.user.passwordHash = await bcrypt.hash(newPassword, 12);
    await req.user.save();
    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Update password error:', error);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

/**
 * POST /api/auth/logout
 * Logout and clear cookie
 */
router.post('/logout', (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.COOKIE_SAME_SITE || 'strict',
  });
  res.json({ message: 'Logged out successfully' });
});

/**
 * GET /api/auth/me
 * Get current authenticated user
 */
router.get('/me', async (req, res) => {
  try {
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const jwt = require('jsonwebtoken');
    const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
    const decoded = jwt.verify(token, JWT_SECRET);

    const user = await User.findById(decoded.id);
    if (!user || !user.active) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    res.json({ user: publicUser(user) });
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    console.error('Me error:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

module.exports = router;