const Bus = require('../models/Bus');
const Stop = require('../models/Stop');
const Route = require('../models/Route');
const LiveLocation = require('../models/LiveLocation');
const { calculateDistance, calculateETA, calculateSpeed } = require('../utils/helpers');
const logger = require('../utils/logger');
const constants = require('../utils/constants');
const axios = require('axios');

class ETAService {
  constructor() {
    this.mapboxToken = process.env.MAPBOX_ACCESS_TOKEN;
    this.trafficCache = new Map();
    this.etaCache = new Map();
  }

  /**
   * Calculate ETA from bus to a specific stop
   */
  async calculateETA(busId, stopId) {
    const cacheKey = `${busId}:${stopId}`;
    const now = Date.now();
    
    // Check cache (5 second cache)
    if (this.etaCache.has(cacheKey)) {
      const cached = this.etaCache.get(cacheKey);
      if (now - cached.timestamp < 5000) {
        return cached;
      }
    }
    
    try {
      const bus = await Bus.findById(busId);
      const stop = await Stop.findById(stopId);
      
      if (!bus || !stop) {
        throw new Error('Bus or stop not found');
      }
      
      // Get bus location
      const busLat = bus.currentLocation?.coordinates[1];
      const busLng = bus.currentLocation?.coordinates[0];
      
      if (!busLat || !busLng) {
        throw new Error('Bus location not available');
      }
      
      const stopLat = stop.location.coordinates[1];
      const stopLng = stop.location.coordinates[0];
      
      // Calculate straight-line distance
      const straightDistance = calculateDistance(busLat, busLng, stopLat, stopLng);
      
      // Get route distance if available
      let routeDistance = straightDistance;
      if (bus.route) {
        routeDistance = await this.getRouteDistance(bus, stop);
      }
      
      // Get traffic level
      const trafficLevel = await this.getTrafficLevel(busLat, busLng, stopLat, stopLng);
      
      // Calculate ETA
      const speed = bus.speed || constants.ETA.AVERAGE_SPEED;
      let eta = calculateETA(routeDistance, speed, trafficLevel);
      
      // Apply historical delay factor
      const delayFactor = await this.getHistoricalDelayFactor(busId, stopId);
      eta = Math.round(eta * delayFactor);
      
      // Minimum ETA of 1 minute
      eta = Math.max(1, eta);
      
      const result = {
        eta,
        distance: Math.round(routeDistance),
        trafficLevel,
        confidence: this.calculateConfidence(bus, trafficLevel),
        timestamp: now
      };
      
      // Cache the result
      this.etaCache.set(cacheKey, result);
      
      return result;
      
    } catch (error) {
      logger.error('Error calculating ETA:', error);
      throw error;
    }
  }

  /**
   * Calculate ETAs for all stops on a bus's route
   */
  async calculateRouteETAs(busId) {
    try {
      const bus = await Bus.findById(busId).populate('route');
      if (!bus || !bus.route) {
        throw new Error('Bus or route not found');
      }
      
      const route = await Route.findById(bus.route._id).populate('stops.stop');
      const busLat = bus.currentLocation?.coordinates[1];
      const busLng = bus.currentLocation?.coordinates[0];
      
      if (!busLat || !busLng) {
        throw new Error('Bus location not available');
      }
      
      const etas = [];
      let remainingStops = [];
      
      // Find current stop index
      let currentStopIndex = -1;
      if (bus.currentStop) {
        currentStopIndex = route.stops.findIndex(rs => 
          rs.stop._id.toString() === bus.currentStop.toString()
        );
      }
      
      // Calculate ETAs for upcoming stops
      for (let i = Math.max(0, currentStopIndex); i < route.stops.length; i++) {
        const routeStop = route.stops[i];
        const stop = routeStop.stop;
        
        const stopLat = stop.location.coordinates[1];
        const stopLng = stop.location.coordinates[0];
        
        // Calculate distance from bus to stop
        let distance;
        if (i === currentStopIndex && bus.currentStop) {
          // Bus is at this stop
          distance = 0;
        } else if (i === currentStopIndex + 1 && bus.nextStop) {
          // Next stop
          distance = calculateDistance(busLat, busLng, stopLat, stopLng);
        } else {
          // Future stops - use route distance
          distance = await this.getRouteDistanceBetweenStops(route, i, bus);
        }
        
        // Get traffic
        const trafficLevel = await this.getTrafficLevel(busLat, busLng, stopLat, stopLng);
        
        // Calculate ETA
        const speed = bus.speed || constants.ETA.AVERAGE_SPEED;
        let eta = calculateETA(distance, speed, trafficLevel);
        
        // Add cumulative ETAs for stops after current
        if (i > currentStopIndex + 1) {
          // Add previous stop's ETA
          const prevETA = etas[etas.length - 1].eta;
          eta += prevETA;
        }
        
        etas.push({
          stopId: stop._id,
          stopName: stop.stopName,
          order: routeStop.order,
          distance: Math.round(distance),
          eta: Math.max(1, Math.round(eta)),
          trafficLevel,
          isCurrent: i === currentStopIndex,
          isNext: i === currentStopIndex + 1
        });
        
        remainingStops.push({
          stopId: stop._id,
          stopName: stop.stopName,
          eta: Math.max(1, Math.round(eta))
        });
      }
      
      // Calculate arrival times
      const now = new Date();
      const arrivalTimes = remainingStops.map(stop => ({
        ...stop,
        arrivalTime: new Date(now.getTime() + stop.eta * 60000)
      }));
      
      return {
        busId,
        busNumber: bus.busNumber,
        currentStop: bus.currentStop,
        nextStop: bus.nextStop,
        etas,
        arrivalTimes,
        lastUpdated: now
      };
      
    } catch (error) {
      logger.error('Error calculating route ETAs:', error);
      throw error;
    }
  }

