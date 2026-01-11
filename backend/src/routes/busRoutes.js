const express = require('express');
const router = express.Router();
const busController = require('../controllers/busController');
const { auth, authorize } = require('../middleware/auth');
const { busValidation, locationValidation } = require('../middleware/validate');

// Apply auth to all routes
router.use(auth);

// Public routes (with auth)
router.get('/', busController.getAllBuses);
router.get('/campus', busController.getCampusBuses);
router.get('/nearby', busController.getNearbyBuses);
router.get('/:id', busController.getBusById);
router.get('/:id/location-history', busController.getBusLocationHistory);

// Driver-only routes
router.post('/:id/location', 
  authorize('driver', 'admin'), 
  locationValidation, 
  busController.updateBusLocation
);

// Admin-only routes
router.post('/', 
  authorize('admin'), 
  busValidation, 
  busController.createBus
);

router.put('/:id', 
  authorize('admin'), 
  busValidation, 
  busController.updateBus
);

router.delete('/:id', 
  authorize('admin'), 
  busController.deleteBus
);

router.post('/:id/assign-driver', 
  authorize('admin'), 
  busController.assignDriver
);

router.post('/:id/assign-route', 
  authorize('admin'), 
  busController.assignRoute
);

module.exports = router;