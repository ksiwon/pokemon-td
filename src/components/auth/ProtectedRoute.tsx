// src/components/auth/ProtectedRoute.tsx
import { useState, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { authService } from '../../services/AuthService';
import { User } from '../../types/multiplayer';
import { useTranslation } from '../../i18n';
import { LoadingScreen } from '../shared/scene';

export const ProtectedRoute = ({ children }: { children: JSX.Element }) => {
  const { t } = useTranslation();
  const [user, setUser] = useState<User | null>(authService.getCurrentUser());
  const [isLoading, setIsLoading] = useState(true);
  const location = useLocation();

  useEffect(() => {
    const unsubscribe = authService.onAuthStateChange((authedUser) => {
      console.log('ProtectedRoute(onAuthStateChange):', authedUser?.displayName || 'null');
      setUser(authedUser);
      setIsLoading(false);
    });
    return unsubscribe;
  }, []);

  if (isLoading) {
    console.log('ProtectedRoute: 로딩 중...');
    // 인증 확인 동안 잠깐 덮는 화면 — 앱의 다른 기다리는 화면과 같은 모양이다.
    return <LoadingScreen title={t('login.checkingUser')} zIndex={99999} />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
};