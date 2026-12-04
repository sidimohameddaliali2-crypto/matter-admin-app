import React, { createContext, useContext, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import io from 'socket.io-client';

const SocketContext = createContext();

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};

export const SocketProvider = ({ children }) => {
  const token = useSelector((state) => state.auth.token);
  const serviceOnly = useSelector((state) => state.auth.user?.serviceOnly === true);
  const [socket, setSocket] = useState(null);
  const [onlineDrivers, setOnlineDrivers] = useState([]);

  useEffect(() => {
    if (!token || serviceOnly) {
      setSocket(null);
      if (serviceOnly) setOnlineDrivers([]);
      return undefined;
    }

    const defaultSocketUrl = ['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? 'http://localhost:5000'
      : window.location.origin;
    const newSocket = io(process.env.REACT_APP_SOCKET_URL || defaultSocketUrl, {
      auth: { token }
    });

    setSocket(newSocket);

    newSocket.on('drivers:statusUpdate', (data) => {
      setOnlineDrivers(data.onlineDrivers);
    });

    newSocket.on('delivery:statusUpdate', (data) => {
      console.log('Delivery update:', data);
    });

    return () => newSocket.close();
  }, [token, serviceOnly]);

  const value = {
    socket,
    onlineDrivers
  };

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  );
};
