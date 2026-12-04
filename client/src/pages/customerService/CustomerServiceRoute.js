import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import CustomerService from './CustomerService';
import { customerServiceRedirect, workspaceToolsRoot } from '../support/navigation';

export default function CustomerServiceRoute() {
  const location = useLocation();
  const destination = customerServiceRedirect(location);
  if (destination) return <Navigate to={destination} replace />;
  return <CustomerService tools={location.pathname.startsWith(workspaceToolsRoot)} />;
}
