import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, clearAuthToken } from '../lib/api';

export interface TeacherUser {
  role: 'teacher';
  id: number;
  teacherId: string;
  name: string;
  instituteName: string;
  subjects: string;
  email: string;
  phone: string;
}

export interface StudentUser {
  role: 'student';
  id: number;
  studentId: string;
  name: string;
  batchId: number | null;
  batchName: string;
  batchCode: string;
  instituteName: string;
  teacherName: string;
  admissionDate: string;
}

export type AuthUser = TeacherUser | StudentUser;

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refreshUser: async () => {},
  setUser: () => {},
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      clearAuthToken();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