  /**
   * Get "when to leave home" recommendation
   */
  async getLeaveHomeRecommendation(studentId, busId) {
    try {
      const User = require('../models/User');
      const student = await User.findById(studentId);
      
      if (!student || !student.morningStop) {
        throw new Error('Student or morning stop not found');
      }
      
      const bus = await Bus.findById(busId);
      if (!bus) {
        throw new Error('Bus not found');
      }
      
      // Calculate ETA to student's stop
      const etaResult = await this.calculateETA(busId, student.morningStop);
      
      // Get walking time (default 5 minutes)
      const walkingTime = student.walkingTime || 5;
      
      // Calculate when to leave
      const leaveInMinutes = Math.max(0, etaResult.eta - walkingTime - 2); // 2 minute buffer
      
      let recommendation = '';
      let urgency = 'low';
      
      if (leaveInMinutes <= 0) {
        recommendation = 'Leave immediately! Bus is arriving soon.';
        urgency = 'high';
      } else if (leaveInMinutes <= 5) {
        recommendation = `Leave in ${leaveInMinutes} minutes`;
        urgency = 'medium';
      } else if (leaveInMinutes <= 10) {
        recommendation = `Leave in ${leaveInMinutes} minutes`;
        urgency = 'low';
      } else {
        recommendation = `You have ${leaveInMinutes} minutes before you need to leave`;
        urgency = 'none';
      }
      
      return {
        studentId,
        busId,
        stopId: student.morningStop,
        etaToStop: etaResult.eta,
        walkingTime,
        leaveInMinutes,
        recommendation,
        urgency,
        trafficLevel: etaResult.trafficLevel,
        confidence: etaResult.confidence,
        timestamp: new Date()
      };
      
    } catch (error) {
      logger.error('Error calculating leave home recommendation:', error);
      throw error;
    }
  }

  /**
   * Get traffic level between two points using Mapbox API
   */
  async getTrafficLevel(startLat, startLng, endLat, endLng) {
    const cacheKey = `${startLat},${startLng}-${endLat},${endLng}`;
    const now = Date.now();
    
    // Check cache (5 minute cache for traffic data)
    if (this.trafficCache.has(cacheKey)) {
      const cached = this.trafficCache.get(cacheKey);
      if (now - cached.timestamp < 300000) {
        return cached.level;
      }
    }
    
    try {
      if (!this.mapboxToken) {
        // Fallback to time-based estimation
        return this.getTimeBasedTraffic();
      }
      
      // Use Mapbox Directions API with traffic
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${startLng},${startLat};${endLng},${endLat}`;
      
      const response = await axios.get(url, {
        params: {
          access_token: this.mapboxToken,
          geometries: 'geojson',
          overview: 'full'
        }
      });
      
      if (response.data && response.data.routes && response.data.routes[0]) {
        const route = response.data.routes[0];
        
        // Extract traffic congestion (simplified)
        let congestionLevel = 'low';
        const duration = route.duration; // seconds
        const distance = route.distance; // meters
        
        // Calculate average speed
        const avgSpeed = (distance / duration) * 3.6; // km/h
        
        if (avgSpeed < 10) congestionLevel = 'heavy';
        else if (avgSpeed < 20) congestionLevel = 'high';
        else if (avgSpeed < 30) congestionLevel = 'medium';
        else congestionLevel = 'low';
        
        // Cache the result
        this.trafficCache.set(cacheKey, {
          level: congestionLevel,
          timestamp: now
        });
        
        return congestionLevel;
      }
      
    } catch (error) {
      logger.warn('Failed to fetch traffic data from Mapbox, using fallback:', error.message);
    }
    
    // Fallback to time-based traffic
    const fallbackLevel = this.getTimeBasedTraffic();
    this.trafficCache.set(cacheKey, {
      level: fallbackLevel,
      timestamp: now
    });
    
    return fallbackLevel;
  }

  /**
   * Get time-based traffic estimation (fallback)
   */
  getTimeBasedTraffic() {
    const hour = new Date().getHours();
    
    // Peak hours
    if ((hour >= 7 && hour <= 10) || (hour >= 17 && hour <= 20)) {
      return 'high';
    }
    
    // Moderate hours
    if ((hour >= 10 && hour <= 12) || (hour >= 15 && hour <= 17)) {
      return 'medium';
    }
    
    // Off-peak
    return 'low';
  }

  /**
   * Get route distance using Mapbox API or fallback
   */
  async getRouteDistance(bus, stop) {
    const busLat = bus.currentLocation?.coordinates[1];
    const busLng = bus.currentLocation?.coordinates[0];
    const stopLat = stop.location.coordinates[1];
    const stopLng = stop.location.coordinates[0];
    
    if (!busLat || !busLng) {
      return calculateDistance(busLat || 0, busLng || 0, stopLat, stopLng);
    }
    
    try {
      if (this.mapboxToken) {
        const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${busLng},${busLat};${stopLng},${stopLat}`;
        
        const response = await axios.get(url, {
          params: {
            access_token: this.mapboxToken,
            geometries: 'geojson'
          }
        });
        
        if (response.data && response.data.routes && response.data.routes[0]) {
          return response.data.routes[0].distance; // meters
        }
      }
    } catch (error) {
      logger.warn('Failed to fetch route distance from Mapbox:', error.message);
    }
    
