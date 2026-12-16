import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoadingState } from './components/UI';
import { LandingPage } from './pages/LandingPage';
import { StudentAuthPage, TeacherAuthPage } from './pages/AuthPages';
import { TeacherLayout } from './pages/teacher/TeacherLayout';
import { OverviewPage } from './pages/teacher/OverviewPage';
import { BatchesPage } from './pages/teacher/BatchesPage';
import { StudentsPage } from './pages/teacher/StudentsPage';
import { AttendancePage } from './pages/teacher/AttendancePage';
import { ExamsPage } from './pages/teacher/ExamsPage';
import { PerformancePage } from './pages/teacher/PerformancePage';
import { RankingsPage } from './pages/teacher/RankingsPage';
import { RoutineNoticesPage } from './pages/teacher/RoutineNoticesPage';
import { FeesPage } from './pages/teacher/FeesPage';
import { AnalyticsReportsPage } from './pages/teacher/AnalyticsReportsPage';
import { StudentDashboard } from './pages/student/StudentDashboard';

const ProtectedRoute: React.FC<{ role: 'teacher' | 'student'; children: React.ReactNode }> = ({ role, children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <LoadingState message="Verifying secure session..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to={role === 'teacher' ? '/login/teacher' : '/login/student'} replace />;
  }
  if (user.role !== role) {
    return <Navigate to={user.role === 'teacher' ? '/teacher' : '/student'} replace />;
  }
  return <>{children}</>;
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login/teacher" element={<TeacherAuthPage />} />
            <Route path="/login/student" element={<StudentAuthPage />} />

            <Route
              path="/teacher"
              element={
                <ProtectedRoute role="teacher">
                  <TeacherLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<OverviewPage />} />
              <Route path="batches" element={<BatchesPage />} />
              <Route path="students" element={<StudentsPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="exams" element={<ExamsPage />} />
              <Route path="performance" element={<PerformancePage />} />
              <Route path="rankings" element={<RankingsPage />} />
              <Route path="routines-notices" element={<RoutineNoticesPage />} />
              <Route path="fees" element={<FeesPage />} />
              <Route path="analytics" element={<AnalyticsReportsPage />} />
            </Route>

            <Route
              path="/student"
              element={
                <ProtectedRoute role="student">
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
