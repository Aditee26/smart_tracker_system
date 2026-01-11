const logger = require('./logger');

/**
 * Calculate distance between two coordinates using Haversine formula
 * @param {number} lat1 - Latitude of point 1
 * @param {number} lon1 - Longitude of point 1
 * @param {number} lat2 - Latitude of point 2
 * @param {number} lon2 - Longitude of point 2
 * @returns {number} Distance in meters
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth's radius in meters
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δφ = (lat2 - lat1) * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Distance in meters
}

/**
 * Calculate bearing between two coordinates
 * @param {number} lat1 - Latitude of point 1
 * @param {number} lon1 - Longitude of point 1
 * @param {number} lat2 - Latitude of point 2
 * @param {number} lon2 - Longitude of point 2
 * @returns {number} Bearing in degrees (0-360)
 */
function calculateBearing(lat1, lon1, lat2, lon2) {
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const λ1 = lon1 * Math.PI / 180;
  const λ2 = lon2 * Math.PI / 180;

  const y = Math.sin(λ2 - λ1) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) -
            Math.sin(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1);
  
  let θ = Math.atan2(y, x);
  const bearing = (θ * 180 / Math.PI + 360) % 360;
  
  return bearing;
}

/**
 * Calculate ETA based on distance and traffic
 * @param {number} distance - Distance in meters
 * @param {number} speed - Current speed in km/h
 * @param {string} trafficLevel - Traffic level (low, medium, high, heavy)
 * @returns {number} ETA in minutes
 */
function calculateETA(distance, speed, trafficLevel) {
  const TRAFFIC_FACTORS = {
    low: 1.0,
    medium: 0.7,
    high: 0.4,
    heavy: 0.2
  };

  // Convert distance to kilometers
  const distanceKm = distance / 1000;
  
  // Apply traffic factor
  const effectiveSpeed = speed * (TRAFFIC_FACTORS[trafficLevel] || 0.7);
  
  // Ensure minimum speed of 5 km/h
  const finalSpeed = Math.max(effectiveSpeed, 5);
  
  // Calculate time in hours, then convert to minutes
  const timeHours = distanceKm / finalSpeed;
  const timeMinutes = timeHours * 60;
  
  return Math.ceil(timeMinutes);
}

/**
 * Check if point is inside geofence
 * @param {number} pointLat - Point latitude
 * @param {number} pointLng - Point longitude
 * @param {number} centerLat - Geofence center latitude
 * @param {number} centerLng - Geofence center longitude
 * @param {number} radius - Radius in meters
 * @returns {boolean} True if point is inside geofence
 */
function isInsideGeofence(pointLat, pointLng, centerLat, centerLng, radius) {
  const distance = calculateDistance(pointLat, pointLng, centerLat, centerLng);
  return distance <= radius;
}

/**
 * Generate a random color for bus/route visualization
 * @returns {string} Hex color code
 */
function generateRandomColor() {
  return '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
}

/**
 * Format time in HH:MM format
 * @param {Date} date - Date object
 * @returns {string} Formatted time
 */
function formatTime(date) {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

/**
 * Parse time string (HH:MM) to Date object
 * @param {string} timeStr - Time string in HH:MM format
 * @returns {Date} Date object with today's date and specified time
 */
function parseTimeString(timeStr) {
  const [hours, minutes] = timeStr.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}

/**
 * Debounce function for limiting rapid function calls
 * @param {Function} func - Function to debounce
 * @param {number} wait - Wait time in milliseconds
 * @returns {Function} Debounced function
 */
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

/**
 * Generate a unique trip code
 * @param {string} busNumber - Bus number
 * @param {string} tripType - Trip type (morning/evening)
 * @returns {string} Unique trip code
 */
function generateTripCode(busNumber, tripType) {
  const date = new Date();
  const dateStr = date.toISOString().split('T')[0].replace(/-/g, '');
  const timeStr = date.getHours().toString().padStart(2, '0');
  return `${busNumber}-${tripType.charAt(0).toUpperCase()}${dateStr}-${timeStr}`;
}

/**
 * Validate coordinates
 * @param {number} lat - Latitude
 * @param {number} lng - Longitude
 * @returns {boolean} True if coordinates are valid
 */
function isValidCoordinates(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    lat >= -90 && lat <= 90 &&
    lng >= -180 && lng <= 180
  );
}

/**
 * Calculate speed from two positions and time difference
 * @param {Object} pos1 - First position {lat, lng, timestamp}
 * @param {Object} pos2 - Second position {lat, lng, timestamp}
 * @returns {number} Speed in km/h
 */
function calculateSpeed(pos1, pos2) {
  const distance = calculateDistance(pos1.lat, pos1.lng, pos2.lat, pos2.lng);
  const timeDiff = (pos2.timestamp - pos1.timestamp) / 1000; // Convert to seconds
  
  if (timeDiff <= 0) return 0;
  
  const speedMps = distance / timeDiff;
  const speedKph = speedMps * 3.6;
  
  return speedKph;
}

module.exports = {
  calculateDistance,
  calculateBearing,
  calculateETA,
  isInsideGeofence,
  generateRandomColor,
  formatTime,
  parseTimeString,
  debounce,
  generateTripCode,
  isValidCoordinates,
  calculateSpeed
};