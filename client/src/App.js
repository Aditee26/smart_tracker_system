import React, { useEffect, useState } from "react";
import { Container, Typography, Paper, Box, Button, CircularProgress, Alert } from "@mui/material";
import io from "socket.io-client";

const socket = io("http://localhost:5000");

function App() {
  const [connected, setConnected] = useState(false);
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    socket.on("connect", () => {
      console.log("Connected to server");
      setConnected(true);
      fetchBuses();
    });

    socket.on("disconnect", () => {
      console.log("Disconnected from server");
      setConnected(false);
    });

    const fetchBuses = async () => {
      try {
        const response = await fetch("http://localhost:5000/api/buses");
        const data = await response.json();
        setBuses(data.data);
      } catch (error) {
        console.error("Error fetching buses:", error);
      } finally {
        setLoading(false);
      }
    };

    return () => {
      socket.disconnect();
    };
  }, []);

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh">
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Container maxWidth="md">
      <Box sx={{ my: 4 }}>
        <Alert severity={connected ? "success" : "error"} sx={{ mb: 2 }}>
          Server: {connected ? "Connected" : "Disconnected"}
        </Alert>

        <Paper elevation={3} sx={{ p: 4 }}>
          <Typography variant="h4" component="h1" gutterBottom color="primary">
            🚌 College Bus Tracking System
          </Typography>

          <Typography variant="h6" gutterBottom sx={{ mt: 3 }}>
            Available Buses:
          </Typography>

          <Box sx={{ mt: 2 }}>
            {buses.map((bus) => (
              <Paper key={bus.id} sx={{ p: 2, mb: 2, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Box>
                  <Typography variant="h6">Bus {bus.busNumber}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Location: {bus.location.lat.toFixed(4)}, {bus.location.lng.toFixed(4)}
                  </Typography>
                </Box>
                <Box>
                  <Button variant="contained" size="small" color={bus.status === "active" ? "success" : "error"}>
                    {bus.status}
                  </Button>
                </Box>
              </Paper>
            ))}
          </Box>

          <Box sx={{ mt: 4, display: "flex", gap: 2 }}>
            <Button variant="contained" fullWidth>Live Map</Button>
            <Button variant="outlined" fullWidth>Notifications</Button>
            <Button variant="outlined" fullWidth>Settings</Button>
          </Box>
        </Paper>
      </Box>
    </Container>
  );
}

export default App;
