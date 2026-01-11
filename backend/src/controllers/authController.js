const User = require('../models/User');
const { generateToken, generateRefreshToken } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const logger = require('../utils/logger');
const constants = require('../utils/constants');

/**
 * @desc    Register a new user
 * @route   POST /api/auth/register
 * @access  Public
 */
const register = asyncHandler(async (req, res) => {
  const { email, password, name, phone, role, studentId, enrolledRoute } = req.body;

  // Check if user already exists
  const userExists = await User.findOne({ email });
  if (userExists) {
    return res.status(400).json({
      success: false,
      error: 'User already exists'
    });
  }

  // Create user
  const user = await User.create({
    email,
    password,
    name,
    phone,
    role: role || constants.ROLES.STUDENT,
    studentId,
    enrolledRoute
  });

  // Generate tokens
  const token = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  // Update last login
  user.lastLogin = new Date();
  await user.save();

  logger.info(`New user registered: ${user.email} (${user.role})`, {
    userId: user._id
  });

  res.status(201).json({
    success: true,
    data: {
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        role: user.role,
        studentId: user.studentId,
        enrolledRoute: user.enrolledRoute,
        morningStop: user.morningStop,
        eveningStop: user.eveningStop,
        walkingTime: user.walkingTime,
        notificationPreferences: user.notificationPreferences,
        createdAt: user.createdAt
      },
      token,
      refreshToken
    }
  });
});

/**
 * @desc    Login user
 * @route   POST /api/auth/login
 * @access  Public
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  // Find user by email
  const user = await User.findOne({ email });
  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Invalid credentials'
    });
  }

  // Check if account is active
  if (!user.isActive) {
    return res.status(403).json({
      success: false,
      error: 'Account is deactivated. Please contact administrator.'
    });
  }

  // Check password
  const isPasswordValid = await user.comparePassword(password);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      error: 'Invalid credentials'
    });
  }

  // Generate tokens
  const token = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  // Update last login
  user.lastLogin = new Date();
  await user.save();

  logger.info(`User logged in: ${user.email}`, {
    userId: user._id,
    role: user.role
  });

  res.json({
    success: true,
    data: {
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        role: user.role,
        studentId: user.studentId,
        enrolledRoute: user.enrolledRoute,
        morningStop: user.morningStop,
        eveningStop: user.eveningStop,
        walkingTime: user.walkingTime,
        notificationPreferences: user.notificationPreferences
      },
      token,
      refreshToken
    }
  });
});

/**
 * @desc    Get current user profile
 * @route   GET /api/auth/me
 * @access  Private
 */
const getMe = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('-password')
    .populate('enrolledRoute morningStop eveningStop');

  res.json({
    success: true,
    data: { user }
  });
});

/**
 * @desc    Update user profile
 * @route   PUT /api/auth/me
 * @access  Private
 */
const updateProfile = asyncHandler(async (req, res) => {
  const { name, phone, walkingTime, notificationPreferences, morningStop, eveningStop } = req.body;
  
  const updateData = {};
  
  if (name) updateData.name = name;
  if (phone) updateData.phone = phone;
  if (walkingTime !== undefined) updateData.walkingTime = walkingTime;
  if (morningStop) updateData.morningStop = morningStop;
  if (eveningStop) updateData.eveningStop = eveningStop;
  
  if (notificationPreferences) {
    updateData.notificationPreferences = {
      ...req.user.notificationPreferences,
      ...notificationPreferences
    };
  }

  const user = await User.findByIdAndUpdate(
    req.user._id,
    updateData,
    { new: true, runValidators: true }
  ).select('-password');

  logger.info(`User profile updated: ${user.email}`, {
    userId: user._id
  });

  res.json({
    success: true,
    data: { user }
  });
});

/**
 * @desc    Update FCM token for push notifications
 * @route   POST /api/auth/fcm-token
 * @access  Private
 */
const updateFcmToken = asyncHandler(async (req, res) => {
  const { token, device } = req.body;
  
  if (!token) {
    return res.status(400).json({
      success: false,
      error: 'FCM token is required'
    });
  }

  const user = req.user;
  
  // Check if token already exists
  const tokenExists = user.fcmTokens.some(t => t.token === token);
  
  if (!tokenExists) {
    // Limit to 5 devices per user
    if (user.fcmTokens.length >= 5) {
      user.fcmTokens.shift(); // Remove oldest
    }
    
    user.fcmTokens.push({
      token,
      device: device || 'Unknown',
      createdAt: new Date()
    });
    
    await user.save();
    
    logger.info(`FCM token updated for user: ${user.email}`, {
      userId: user._id,
      device
    });
  }

  res.json({
    success: true,
    message: 'FCM token updated successfully'
  });
});

/**
 * @desc    Refresh access token
 * @route   POST /api/auth/refresh-token
 * @access  Public
 */
const refreshToken = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  
  if (!refreshToken) {
    return res.status(400).json({
      success: false,
      error: 'Refresh token is required'
    });
  }

  try {
    // Verify refresh token
    const decoded = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);
    
    // Find user
    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'User not found'
      });
    }

    // Generate new tokens
    const newToken = generateToken(user);
    const newRefreshToken = generateRefreshToken(user);

    res.json({
      success: true,
      data: {
        token: newToken,
        refreshToken: newRefreshToken
      }
    });
  } catch (error) {
    logger.error('Token refresh error:', error);
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        error: 'Invalid refresh token'
      });
    }
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'Refresh token expired'
      });
    }
    
    res.status(500).json({
      success: false,
      error: 'Failed to refresh token'
    });
  }
});

/**
 * @desc    Logout user (client should delete token)
 * @route   POST /api/auth/logout
 * @access  Private
 */
const logout = asyncHandler(async (req, res) => {
  const { fcmToken } = req.body;
  
  if (fcmToken && req.user) {
    // Remove specific FCM token
    req.user.fcmTokens = req.user.fcmTokens.filter(t => t.token !== fcmToken);
    await req.user.save();
    
    logger.info(`User logged out and FCM token removed: ${req.user.email}`, {
      userId: req.user._id
    });
  }

  res.json({
    success: true,
    message: 'Logged out successfully'
  });
});

/**
 * @desc    Change password
 * @route   PUT /api/auth/change-password
 * @access  Private
 */
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  
  // Validate request
  if (!currentPassword || !newPassword) {
    return res.status(400).json({
      success: false,
      error: 'Current password and new password are required'
    });
  }
  
  if (newPassword.length < 6) {
    return res.status(400).json({
      success: false,
      error: 'New password must be at least 6 characters long'
    });
  }

  const user = req.user;
  
  // Verify current password
  const isPasswordValid = await user.comparePassword(currentPassword);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      error: 'Current password is incorrect'
    });
  }
  
  // Update password
  user.password = newPassword;
  await user.save();
  
  logger.info(`Password changed for user: ${user.email}`, {
    userId: user._id
  });

  res.json({
    success: true,
    message: 'Password changed successfully'
  });
});

module.exports = {
  register,
  login,
  getMe,
  updateProfile,
  updateFcmToken,
  refreshToken,
  logout,
  changePassword
};