const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Stop = require('../models/Stop');
const LiveLocation = require('../models/LiveLocation');
const { asyncHandler } = require('../middleware/errorHandler');
const logger = require('../utils/logger');
const { calculateDistance, calculateETA, isInsideGeofence } = require('../utils/helpers');
const constants = require('../utils/constants');
const socketService = require('../services/socketService');
const notificationService = require('../services/notificationService');

/**
 * @desc    Get all buses
 * @route   GET /api/buses
 * @access  Private
 */
const getAllBuses = asyncHandler(async (req, res) => {
  const { status, tripStatus, isInsideCampus } = req.query;
  
  const filter = {};
  
  if (status) filter.status = status;
  if (tripStatus) filter.tripStatus = tripStatus;
  if (isInsideCampus !== undefined) filter.isInsideCampus = isInsideCampus === 'true';
  
  const buses = await Bus.find(filter)
    .populate('route', 'routeName routeCode color')
    .populate('driver', 'name phone')
    .populate('currentStop nextStop', 'stopName location')
    .sort({ busNumber: 1 });
  
  res.json({
    success: true,
    count: buses.length,
    data: buses
  });
});

/**
 * @desc    Get single bus by ID
 * @route   GET /api/buses/:id
 * @access  Private
 */
const getBusById = asyncHandler(async (req, res) => {
  const bus = await Bus.findById(req.params.id)
    .populate('route')
    .populate('driver', 'name phone email')
    .populate('currentStop nextStop');
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  // Get recent locations
  const recentLocations = await LiveLocation.find({ bus: bus._id })
    .sort({ timestamp: -1 })
    .limit(50)
    .populate('nearestStop', 'stopName');
  
  res.json({
    success: true,
    data: {
      bus,
      recentLocations
    }
  });
});

/**
 * @desc    Create new bus
 * @route   POST /api/buses
 * @access  Private/Admin
 */
const createBus = asyncHandler(async (req, res) => {
  const bus = await Bus.create(req.body);
  
  logger.info(`New bus created: ${bus.busNumber}`, {
    busId: bus._id,
    createdBy: req.user._id
  });
  
  // Emit socket event for admin dashboard
  socketService.emitToAdmins('bus_created', bus);
  
  res.status(201).json({
    success: true,
    data: bus
  });
});

/**
 * @desc    Update bus
 * @route   PUT /api/buses/:id
 * @access  Private/Admin
 */
const updateBus = asyncHandler(async (req, res) => {
  const bus = await Bus.findByIdAndUpdate(
    req.params.id,
    req.body,
    { new: true, runValidators: true }
  );
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  logger.info(`Bus updated: ${bus.busNumber}`, {
    busId: bus._id,
    updatedBy: req.user._id
  });
  
  // Emit socket event
  socketService.emitToAdmins('bus_updated', bus);
  socketService.emitToBusRoom(bus._id, 'bus_info_updated', bus);
  
  res.json({
    success: true,
    data: bus
  });
});

/**
 * @desc    Delete bus
 * @route   DELETE /api/buses/:id
 * @access  Private/Admin
 */
const deleteBus = asyncHandler(async (req, res) => {
  const bus = await Bus.findById(req.params.id);
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  await bus.deleteOne();
  
  logger.info(`Bus deleted: ${bus.busNumber}`, {
    busId: bus._id,
    deletedBy: req.user._id
  });
  
  // Emit socket event
  socketService.emitToAdmins('bus_deleted', { id: bus._id });
  socketService.emitToBusRoom(bus._id, 'bus_removed', { id: bus._id });
  
  res.json({
    success: true,
    message: 'Bus deleted successfully'
  });
});

/**
 * @desc    Update bus location (for driver app)
 * @route   POST /api/buses/:id/location
 * @access  Private/Driver
 */
