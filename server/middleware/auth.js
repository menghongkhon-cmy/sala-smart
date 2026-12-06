const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';

/**
 * Generate JWT token for user
 */
function generateToken(user) {
  return jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * Verify JWT token
 */
function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

/**
 * Authentication middleware - attaches user to request
 */
async function auth(req, res, next) {
  try {
    const token = req.cookies?.token;

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const decoded = verifyToken(token);
    const user = await User.findById(decoded.id).select('+passwordHash');

    if (!user || !user.active) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid token' });
    }
    console.error('Auth error:', error);
    return res.status(500).json({ error: 'Authentication error' });
  }
}

/**
 * Optional authentication - doesn't fail if no token
 */
async function optionalAuth(req, res, next) {
  try {
    const token = req.cookies?.token;
    if (token) {
      const decoded = verifyToken(token);
      const user = await User.findById(decoded.id);
      if (user && user.active) {
        req.user = user;
      }
    }
    next();
  } catch (error) {
    // Ignore errors, continue without user
    next();
  }
}

/**
 * Role-based authorization middleware
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

/**
 * Owner only middleware
 */
const requireOwner = requireRole('owner');

/**
 * Admin or owner middleware
 */
const requireAdmin = requireRole('owner', 'admin');

/**
 * Class management and teacher lookup for school administrators
 */
const requireClassManager = requireRole('owner', 'admin', 'accountant');

/**
 * Parent portal access
 */
const requireParent = requireRole('parent');

/**
 * Teacher or above middleware
 */
const requireTeacher = requireRole('owner', 'admin', 'teacher');

module.exports = {
  generateToken,
  verifyToken,
  auth,
  optionalAuth,
  requireRole,
  requireOwner,
  requireAdmin,
  requireClassManager,
  requireParent,
  requireTeacher,
};