const admin = require('firebase-admin');
const User = require('../models/User');
const Bus = require('../models/Bus');
const Stop = require('../models/Stop');
const Route = require('../models/Route');
const logger = require('../utils/logger');
const constants = require('../utils/constants');

// Initialize Firebase Admin SDK
let firebaseInitialized = false;

try {
  if (process.env.FIREBASE_PROJECT_ID && 
      process.env.FIREBASE_PRIVATE_KEY && 
      process.env.FIREBASE_CLIENT_EMAIL) {
    
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL
      })
    });
    
    firebaseInitialized = true;
    logger.info('Firebase Admin SDK initialized successfully');
  } else {
    logger.warn('Firebase credentials not found. Push notifications disabled.');
  }
} catch (error) {
  logger.error('Failed to initialize Firebase Admin SDK:', error);
}

class NotificationService {
  constructor() {
    this.firebaseAdmin = admin;
    this.firebaseInitialized = firebaseInitialized;
  }

  /**
   * Send push notification to specific user
   */
  async sendPushNotification(userId, notification) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.fcmTokens || user.fcmTokens.length === 0) {
        return false;
      }

      // Check user notification preferences
      if (notification.type && user.notificationPreferences) {
        const prefKey = `${notification.type}Alert`;
        if (user.notificationPreferences[prefKey] === false) {
          logger.debug(`Notification type ${notification.type} disabled for user ${userId}`);
          return false;
        }
      }

      const tokens = user.fcmTokens.map(t => t.token);
      
      const message = {
        notification: {
          title: notification.title,
          body: notification.body
        },
        data: {
          type: notification.type || 'general',
          busId: notification.busId || '',
          stopId: notification.stopId || '',
          eta: notification.eta || '',
          timestamp: new Date().toISOString(),
          ...notification.data
        },
        tokens: tokens
      };

      if (this.firebaseInitialized) {
        const response = await this.firebaseAdmin.messaging().sendEachForMulticast(message);
        
        logger.info(`Push notification sent to user ${userId}`, {
          userId,
          successCount: response.successCount,
          failureCount: response.failureCount,
          notificationType: notification.type
        });

        // Remove failed tokens
        if (response.failureCount > 0) {
          const failedTokens = [];
          response.responses.forEach((resp, idx) => {
            if (!resp.success) {
              failedTokens.push(tokens[idx]);
            }
          });

          if (failedTokens.length > 0) {
            user.fcmTokens = user.fcmTokens.filter(t => !failedTokens.includes(t.token));
            await user.save();
            
            logger.info(`Removed ${failedTokens.length} invalid FCM tokens for user ${userId}`);
          }
        }

        return response.successCount > 0;
      } else {
        logger.debug('Firebase not initialized, skipping push notification');
        return false;
      }
    } catch (error) {
      logger.error('Error sending push notification:', error);
      return false;
    }
  }

  /**
   * Send notification to multiple users
   */
  async sendBulkNotification(userIds, notification) {
    try {
      const results = await Promise.all(
        userIds.map(userId => this.sendPushNotification(userId, notification))
      );
      
      const successCount = results.filter(result => result === true).length;
      
      logger.info(`Bulk notification sent to ${userIds.length} users, ${successCount} successful`);
      
      return { total: userIds.length, successful: successCount };
    } catch (error) {
      logger.error('Error sending bulk notification:', error);
      return { total: userIds.length, successful: 0 };
    }
  }

  /**
   * Send leave home alert to student
   */
  async sendLeaveHomeAlert(studentId, bus, stop, eta) {
    try {
      const notification = {
        title: '🚌 Time to Leave Home!',
        body: `Your bus is ${eta} minutes away. Leave in ${bus.walkingTime || 5} minutes to reach the stop on time.`,
        type: constants.NOTIFICATION_TYPES.LEAVE_HOME,
        busId: bus._id.toString(),
        stopId: stop._id.toString(),
        eta: eta.toString(),
        data: {
          busNumber: bus.busNumber,
          stopName: stop.stopName,
          walkingTime: bus.walkingTime || 5
        }
      };

      return await this.sendPushNotification(studentId, notification);
    } catch (error) {
      logger.error('Error sending leave home alert:', error);
      return false;
    }
  }

  /**
   * Send bus arriving soon notification
   */
  async sendBusArrivingNotification(studentId, bus, stop, eta) {
    try {
      const notification = {
        title: '🚌 Bus Arriving Soon!',
        body: `Bus ${bus.busNumber} will arrive at ${stop.stopName} in ${eta} minutes.`,
        type: constants.NOTIFICATION_TYPES.BUS_ARRIVING,
        busId: bus._id.toString(),
        stopId: stop._id.toString(),
        eta: eta.toString(),
        data: {
          busNumber: bus.busNumber,
          stopName: stop.stopName
        }
      };

      return await this.sendPushNotification(studentId, notification);
    } catch (error) {
      logger.error('Error sending bus arriving notification:', error);
      return false;
    }
  }

  /**
   * Send bus departed notification
   */
  async sendBusDepartedNotification(studentId, bus, stop) {
    try {
      const notification = {
        title: '🚌 Bus Has Departed',
        body: `Bus ${bus.busNumber} has departed from ${stop.stopName}.`,
        type: constants.NOTIFICATION_TYPES.BUS_DEPARTED,
        busId: bus._id.toString(),
        stopId: stop._id.toString(),
        data: {
          busNumber: bus.busNumber,
          stopName: stop.stopName
        }
      };

      return await this.sendPushNotification(studentId, notification);
    } catch (error) {
      logger.error('Error sending bus departed notification:', error);
      return false;
    }
  }

  /**
   * Send delay alert
   */
  async sendDelayAlert(studentId, bus, delay, reason) {
    try {
      const notification = {
        title: '⚠️ Bus Delayed',
        body: `Bus ${bus.busNumber} is delayed by ${delay} minutes${reason ? ` due to ${reason}` : ''}.`,
        type: constants.NOTIFICATION_TYPES.DELAY_ALERT,
        busId: bus._id.toString(),
        data: {
          busNumber: bus.busNumber,
          delay: delay.toString(),
          reason: reason || 'traffic'
        }
      };

      return await this.sendPushNotification(studentId, notification);
    } catch (error) {
      logger.error('Error sending delay alert:', error);
      return false;
    }
  }

  /**
   * Send campus arrival notification
   */
  async sendCampusArrivalNotification(bus) {
    try {
      // Get all students who use this bus route
      const route = await Route.findById(bus.route).populate('stops.stop');
      if (!route) return;
      
      // Find campus stop for this route
      const campusStop = route.stops.find(rs => rs.stop.isCampusStop);
      if (!campusStop) return;
      
      // Get students who have this stop as their evening stop
      const students = await User.find({
        eveningStop: campusStop.stop._id,
        'notificationPreferences.campusDepartureAlert': true
      });
      
      const notification = {
        title: '🏫 Bus Inside Campus',
        body: `Bus ${bus.busNumber} has arrived inside campus and is available for boarding.`,
        type: constants.NOTIFICATION_TYPES.TRIP_STARTED,
        busId: bus._id.toString(),
        data: {
          busNumber: bus.busNumber,
          status: 'inside_campus'
        }
      };
      
      const userIds = students.map(s => s._id);
      return await this.sendBulkNotification(userIds, notification);
    } catch (error) {
      logger.error('Error sending campus arrival notification:', error);
      return false;
    }
  }

  /**
   * Send stop arrival notification to students at that stop
   */
  async sendStopArrivalNotification(bus, stop) {
    try {
      // Get students who have this as their morning or evening stop
      const students = await User.find({
        $or: [
          { morningStop: stop._id },
          { eveningStop: stop._id }
        ],
        'notificationPreferences.push': true
      });
      
      const notification = {
        title: '🛑 Bus at Your Stop',
        body: `Bus ${bus.busNumber} has arrived at ${stop.stopName}.`,
        type: constants.NOTIFICATION_TYPES.BUS_ARRIVING,
        busId: bus._id.toString(),
        stopId: stop._id.toString(),
        data: {
          busNumber: bus.busNumber,
          stopName: stop.stopName,
          action: 'arrival'
        }
      };
      
      const userIds = students.map(s => s._id);
      return await this.sendBulkNotification(userIds, notification);
    } catch (error) {
      logger.error('Error sending stop arrival notification:', error);
      return false;
    }
  }

  /**
   * Send trip started notification
   */
  async sendTripStartedNotification(bus, tripType) {
    try {
      const route = await Route.findById(bus.route);
      if (!route) return;
      
      // Get all students enrolled in this route
      const students = await User.find({
        enrolledRoute: bus.route,
        'notificationPreferences.push': true
      });
      
      const timeOfDay = tripType === 'morning' ? 'morning' : 'evening';
      const notification = {
        title: '🚌 Trip Started',
        body: `Bus ${bus.busNumber} (${route.routeName}) has started its ${timeOfDay} trip.`,
        type: constants.NOTIFICATION_TYPES.TRIP_STARTED,
        busId: bus._id.toString(),
        data: {
          busNumber: bus.busNumber,
          routeName: route.routeName,
          tripType
        }
      };
      
      const userIds = students.map(s => s._id);
      return await this.sendBulkNotification(userIds, notification);
    } catch (error) {
      logger.error('Error sending trip started notification:', error);
      return false;
    }
  }

  /**
   * Send emergency notification to all users
   */
  async sendEmergencyNotification(message) {
    try {
      const allUsers = await User.find({
        'notificationPreferences.push': true
      }).select('_id');
      
      const notification = {
        title: '🚨 Emergency Alert',
        body: message,
        type: constants.NOTIFICATION_TYPES.EMERGENCY,
        data: {
          emergency: true,
          timestamp: new Date().toISOString()
        }
      };
      
      const userIds = allUsers.map(u => u._id);
      return await this.sendBulkNotification(userIds, notification);
    } catch (error) {
      logger.error('Error sending emergency notification:', error);
      return false;
    }
  }

  /**
   * Schedule leave home alerts for all students
   * This would be called by a cron job
   */
  async scheduleLeaveHomeAlerts() {
    try {
      // Get all active morning trips
      const activeBuses = await Bus.find({
        tripStatus: 'morning_trip',
        status: 'active'
      }).populate('route');
      
      for (const bus of activeBuses) {
        if (!bus.route) continue;
        
        const route = await Route.findById(bus.route._id).populate('stops.stop');
        
        for (const routeStop of route.stops) {
          const stop = routeStop.stop;
          
          // Calculate ETA to this stop
          const busLat = bus.currentLocation?.coordinates[1] || 0;
          const busLng = bus.currentLocation?.coordinates[0] || 0;
          const stopLat = stop.location.coordinates[1];
          const stopLng = stop.location.coordinates[0];
          
          // Simulate distance calculation
          const distance = Math.sqrt(
            Math.pow(busLat - stopLat, 2) + Math.pow(busLng - stopLng, 2)
          ) * 111000; // Approx meters
          
          const eta = Math.ceil(distance / (500 * 60)); // Approx minutes
          
          // If ETA is between 10-20 minutes, send leave home alert
          if (eta >= 10 && eta <= 20) {
            // Get students at this stop
            const students = await User.find({
              morningStop: stop._id,
              'notificationPreferences.leaveHomeAlert': true
            });
            
            for (const student of students) {
              await this.sendLeaveHomeAlert(student._id, bus, stop, eta);
              
              // Add delay between notifications
              await new Promise(resolve => setTimeout(resolve, 100));
            }
          }
        }
      }
      
      logger.info('Scheduled leave home alerts processed');
    } catch (error) {
      logger.error('Error scheduling leave home alerts:', error);
    }
  }
}

module.exports = NotificationService;