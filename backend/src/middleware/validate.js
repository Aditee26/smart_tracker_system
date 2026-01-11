const { body, param, query, validationResult } = require('express-validator');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Stop = require('../models/Stop');

/**
 * Validate request and return errors if any
 */
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }
  
  const extractedErrors = [];
  errors.array().map(err => extractedErrors.push({
    field: err.param,
    message: err.msg
  }));

  return res.status(422).json({
    success: false,
    errors: extractedErrors
  });
};

/**
 * Validation rules for user registration
 */
const registerValidation = [
  body('email')
    .isEmail().normalizeEmail().withMessage('Please provide a valid email')
    .custom(async (email) => {
      const user = await User.findOne({ email });
      if (user) {
        throw new Error('Email already exists');
      }
      return true;
    }),
  
  body('password')
    .isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
    .matches(/\d/).withMessage('Password must contain a number'),
  
  body('name')
    .trim()
    .isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
  
  body('phone')
    .isMobilePhone().withMessage('Please provide a valid phone number'),
  
  body('role')
    .optional()
    .isIn(['student', 'driver', 'admin']).withMessage('Invalid role'),
  
  body('studentId')
    .optional()
    .isString().withMessage('Student ID must be a string'),
  
  validate
];

/**
 * Validation rules for user login
 */
const loginValidation = [
  body('email')
    .isEmail().normalizeEmail().withMessage('Please provide a valid email'),
  
  body('password')
    .notEmpty().withMessage('Password is required'),
  
  validate
];

/**
 * Validation rules for bus creation
 */
const busValidation = [
  body('busNumber')
    .trim()
    .notEmpty().withMessage('Bus number is required')
    .custom(async (busNumber) => {
      const bus = await Bus.findOne({ busNumber });
      if (bus) {
        throw new Error('Bus number already exists');
      }
      return true;
    }),
  
  body('licensePlate')
    .trim()
    .notEmpty().withMessage('License plate is required')
    .custom(async (licensePlate) => {
      const bus = await Bus.findOne({ licensePlate });
      if (bus) {
        throw new Error('License plate already exists');
      }
      return true;
    }),
  
  body('capacity')
    .isInt({ min: 10, max: 100 }).withMessage('Capacity must be between 10 and 100'),
  
  body('route')
    .optional()
    .isMongoId().withMessage('Invalid route ID'),
  
  validate
];

/**
 * Validation rules for route creation
 */
const routeValidation = [
  body('routeName')
    .trim()
    .notEmpty().withMessage('Route name is required'),
  
  body('routeCode')
    .trim()
    .notEmpty().withMessage('Route code is required')
    .custom(async (routeCode) => {
      const route = await Route.findOne({ routeCode });
      if (route) {
        throw new Error('Route code already exists');
      }
      return true;
    }),
  
  body('stops')
    .isArray({ min: 2 }).withMessage('At least 2 stops are required'),
  
  body('stops.*.stop')
    .isMongoId().withMessage('Invalid stop ID'),
  
  body('stops.*.order')
    .isInt({ min: 0 }).withMessage('Order must be a positive integer'),
  
  body('morningStartTime')
    .matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Invalid time format (HH:MM)'),
  
  body('eveningStartTime')
    .matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Invalid time format (HH:MM)'),
  
  validate
];

/**
 * Validation rules for stop creation
 */
const stopValidation = [
  body('stopName')
    .trim()
    .notEmpty().withMessage('Stop name is required')
    .custom(async (stopName) => {
      const stop = await Stop.findOne({ stopName });
      if (stop) {
        throw new Error('Stop name already exists');
      }
      return true;
    }),
  
  body('location.coordinates')
    .isArray({ min: 2, max: 2 }).withMessage('Coordinates must be [lng, lat] array')
    .custom((coordinates) => {
      const [lng, lat] = coordinates;
      return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }).withMessage('Invalid coordinates'),
  
  body('address')
    .optional()
    .isString().withMessage('Address must be a string'),
  
  body('landmark')
    .optional()
    .isString().withMessage('Landmark must be a string'),
  
  body('radius')
    .optional()
    .isInt({ min: 10, max: 500 }).withMessage('Radius must be between 10 and 500 meters'),
  
  body('isCampusStop')
    .optional()
    .isBoolean().withMessage('isCampusStop must be boolean'),
  
  validate
];

/**
 * Validation rules for location update
 */
const locationValidation = [
  body('latitude')
    .isFloat({ min: -90, max: 90 }).withMessage('Latitude must be between -90 and 90'),
  
  body('longitude')
    .isFloat({ min: -180, max: 180 }).withMessage('Longitude must be between -180 and 180'),
  
  body('speed')
    .optional()
    .isFloat({ min: 0 }).withMessage('Speed must be positive'),
  
  body('heading')
    .optional()
    .isFloat({ min: 0, max: 360 }).withMessage('Heading must be between 0 and 360'),
  
  body('accuracy')
    .optional()
    .isFloat({ min: 0 }).withMessage('Accuracy must be positive'),
  
  validate
];

/**
 * Validation rules for trip creation
 */
const tripValidation = [
  body('busId')
    .isMongoId().withMessage('Invalid bus ID'),
  
  body('routeId')
    .isMongoId().withMessage('Invalid route ID'),
  
  body('tripType')
    .isIn(['morning', 'evening']).withMessage('Trip type must be morning or evening'),
  
  body('scheduledStartTime')
    .isISO8601().withMessage('Invalid date format'),
  
  validate
];

module.exports = {
  validate,
  registerValidation,
  loginValidation,
  busValidation,
  routeValidation,
  stopValidation,
  locationValidation,
  tripValidation
};