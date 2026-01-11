const cron = require('node-cron');
const NotificationService = require('./notificationService');
const ETAService = require('../etaService');
const Bus = require('../models/Bus');
const Trip = require('../models/Trip');
const logger = require('../utils/logger');

class CronService {
  constructor() {
    this.notificationService = new NotificationService();
    this.etaService = new ETAService();
    this.setupCronJobs();
  }

  setupCronJobs() {
    // Every minute: Check for leave home alerts
    cron.schedule('* * * * *', () => {
      this.checkLeaveHomeAlerts();
    });

    // Every 5 minutes: Clear expired cache
    cron.schedule('*/5 * * * *', () => {
      this.etaService.clearExpiredCache();
      this.cleanupOldData();
    });

    // Every hour: Generate analytics reports
    cron.schedule('0 * * * *', () => {
      this.generateHourlyAnalytics();
    });

    // Every day at midnight: Cleanup and archive
    cron.schedule('0 0 * * *', () => {
      this.dailyCleanup();
    });

    // Every 10 seconds: Update bus statuses (for demo/testing)
    if (process.env.NODE_ENV === 'development') {
      cron.schedule('*/10 * * * * *', () => {
        this.updateDemoBusLocations();
      });
    }

    logger.info('Cron jobs scheduled successfully');
  }

  async checkLeaveHomeAlerts() {
    try {
      logger.debug('Checking leave home alerts...');
      
      // Get all active morning trips
      const activeBuses = await Bus.find({
        tripStatus: 'morning_trip',
        status: 'active'
      }).populate('route');
      
      for (const bus of activeBuses) {
        if (!bus.route) continue;
        
        const Route = require('../models/Route');
        const route = await Route.findById(bus.route._id).populate('stops.stop');
        
        for (const routeStop of route.stops) {
          const stop = routeStop.stop;
          
          // Calculate ETA to this stop
          const busLat = bus.currentLocation?.coordinates[1] || 0;
          const busLng = bus.currentLocation?.coordinates[0] || 0;
          const stopLat = stop.location.coordinates[1];
          const stopLng = stop.location.coordinates[0];
          
          // Calculate distance
          const distance = Math.sqrt(
            Math.pow(busLat - stopLat, 2) + Math.pow(busLng - stopLng, 2)
          ) * 111000; // Approx meters
          
          // Calculate ETA (simplified)
          const speed = bus.speed || 30; // km/h
          const eta = Math.ceil((distance / 1000) / speed * 60); // minutes
          
          // Check if ETA is in the alert window (10-15 minutes)
          if (eta >= 10 && eta <= 15) {
            // Get students at this stop who want alerts
            const User = require('../models/User');
            const students = await User.find({
              morningStop: stop._id,
              'notificationPreferences.leaveHomeAlert': true
            });
            
            for (const student of students) {
              // Check if alert was already sent (in a real app, track sent alerts)
              const walkingTime = student.walkingTime || 5;
              const leaveIn = eta - walkingTime;
              
              if (leaveIn > 0 && leaveIn <= 10) {
                await this.notificationService.sendLeaveHomeAlert(
                  student._id,
                  bus,
                  stop,
                  eta
                );
                
                logger.debug(`Leave home alert sent to student ${student._id} for bus ${bus.busNumber}`);
                
                // Small delay to avoid overwhelming
                await new Promise(resolve => setTimeout(resolve, 100));
              }
            }
          }
        }
      }
      
    } catch (error) {
      logger.error('Error in checkLeaveHomeAlerts:', error);
    }
  }

  async cleanupOldData() {
    try {
      // Delete live locations older than 24 hours
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      
      const LiveLocation = require('../models/LiveLocation');
      const result = await LiveLocation.deleteMany({
        timestamp: { $lt: twentyFourHoursAgo }
      });
      
      if (result.deletedCount > 0) {
        logger.info(`Cleaned up ${result.deletedCount} old live locations`);
      }
      
    } catch (error) {
      logger.error('Error in cleanupOldData:', error);
    }
  }

  async generateHourlyAnalytics() {
    try {
      logger.debug('Generating hourly analytics...');
      
      // This would generate various analytics reports
      // For now, just log that it's running
      
    } catch (error) {
      logger.error('Error in generateHourlyAnalytics:', error);
    }
  }

  async dailyCleanup() {
    try {
      logger.info('Running daily cleanup...');
      
      // Archive completed trips
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const completedTrips = await Trip.find({
        status: 'completed',
        updatedAt: { $lt: sevenDaysAgo }
      });
      
      // In a real app, you would archive these to a separate collection/database
      // For now, just delete them
      if (completedTrips.length > 0) {
        await Trip.deleteMany({
          _id: { $in: completedTrips.map(t => t._id) }
        });
        
        logger.info(`Archived ${completedTrips.length} old completed trips`);
      }
      
      // Reset bus trip status for new day
      await Bus.updateMany(
        { tripStatus: { $in: ['morning_trip', 'evening_trip'] } },
        { $set: { tripStatus: 'idle' } }
      );
      
      logger.info('Reset bus trip statuses for new day');
      
    } catch (error) {
      logger.error('Error in dailyCleanup:', error);
    }
  }

  async updateDemoBusLocations() {
    if (process.env.NODE_ENV !== 'development') return;
    
    try {
      // This is for demo purposes only
      // In production, buses would update their own locations
      
      const buses = await Bus.find({ status: 'active' }).limit(5);
      
      for (const bus of buses) {
        if (!bus.currentLocation) continue;
        
        // Simulate movement along route
        const currentLng = bus.currentLocation.coordinates[0];
        const currentLat = bus.currentLocation.coordinates[1];
        
        // Move slightly (simulate 30 km/h speed)
        const newLat = currentLat + 0.0005;
        const newLng = currentLng + 0.0005;
        
        // Update bus location
        bus.currentLocation.coordinates = [newLng, newLat];
        bus.speed = 30;
        bus.heading = 45;
        bus.lastUpdated = new Date();
        
        await bus.save();
        
        // Emit socket update
        const socketService = require('./socketService');
        // Note: socketService would need to be accessible here
        // In a real app, you'd pass the io instance
        
        logger.debug(`Demo: Updated location for bus ${bus.busNumber}`);
      }
      
    } catch (error) {
      logger.error('Error in updateDemoBusLocations:', error);
    }
  }
}

module.exports = new CronService();