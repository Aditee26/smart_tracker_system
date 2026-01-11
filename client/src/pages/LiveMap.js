import React, { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import mapboxgl from 'mapbox-gl';
import MapboxGeocoder from '@mapbox/mapbox-gl-geocoder';
import 'mapbox-gl/dist/mapbox-gl.css';
import '@mapbox/mapbox-gl-geocoder/dist/mapbox-gl-geocoder.css';

import {
  Container,
  Paper,
  Typography,
  Box,
  Card,
  CardContent,
  Chip,
  Grid,
  IconButton,
  Fab,
  CircularProgress,
  Alert,
} from '@mui/material';
import {
  LocationOn,
  DirectionsBus,
  MyLocation,
  Refresh,
  Notifications,
  Schedule,
} from '@mui/icons-material';

import { fetchBuses, fetchNearbyBuses } from '../store/slices/busSlice';
import BusCard from '../components/BusCard';
import ETAIndicator from '../components/ETAIndicator';

mapboxgl.accessToken = process.env.REACT_APP_MAPBOX_TOKEN;

const LiveMap = () => {
  const dispatch = useDispatch();
  const {
    buses,
    busLocations,
    loading,
    error,
    socketConnected,
  } = useSelector((state) => state.bus);

  const mapContainer = useRef(null);
  const map = useRef(null);
  const markers = useRef({});
  const [userLocation, setUserLocation] = useState(null);
  const [selectedBus, setSelectedBus] = useState(null);
  const [mapStyle, setMapStyle] = useState('mapbox://styles/mapbox/streets-v11');
  const [viewMode, setViewMode] = useState('all'); // 'all', 'nearby', 'campus'

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: mapStyle,
      center: [77.2090, 28.6139], // Default: Delhi
      zoom: 12,
    });

    // Add navigation controls
    map.current.addControl(new mapboxgl.NavigationControl(), 'top-right');

    // Add geolocation control
    map.current.addControl(
      new mapboxgl.GeolocateControl({
        positionOptions: {
          enableHighAccuracy: true,
        },
        trackUserLocation: true,
        showUserLocation: true,
      }),
      'top-right'
    );

    // Add geocoder
    const geocoder = new MapboxGeocoder({
      accessToken: mapboxgl.accessToken,
      mapboxgl: mapboxgl,
      placeholder: 'Search for location...',
      marker: false,
    });

    map.current.addControl(geocoder, 'top-left');

    // Add scale control
    map.current.addControl(new mapboxgl.ScaleControl(), 'bottom-left');

    // Cleanup on unmount
    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, []);

  // Fetch buses on mount
  useEffect(() => {
    dispatch(fetchBuses());
    
    // Request user location
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          setUserLocation({ lat: latitude, lng: longitude });
          
          // Center map on user location
          if (map.current) {
            map.current.flyTo({
              center: [longitude, latitude],
              zoom: 14,
            });
          }
          
          // Fetch nearby buses
          dispatch(fetchNearbyBuses({ lat: latitude, lng: longitude, maxDistance: 5000 }));
        },
        (error) => {
          console.error('Error getting location:', error);
        },
        {
          enableHighAccuracy: true,
          timeout: 5000,
          maximumAge: 0,
        }
      );
    }
  }, [dispatch]);

  // Update bus markers on map
  useEffect(() => {
    if (!map.current || !buses.length) return;

    // Clear existing markers
    Object.values(markers.current).forEach(marker => marker.remove());
    markers.current = {};

    // Add markers for each bus
    buses.forEach((bus) => {
      if (!bus.currentLocation?.coordinates) return;

      const [lng, lat] = bus.currentLocation.coordinates;
      
      // Create marker element
      const el = document.createElement('div');
      el.className = 'bus-marker';
      el.innerHTML = `
        <div class="bus-marker-inner" style="
          background: ${bus.route?.color || '#3b82f6'};
          border: 2px solid white;
          border-radius: 50%;
          width: 24px;
          height: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-weight: bold;
          font-size: 12px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.3);
          cursor: pointer;
          transform: rotate(${bus.heading || 0}deg);
        ">
          <span>${bus.busNumber?.slice(-2) || 'B'}</span>
        </div>
      `;

      // Create marker
      const marker = new mapboxgl.Marker(el)
        .setLngLat([lng, lat])
        .addTo(map.current);

      // Add click event
      el.addEventListener('click', () => {
        setSelectedBus(bus);
        
        // Center map on bus
        map.current.flyTo({
          center: [lng, lat],
          zoom: 15,
        });
      });

      // Store marker reference
      markers.current[bus._id] = marker;
    });

    // Add popup for selected bus
    if (selectedBus && selectedBus.currentLocation?.coordinates) {
      const [lng, lat] = selectedBus.currentLocation.coordinates;
      
      const popup = new mapboxgl.Popup({ offset: 25 })
        .setLngLat([lng, lat])
        .setHTML(`
          <div style="padding: 8px;">
            <h3 style="margin: 0 0 8px 0;">Bus ${selectedBus.busNumber}</h3>
            <p style="margin: 0 0 4px 0;">
              <strong>Status:</strong> ${selectedBus.tripStatus || 'Idle'}
            </p>
            <p style="margin: 0 0 4px 0;">
              <strong>Speed:</strong> ${selectedBus.speed || 0} km/h
            </p>
            <p style="margin: 0;">
              <strong>Last Updated:</strong> ${new Date(selectedBus.lastUpdated).toLocaleTimeString()}
            </p>
          </div>
        `)
        .addTo(map.current);
    }

  }, [buses, selectedBus]);

  // Update marker positions in real-time
  useEffect(() => {
    Object.entries(busLocations).forEach(([busId, data]) => {
      const marker = markers.current[busId];
      if (marker && data.location) {
        marker.setLngLat([data.location.lng, data.location.lat]);
        
        // Update rotation if heading exists
        const markerEl = marker.getElement();
        const innerEl = markerEl.querySelector('.bus-marker-inner');
        if (innerEl && data.location.heading !== undefined) {
          innerEl.style.transform = `rotate(${data.location.heading}deg)`;
        }
      }
    });
  }, [busLocations]);

  // Filter buses based on view mode
  const filteredBuses = React.useMemo(() => {
    if (viewMode === 'nearby' && userLocation) {
      return buses.filter(bus => {
        if (!bus.currentLocation?.coordinates) return false;
        
        const [lng, lat] = bus.currentLocation.coordinates;
        const distance = getDistance(
          userLocation.lat,
          userLocation.lng,
          lat,
          lng
        );
        
        return distance < 5; // Within 5km
      });
    } else if (viewMode === 'campus') {
      return buses.filter(bus => bus.isInsideCampus);
    }
    
    return buses;
  }, [buses, viewMode, userLocation]);

  // Calculate distance between two coordinates (simplified)
  const getDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const handleRefresh = () => {
    dispatch(fetchBuses());
    if (userLocation) {
      dispatch(fetchNearbyBuses({
        lat: userLocation.lat,
        lng: userLocation.lng,
        maxDistance: 5000,
      }));
    }
  };

  const handleCenterOnUser = () => {
    if (userLocation && map.current) {
      map.current.flyTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: 15,
      });
    }
  };

  if (loading && !buses.length) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="80vh">
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      <Grid container spacing={3}>
        {/* Left sidebar - Bus list */}
        <Grid item xs={12} md={4}>
          <Paper sx={{ p: 3, mb: 3, height: 'calc(100vh - 120px)', overflow: 'auto' }}>
            <Box display="flex" justifyContent="space-between" alignItems="center" mb={3}>
              <Typography variant="h5" fontWeight="bold">
                Live Bus Tracker
              </Typography>
              
              <Box>
                <Chip
                  label={socketConnected ? 'Live' : 'Offline'}
                  color={socketConnected ? 'success' : 'error'}
                  size="small"
                  sx={{ mr: 1 }}
                />
                
                <IconButton onClick={handleRefresh} size="small">
                  <Refresh />
                </IconButton>
              </Box>
            </Box>

            {/* View mode selector */}
            <Box display="flex" gap={1} mb={3}>
              <Chip
                label="All Buses"
                color={viewMode === 'all' ? 'primary' : 'default'}
                onClick={() => setViewMode('all')}
                clickable
              />
              <Chip
                label="Near Me"
                color={viewMode === 'nearby' ? 'primary' : 'default'}
                onClick={() => setViewMode('nearby')}
                clickable
              />
              <Chip
                label="In Campus"
                color={viewMode === 'campus' ? 'primary' : 'default'}
                onClick={() => setViewMode('campus')}
                clickable
              />
            </Box>

            {/* Bus list */}
            {filteredBuses.length === 0 ? (
              <Alert severity="info">
                No buses found for current filter.
              </Alert>
            ) : (
              <Box>
                {filteredBuses.map((bus) => (
                  <BusCard
                    key={bus._id}
                    bus={bus}
                    isSelected={selectedBus?._id === bus._id}
                    onClick={() => setSelectedBus(bus)}
                    showETA={true}
                  />
                ))}
              </Box>
            )}

            {/* User location info */}
            {userLocation && (
              <Paper variant="outlined" sx={{ p: 2, mt: 3 }}>
                <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                  Your Location
                </Typography>
                <Typography variant="body2">
                  📍 {userLocation.lat.toFixed(6)}, {userLocation.lng.toFixed(6)}
                </Typography>
              </Paper>
            )}
          </Paper>
        </Grid>

        {/* Right side - Map */}
        <Grid item xs={12} md={8}>
          <Paper sx={{ height: 'calc(100vh - 120px)', position: 'relative' }}>
            <div
              ref={mapContainer}
              style={{
                width: '100%',
                height: '100%',
                borderRadius: '8px',
              }}
            />
            
            {/* Map controls */}
            <Box position="absolute" top={16} right={16} display="flex" flexDirection="column" gap={1}>
              <Fab
                size="small"
                color="primary"
                onClick={handleCenterOnUser}
                disabled={!userLocation}
              >
                <MyLocation />
              </Fab>
              
              <Fab
                size="small"
                color="secondary"
                onClick={handleRefresh}
              >
                <Refresh />
              </Fab>
            </Box>

            {/* Selected bus info */}
            {selectedBus && (
              <Paper
                sx={{
                  position: 'absolute',
                  bottom: 16,
                  left: 16,
                  right: 16,
                  p: 2,
                }}
                elevation={3}
              >
                <Box display="flex" justifyContent="space-between" alignItems="flex-start">
                  <Box>
                    <Typography variant="h6" gutterBottom>
                      Bus {selectedBus.busNumber}
                    </Typography>
                    
                    <Box display="flex" gap={2} flexWrap="wrap">
                      <Chip
                        icon={<DirectionsBus />}
                        label={selectedBus.tripStatus || 'Idle'}
                        color={
                          selectedBus.tripStatus === 'morning_trip' ? 'primary' :
                          selectedBus.tripStatus === 'evening_trip' ? 'secondary' : 'default'
                        }
                        size="small"
                      />
                      
                      <Chip
                        icon={<LocationOn />}
                        label={
                          selectedBus.isInsideCampus ? 'Inside Campus' : 'On Route'
                        }
                        color={selectedBus.isInsideCampus ? 'success' : 'default'}
                        size="small"
                      />
                      
                      <Chip
                        icon={<Schedule />}
                        label={`${selectedBus.speed || 0} km/h`}
                        size="small"
                      />
                    </Box>
                  </Box>
                  
                  <ETAIndicator busId={selectedBus._id} />
                </Box>
                
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Last updated: {new Date(selectedBus.lastUpdated).toLocaleTimeString()}
                </Typography>
              </Paper>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Container>
  );
};

export default LiveMap;