const updateBusLocation = asyncHandler(async (req, res) => {
  const { latitude, longitude, speed, heading, accuracy } = req.body;
  
  const bus = await Bus.findById(req.params.id);
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  // Check if driver owns this bus
  if (bus.driver && bus.driver.toString() !== req.user._id.toString()) {
    return res.status(403).json({
      success: false,
      error: 'Not authorized to update this bus location'
    });
  }
  
  // Validate coordinates
  if (!latitude || !longitude) {
    return res.status(400).json({
      success: false,
      error: 'Latitude and longitude are required'
    });
  }
  
  // Update bus location
  bus.currentLocation = {
    type: 'Point',
    coordinates: [longitude, latitude]
  };
  
  if (speed !== undefined) bus.speed = speed;
  if (heading !== undefined) bus.heading = heading;
  bus.lastUpdated = new Date();
  
  // Check campus status
  await checkCampusStatus(bus, latitude, longitude);
  
  // Check stop arrivals/departures
  await checkStopStatus(bus, latitude, longitude);
  
  await bus.save();
  
  // Save to LiveLocation collection
  const liveLocation = await LiveLocation.create({
    bus: bus._id,
    coordinates: [longitude, latitude],
    speed: bus.speed,
    heading: bus.heading,
    accuracy: accuracy || 10,
    timestamp: new Date(),
    isInsideCampus: bus.isInsideCampus,
    nearestStop: bus.currentStop
  });
  
  // Calculate ETA to next stops
  const etaUpdates = await calculateETAsForStops(bus, latitude, longitude);
  
  // Broadcast location update
  const locationData = {
    busId: bus._id,
    location: {
      lat: latitude,
      lng: longitude,
      speed: bus.speed,
      heading: bus.heading
    },
    status: bus.tripStatus,
    isInsideCampus: bus.isInsideCampus,
    currentStop: bus.currentStop,
    nextStop: bus.nextStop,
    etaUpdates,
    timestamp: new Date()
  };
  
  // Emit to all connected clients
  socketService.emitToAll('location_update', locationData);
  
  // Emit to bus-specific room for targeted updates
  socketService.emitToBusRoom(bus._id, 'bus_location_update', locationData);
  
  logger.debug(`Bus location updated: ${bus.busNumber}`, {
    busId: bus._id,
    location: [latitude, longitude],
    speed: bus.speed
  });
  
  res.json({
    success: true,
    data: locationData
  });
});

/**
 * @desc    Get bus location history
 * @route   GET /api/buses/:id/location-history
 * @access  Private
 */
const getBusLocationHistory = asyncHandler(async (req, res) => {
  const { startTime, endTime, limit = 100 } = req.query;
  
  const query = { bus: req.params.id };
  
  if (startTime && endTime) {
    query.timestamp = {
      $gte: new Date(startTime),
      $lte: new Date(endTime)
    };
  }
  
  const locations = await LiveLocation.find(query)
    .sort({ timestamp: -1 })
    .limit(parseInt(limit))
    .populate('nearestStop', 'stopName');
  
  res.json({
    success: true,
    count: locations.length,
    data: locations
  });
});

/**
 * @desc    Get buses near a location
 * @route   GET /api/buses/nearby
 * @access  Private
 */
const getNearbyBuses = asyncHandler(async (req, res) => {
  const { lat, lng, maxDistance = 5000 } = req.query;
  
  if (!lat || !lng) {
    return res.status(400).json({
      success: false,
      error: 'Latitude and longitude are required'
    });
  }
  
  const buses = await Bus.find({
    currentLocation: {
      $near: {
        $geometry: {
          type: 'Point',
          coordinates: [parseFloat(lng), parseFloat(lat)]
        },
        $maxDistance: parseInt(maxDistance)
      }
    },
    status: 'active',
    tripStatus: { $in: ['morning_trip', 'evening_trip', 'on_route'] }
  })
  .populate('route', 'routeName routeCode color')
  .populate('currentStop nextStop', 'stopName location');
  
  // Calculate distance for each bus
  const busesWithDistance = buses.map(bus => {
    const busLat = bus.currentLocation.coordinates[1];
    const busLng = bus.currentLocation.coordinates[0];
    const distance = calculateDistance(lat, lng, busLat, busLng);
    
    return {
      ...bus.toObject(),
      distance: Math.round(distance)
    };
  });
  
  // Sort by distance
  busesWithDistance.sort((a, b) => a.distance - b.distance);
  
  res.json({
    success: true,
    count: busesWithDistance.length,
    data: busesWithDistance
  });
});

