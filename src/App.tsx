import React, { useState } from 'react';
import { CustomerDashboard } from './components/CustomerDashboard.tsx';
import { LiveSyncTryView } from './components/LiveSyncTryView.tsx';
import { ManagerDashboard, type ManagerTab } from './components/ManagerDashboard.tsx';
import { PreferencesProvider } from './components/PreferencesContext.tsx';
import { RoleAuthScreen } from './components/RoleAuthScreen.tsx';
import { ShopkeeperDashboard } from './components/ShopkeeperDashboard.tsx';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import { api, setAuthToken } from './services/api.ts';
import type { AuthUser, UserRole } from './shared/types.ts';

function AppShell() {
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [liveSyncMode, setLiveSyncMode] = useState(false);
  const [managerInitialTab, setManagerInitialTab] = useState<ManagerTab>('overview');

  const handleAuthenticated = (token: string, user: AuthUser) => {
    setAuthToken(token);
    setLiveSyncMode(false);
    setManagerInitialTab('overview');
    setCurrentUser(user);
    setSelectedRole(user.role);
  };

  const handleOpenDemoReports = async () => {
    try {
      const res = await api.auth.demoLogin('manager');
      setAuthToken(res.token);
      setLiveSyncMode(false);
      setManagerInitialTab('reports');
      setCurrentUser(res.user);
      setSelectedRole('manager');
    } catch {
      setLiveSyncMode(false);
      setSelectedRole('manager');
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setLiveSyncMode(false);
    setManagerInitialTab('overview');
    setCurrentUser(null);
    setSelectedRole(null);
  };

  if (!currentUser) {
    if (liveSyncMode) {
      return (
        <LiveSyncTryView
          onBack={() => setLiveSyncMode(false)}
          onOpenReports={() => void handleOpenDemoReports()}
        />
      );
    }

    if (!selectedRole) {
      return (
        <WelcomeScreen
          onSelectRole={(role) => setSelectedRole(role)}
          onOpenLiveSync={() => setLiveSyncMode(true)}
          onOpenReports={() => void handleOpenDemoReports()}
        />
      );
    }

    return (
      <RoleAuthScreen
        role={selectedRole}
        onBack={() => setSelectedRole(null)}
        onSwitchRole={(role) => setSelectedRole(role)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (currentUser.role === 'customer') {
    return (
      <CustomerDashboard
        user={currentUser}
        onUserUpdated={(updated) => setCurrentUser(updated)}
        onLogout={handleLogout}
      />
    );
  }

  if (currentUser.role === 'manager') {
    return <ManagerDashboard user={currentUser} initialTab={managerInitialTab} onLogout={handleLogout} />;
  }

  return <ShopkeeperDashboard user={currentUser} onLogout={handleLogout} />;
}

export default function App() {
  return (
    <PreferencesProvider>
      <AppShell />
    </PreferencesProvider>
  );
}
