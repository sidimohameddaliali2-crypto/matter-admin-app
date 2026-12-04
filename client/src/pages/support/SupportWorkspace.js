import React from 'react';
import { useSelector } from 'react-redux';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import {
  idOf,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { workspaceEnabled, workspaceToolsRoot } from './navigation';
import { Load } from './common';
import Inbox from './Inbox';
import TicketDetail from './TicketDetail';
import Tickets from './Tickets';
import Settings from './Settings';
import { Knowledge, Operations, Profile, Users } from './OtherViews';
import './workspace.css';
import './ticketDesk.css';
import './serviceDesk.css';

function StaffWorkspace() {
  const me = useServiceResource('/me');
  const caps = me.data?.capabilities;
  const expectedFixture = process.env.REACT_APP_SUPPORT_FIXTURE === 'true';
  const permitted =
    caps?.view &&
    me.data?.supportWorkspace &&
    (!expectedFixture || me.data?.fictionalWorkspace === true);
  const definitions = useServiceResource(
    permitted ? '/requests/definitions' : null
  );
  const owners = useServiceResource(permitted ? '/owners' : null);
  if (me.error) return <Load state={me} />;
  if (!caps?.view)
    return (
      <>
        <Load state={me} />
        {me.data && <p>Active customer-service membership required.</p>}
        {caps?.setup && <Link to={workspaceToolsRoot + '/summary'}>Set up customer service</Link>}
      </>
    );
  if (!me.data.supportWorkspace)
    return <p role="status">Support workspace is disabled on this server.</p>;
  if (!permitted)
    return (
      <p role="alert">
        Isolated preview requires the fictional support server.
      </p>
    );
  return (
    <div className="matter-support">
      {me.data?.fictionalWorkspace && (
        <p role="status" className="desk-fixture-banner">
          Isolated preview · Fictional staff and support records
        </p>
      )}
      <Load state={definitions} />
      <Load state={owners} />
      <Routes>
        <Route index element={<Navigate to="tickets" replace />} />
        <Route
          path="tickets"
          element={
            <Tickets
              definitions={definitions.data}
              owners={owners.data?.owners}
            />
          }
        />
        <Route
          path="overview"
          element={
            <Tickets
              overview
              teamScope={caps.supervise || caps.assignRequests}
              staffId={me.data.profile?.userId}
              fictional={me.data.fictionalWorkspace}
              definitions={definitions.data}
              owners={owners.data?.owners}
            />
          }
        />
        <Route path="users" element={<Users />} />
        <Route path="users/:user_id" element={<Profile />} />
        <Route path="operations" element={<Operations />} />
        <Route path="knowledge" element={<Knowledge />} />
        <Route
          path="settings"
          element={
            <Settings
              definitions={definitions.data}
              caps={caps}
              refresh={definitions.refresh}
            />
          }
        />
        <Route
          path="inbox"
          element={
            <Inbox
              fictional={me.data.fictionalWorkspace}
              staffId={me.data.profile?.userId}
              caps={caps}
              definitions={definitions.data}
              owners={owners.data?.owners}
            />
          }
        />
        <Route
          path="tickets/:requestId"
          element={
            <TicketDetail
              definitions={definitions.data}
              owners={owners.data?.owners}
              caps={caps}
              staffId={me.data.profile?.userId}
            />
          }
        />
        <Route path="*" element={<p>Workspace page unavailable.</p>} />
      </Routes>
    </div>
  );
}
export default function SupportWorkspace() {
  const staffId = useSelector((state) => idOf(state.auth?.user));
  if (!staffId) return <p role="status">Checking staff sign-in…</p>;
  return workspaceEnabled ? (
    <StaffWorkspace key={staffId} />
  ) : (
    <p>Support workspace preview is disabled.</p>
  );
}