    // Fallback to straight-line distance
    return calculateDistance(busLat, busLng, stopLat, stopLng);
  }

  /**
   * Get route distance between stops
   */
  async getRouteDistanceBetweenStops(route, targetIndex, bus) {
    // Simplified: Use straight-line distance multiplied by route factor
    const routeFactor = 1.3; // Roads are typically 30% longer than straight line
    
    if (targetIndex === 0) {
      // First stop - use distance from bus
      const busLat = bus.currentLocation?.coordinates[1] || 0;
      const busLng = bus.currentLocation?.coordinates[0] || 0;
      const stop = route.stops[0].stop;
      const stopLat = stop.location.coordinates[1];
      const stopLng = stop.location.coordinates[0];
      
      return calculateDistance(busLat, busLng, stopLat, stopLng) * routeFactor;
    }
    
    // Distance between consecutive stops
    const prevStop = route.stops[targetIndex - 1].stop;
    const currentStop = route.stops[targetIndex].stop;
    
    const prevLat = prevStop.location.coordinates[1];
    const prevLng = prevStop.location.coordinates[0];
    const currLat = currentStop.location.coordinates[1];
    const currLng = currentStop.location.coordinates[0];
    
    return calculateDistance(prevLat, prevLng, currLat, currLng) * routeFactor;
  }

  /**
   * Get historical delay factor for a bus-stop combination
   */
  async getHistoricalDelayFactor(busId, stopId) {
    try {
      // Get recent trips for this bus
      const Trip = require('../models/Trip');
      
      const recentTrips = await Trip.find({
        bus: busId,
        status: 'completed',
        'stops.stop': stopId
      })
      .sort({ createdAt: -1 })
      .limit(10);
      
      if (recentTrips.length === 0) {
        return 1.0; // No historical data
      }
      
      // Calculate average delay
      let totalDelay = 0;
      let count = 0;
      
      for (const trip of recentTrips) {
        const stopData = trip.stops.find(s => s.stop.toString() === stopId.toString());
        if (stopData && stopData.delay) {
          totalDelay += stopData.delay;
          count++;
        }
      }
      
      if (count === 0) {
        return 1.0;
      }
      
      const avgDelay = totalDelay / count;
      
      // Convert delay to factor (1.0 = no delay, 1.2 = 20% extra time)
      return 1.0 + (avgDelay / 100); // Assuming avgDelay is in minutes
      
    } catch (error) {
      logger.error('Error calculating historical delay factor:', error);
      return 1.0;
    }
  }

  /**
   * Calculate confidence score for ETA prediction
   */
  calculateConfidence(bus, trafficLevel) {
    let confidence = 0.7; // Base confidence
    
    // Adjust based on speed
    if (bus.speed > 0) {
      confidence += 0.2;
    }
    
    // Adjust based on traffic data availability
    if (trafficLevel !== 'unknown') {
      confidence += 0.1;
    }
    
    // Adjust based on how recent the location is
    const locationAge = Date.now() - (bus.lastUpdated?.getTime() || 0);
    if (locationAge < 30000) { // 30 seconds
      confidence += 0.1;
    } else if (locationAge > 120000) { // 2 minutes
      confidence -= 0.2;
    }
    
    // Cap between 0.3 and 0.95
    return Math.max(0.3, Math.min(0.95, confidence));
  }

  /**
   * Clear expired cache entries
   */
  clearExpiredCache() {
    const now = Date.now();
    
    // Clear ETA cache (older than 10 seconds)
    for (const [key, value] of this.etaCache.entries()) {
      if (now - value.timestamp > 10000) {
        this.etaCache.delete(key);
      }
    }
    
    // Clear traffic cache (older than 5 minutes)
    for (const [key, value] of this.trafficCache.entries()) {
      if (now - value.timestamp > 300000) {
        this.trafficCache.delete(key);
      }
    }
  }
}

module.exports = ETAService;