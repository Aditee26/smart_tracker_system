const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { auth, authorize } = require('../middleware/auth');
const { 
  registerValidation, 
  loginValidation,
  validate 
} = require('../middleware/validate');

// Public routes
router.post('/register', registerValidation, authController.register);
router.post('/login', loginValidation, authController.login);
router.post('/refresh-token', authController.refreshToken);

// Protected routes
router.get('/me', auth, authController.getMe);
router.put('/me', auth, authController.updateProfile);
router.post('/fcm-token', auth, authController.updateFcmToken);
router.post('/logout', auth, authController.logout);
router.put('/change-password', auth, authController.changePassword);

module.exports = router;