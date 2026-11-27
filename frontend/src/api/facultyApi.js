import api from './client';

const API_ORIGIN = import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/$/, '') : '';
const BASE_URL = `${API_ORIGIN}/api/v1`;

export const facultyApi = {
  getDashboard: () => api.get('/faculty/dashboard'),
  getTodayTimetable: () => api.get('/faculty/timetable/today'),
  getWeeklyTimetable: () => api.get('/faculty/timetable/weekly'),
  getAvailableSubstitutes: (day, periodId) =>
    api.get(`/faculty/available-substitutes?day=${encodeURIComponent(day)}&periodId=${encodeURIComponent(periodId)}`),
  requestSubstitution: (payload) => api.post('/faculty/substitution', payload),
  getSubstitutions: () => api.get('/faculty/substitutions'),
  getProfile: () => api.get('/auth/me'),
  downloadTimetablePDF: async () => {
    const token = localStorage.getItem('campus_synq_token');
    const res = await fetch(`${BASE_URL}/faculty/timetable/pdf`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to download timetable PDF.');
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Faculty_Timetable_${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
    return true;
  }
};

export default facultyApi;
