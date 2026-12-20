import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { ROLE_PATHS } from './lib/format';
import { LoadingBlock } from './components/ui';

import Landing from './pages/Landing';
import Donate from './pages/Donate';
import Login from './pages/Login';
import AdminDashboard from './pages/AdminDashboard';
import CollectionDashboard from './pages/CollectionDashboard';
import ShelterDashboard from './pages/ShelterDashboard';
import VolunteerHome from './pages/volunteer/VolunteerHome';
import VolunteerPickup from './pages/volunteer/VolunteerPickup';
import VolunteerNeeds from './pages/volunteer/VolunteerNeeds';
import VolunteerDeliveries from './pages/volunteer/VolunteerDeliveries';
import NotFound from './pages/NotFound';
import Credits from './pages/Credits';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function RequireRole({ roles, children }) {
  const { user, booting } = useAuth();

  if (booting) return <LoadingBlock label="Restoring your session" />;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={ROLE_PATHS[user.role] || '/'} replace />;
  return children;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/login" element={<Login />} />
        <Route path="/credits" element={<Credits />} />
        <Route
          path="/admin"
          element={
            <RequireRole roles={['ADMIN']}>
              <AdminDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/collection"
          element={
            <RequireRole roles={['COLLECTION_MANAGER']}>
              <CollectionDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/shelter"
          element={
            <RequireRole roles={['SHELTER_MANAGER']}>
              <ShelterDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/volunteer"
          element={
            <RequireRole roles={['VOLUNTEER']}>
              <VolunteerHome />
            </RequireRole>
          }
        />
        <Route
          path="/volunteer/pickup"
          element={
            <RequireRole roles={['VOLUNTEER']}>
              <VolunteerPickup />
            </RequireRole>
          }
        />
        <Route
          path="/volunteer/needs"
          element={
            <RequireRole roles={['VOLUNTEER']}>
              <VolunteerNeeds />
            </RequireRole>
          }
        />
        <Route
          path="/volunteer/deliveries"
          element={
            <RequireRole roles={['VOLUNTEER']}>
              <VolunteerDeliveries />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