/**
 * @desc    Get buses inside campus
 * @route   GET /api/buses/campus
 * @access  Private
 */
const getCampusBuses = asyncHandler(async (req, res) => {
  const buses = await Bus.find({
    isInsideCampus: true,
    status: 'active'
  })
  .populate('route', 'routeName routeCode color')
  .populate('driver', 'name phone')
  .sort({ busNumber: 1 });
  
  res.json({
    success: true,
    count: buses.length,
    data: buses
  });
});

/**
 * @desc    Assign driver to bus
 * @route   POST /api/buses/:id/assign-driver
 * @access  Private/Admin
 */
const assignDriver = asyncHandler(async (req, res) => {
  const { driverId } = req.body;
  
  if (!driverId) {
    return res.status(400).json({
      success: false,
      error: 'Driver ID is required'
    });
  }
  
  const bus = await Bus.findById(req.params.id);
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  bus.driver = driverId;
  await bus.save();
  
  logger.info(`Driver assigned to bus: ${bus.busNumber}`, {
    busId: bus._id,
    driverId,
    assignedBy: req.user._id
  });
  
  res.json({
    success: true,
    data: bus
  });
});

/**
 * @desc    Assign route to bus
 * @route   POST /api/buses/:id/assign-route
 * @access  Private/Admin
 */
const assignRoute = asyncHandler(async (req, res) => {
  const { routeId } = req.body;
  
  if (!routeId) {
    return res.status(400).json({
      success: false,
      error: 'Route ID is required'
    });
  }
  
  const bus = await Bus.findById(req.params.id);
  const route = await Route.findById(routeId);
  
  if (!bus) {
    return res.status(404).json({
      success: false,
      error: 'Bus not found'
    });
  }
  
  if (!route) {
    return res.status(404).json({
      success: false,
      error: 'Route not found'
    });
  }
  
  bus.route = routeId;
  await bus.save();
  
  logger.info(`Route assigned to bus: ${bus.busNumber}`, {
    busId: bus._id,
    routeId,
    assignedBy: req.user._id
  });
  
  res.json({
    success: true,
    data: bus
  });
});

// Helper function: Check campus status
async function checkCampusStatus(bus, lat, lng) {
  // Get campus stops
  const campusStops = await Stop.find({ isCampusStop: true });
  
  let isInside = false;
  let nearestCampusStop = null;
  
  for (const stop of campusStops) {
    const stopLat = stop.location.coordinates[1];
    const stopLng = stop.location.coordinates[0];
    
    if (isInsideGeofence(lat, lng, stopLat, stopLng, constants.GEOFENCE.CAMPUS_RADIUS)) {
      isInside = true;
      nearestCampusStop = stop._id;
      break;
    }
  }
  
  // If campus status changed
  if (bus.isInsideCampus !== isInside) {
    bus.isInsideCampus = isInside;
    
    // Emit campus status change
    socketService.emitToAll('campus_status_changed', {
      busId: bus._id,
      busNumber: bus.busNumber,
      isInsideCampus: isInside,
      timestamp: new Date()
    });
    
    // Send notification to subscribed students
    if (bus.route && isInside) {
      await notificationService.sendCampusArrivalNotification(bus);
    }
    
    logger.info(`Campus status changed for bus ${bus.busNumber}: ${isInside ? 'Inside' : 'Outside'}`, {
      busId: bus._id,
      isInsideCampus: isInside
    });
  }
  
  return { isInside, nearestCampusStop };
}

