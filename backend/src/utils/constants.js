module.exports = {
  // User roles
  ROLES: {
    STUDENT: 'student',
    DRIVER: 'driver',
    ADMIN: 'admin'
  },

  // Bus status
  BUS_STATUS: {
    ACTIVE: 'active',
    INACTIVE: 'inactive',
    MAINTENANCE: 'maintenance'
  },

  // Trip status
  TRIP_STATUS: {
    SCHEDULED: 'scheduled',
    IN_PROGRESS: 'in_progress',
    COMPLETED: 'completed',
    CANCELLED: 'cancelled'
  },

  // Trip types
  TRIP_TYPES: {
    MORNING: 'morning',
    EVENING: 'evening'
  },

  // Geofence constants (in meters)
  GEOFENCE: {
    STOP_RADIUS: 50, // 50 meters radius for bus stops
    CAMPUS_RADIUS: 200, // 200 meters radius for campus
    ARRIVAL_THRESHOLD: 30, // 30 meters to consider arrived
    DEPARTURE_THRESHOLD: 100, // 100 meters to consider departed
  },

  // ETA calculation constants
  ETA: {
    AVERAGE_SPEED: 30, // km/h
    TRAFFIC_FACTOR: {
      LOW: 1.0,
      MEDIUM: 0.7,
      HIGH: 0.4,
      HEAVY: 0.2
    },
    UPDATE_INTERVAL: 10, // seconds
    MAX_ETA: 120, // minutes
  },

  // Socket events
  SOCKET_EVENTS: {
    CONNECT: 'connect',
    DISCONNECT: 'disconnect',
    LOCATION_UPDATE: 'location_update',
    BUS_STATUS_UPDATE: 'bus_status_update',
    ETA_UPDATE: 'eta_update',
    NOTIFICATION: 'notification',
    TRIP_STARTED: 'trip_started',
    TRIP_ENDED: 'trip_ended',
    JOIN_BUS_ROOM: 'join_bus_room',
    LEAVE_BUS_ROOM: 'leave_bus_room',
    ERROR: 'error'
  },

  // Notification types
  NOTIFICATION_TYPES: {
    LEAVE_HOME: 'leave_home',
    BUS_ARRIVING: 'bus_arriving',
    BUS_DEPARTED: 'bus_departed',
    DELAY_ALERT: 'delay_alert',
    TRIP_STARTED: 'trip_started',
    TRIP_ENDED: 'trip_ended',
    EMERGENCY: 'emergency'
  },

  // Cache keys
  CACHE_KEYS: {
    BUS_LOCATION: (busId) => `bus:location:${busId}`,
    BUS_ETA: (busId, stopId) => `bus:eta:${busId}:${stopId}`,
    ROUTE_STOPS: (routeId) => `route:stops:${routeId}`,
    ACTIVE_TRIPS: 'trips:active',
    CAMPUS_BUSES: 'buses:campus',
  },

  // Time constants
  TIME: {
    ONE_MINUTE: 60000,
    FIVE_MINUTES: 300000,
    ONE_HOUR: 3600000,
    ONE_DAY: 86400000
  }
};