// Helper function: Check stop status
async function checkStopStatus(bus, lat, lng) {
  if (!bus.route) return;
  
  const route = await Route.findById(bus.route).populate('stops.stop');
  if (!route) return;
  
  for (const routeStop of route.stops) {
    const stop = routeStop.stop;
    const stopLat = stop.location.coordinates[1];
    const stopLng = stop.location.coordinates[0];
    
    const distance = calculateDistance(lat, lng, stopLat, stopLng);
    
    // Check if bus has arrived at stop
    if (distance <= constants.GEOFENCE.STOP_RADIUS && bus.currentStop?.toString() !== stop._id.toString()) {
      bus.currentStop = stop._id;
      
      // Set next stop
      const nextStopIndex = routeStop.order + 1;
      if (nextStopIndex < route.stops.length) {
        bus.nextStop = route.stops[nextStopIndex].stop;
      }
      
      // Emit stop arrival
      socketService.emitToBusRoom(bus._id, 'stop_arrival', {
        busId: bus._id,
        stopId: stop._id,
        stopName: stop.stopName,
        timestamp: new Date()
      });
      
      // Send notification to students at this stop
      await notificationService.sendStopArrivalNotification(bus, stop);
      
      logger.info(`Bus ${bus.busNumber} arrived at stop: ${stop.stopName}`, {
        busId: bus._id,
        stopId: stop._id
      });
    }
    
    // Check if bus has departed from stop
    if (bus.currentStop?.toString() === stop._id.toString() && 
        distance > constants.GEOFENCE.DEPARTURE_THRESHOLD) {
      bus.currentStop = null;
      
      // Emit stop departure
      socketService.emitToBusRoom(bus._id, 'stop_departure', {
        busId: bus._id,
        stopId: stop._id,
        stopName: stop.stopName,
        timestamp: new Date()
      });
      
      logger.info(`Bus ${bus.busNumber} departed from stop: ${stop.stopName}`, {
        busId: bus._id,
        stopId: stop._id
      });
    }
  }
}

// Helper function: Calculate ETAs for all stops on route
async function calculateETAsForStops(bus, lat, lng) {
  if (!bus.route) return [];
  
  const route = await Route.findById(bus.route).populate('stops.stop');
  if (!route) return [];
  
  const etaUpdates = [];
  const trafficLevel = await getTrafficLevel(lat, lng);
  
  for (const routeStop of route.stops) {
    const stop = routeStop.stop;
    const stopLat = stop.location.coordinates[1];
    const stopLng = stop.location.coordinates[0];
    
    const distance = calculateDistance(lat, lng, stopLat, stopLng);
    const eta = calculateETA(distance, bus.speed || constants.ETA.AVERAGE_SPEED, trafficLevel);
    
    etaUpdates.push({
      stopId: stop._id,
      stopName: stop.stopName,
      distance: Math.round(distance),
      eta: Math.max(1, eta), // Minimum 1 minute
      trafficLevel
    });
  }
  
  return etaUpdates;
}

// Helper function: Get traffic level (simplified - integrate with Mapbox Traffic API)
async function getTrafficLevel(lat, lng) {
  // This is a simplified version. In production, integrate with:
  // 1. Mapbox Traffic API
  // 2. TomTom Traffic API
  // 3. Google Maps Traffic API
  
  // For now, return mock data based on time of day
  const hour = new Date().getHours();
  
  if (hour >= 7 && hour <= 10) return 'high'; // Morning peak
  if (hour >= 17 && hour <= 20) return 'high'; // Evening peak
  if (hour >= 10 && hour <= 17) return 'medium'; // Daytime
  return 'low'; // Night
}

module.exports = {
  getAllBuses,
  getBusById,
  createBus,
  updateBus,
  deleteBus,
  updateBusLocation,
  getBusLocationHistory,
  getNearbyBuses,
  getCampusBuses,
  assignDriver,
  assignRoute
};