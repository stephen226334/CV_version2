import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  TrendingUp,
  Users,
  Clock,
  BookOpen,
  Layers,
  Search,
  Filter,
  RefreshCw,
  Eye,
  X,
  Award,
  ChevronDown,
  Info,
  Calendar,
  MapPin,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import deanApi from '../../api/dean';
import useRealtimeEvents from '../../hooks/useRealtimeEvents';
import { useToast } from '../../context/ToastContext';

export const DeanFacultyWorkloadPage = () => {
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [workloadData, setWorkloadData] = useState({
    summary: {
      totalFaculty: 0,
      totalWeeklyHours: 0,
      avgWeeklyHours: 0,
      highestWorkloadFaculty: null,
      lowestWorkloadFaculty: null
    },
    facultyWorkloads: [],
    chartData: []
  });

  // Filters
  const [search, setSearch] = useState('');
  const [selectedSemester, setSelectedSemester] = useState('ALL');
  const [selectedSection, setSelectedSection] = useState('ALL');
  const [selectedDepartment, setSelectedDepartment] = useState('ALL');

  // Filter option lists
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);

  // Detail Modal State
  const [selectedFacultyId, setSelectedFacultyId] = useState(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [facultyDetail, setFacultyDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Load filter options
  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [semRes, secRes] = await Promise.all([
          deanApi.getSemesterList(),
          deanApi.getSectionList()
        ]);
        setSemesters(semRes.data || []);
        setSections(secRes.data || []);
      } catch (err) {
        console.error('Failed to load filter options:', err);
      }
    };
    loadOptions();
  }, []);

  // Fetch Workload Report
  const fetchWorkload = useCallback(async () => {
    try {
      setLoading(true);
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (selectedSemester !== 'ALL') params.semesterId = selectedSemester;
      if (selectedSection !== 'ALL') params.sectionId = selectedSection;
      if (selectedDepartment !== 'ALL') params.department = selectedDepartment;

      const res = await deanApi.getFacultyWorkload(params);
      if (res.success && res.data) {
        setWorkloadData(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch faculty workload report:', err);
      showToast('Failed to load faculty workload report.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, selectedSemester, selectedSection, selectedDepartment, showToast]);

  useEffect(() => {
    fetchWorkload();
  }, [fetchWorkload]);

  // Real-time Event Listener
  useRealtimeEvents(fetchWorkload, {
    endpoint: '/api/v1/dean/events',
    onReconnect: fetchWorkload
  });

  // Open Faculty Details Modal
  const handleOpenDetails = async (facultyId) => {
    setSelectedFacultyId(facultyId);
    setDetailModalOpen(true);
    try {
      setDetailLoading(true);
      const res = await deanApi.getFacultyWorkloadDetails(facultyId);
      if (res.success && res.data) {
        setFacultyDetail(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch faculty workload details:', err);
      showToast('Failed to load detailed workload for faculty.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCloseDetails = () => {
    setDetailModalOpen(false);
    setFacultyDetail(null);
    setSelectedFacultyId(null);
  };

  const summary = workloadData.summary || {};
  const facultyWorkloads = workloadData.facultyWorkloads || [];
  const chartData = workloadData.chartData || [];

  // Compute maximum hours for proportional chart width
  const maxChartHours = useMemo(() => {
    if (!chartData || chartData.length === 0) return 20;
    const max = Math.max(...chartData.map((d) => d.totalHours || 0));
    return Math.max(max, 20);
  }, [chartData]);

  return (
    <div className="dp-workload-page">
      {/* Page Header */}
      <div className="dp-workload-header">
        <div>
          <h1 className="dp-page-title">Faculty Weekly Workload</h1>
          <p className="dp-page-subtitle">
            Enterprise workload tracking, teaching session metrics, and theory vs. practical hour distribution
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="dp-btn-secondary"
            onClick={fetchWorkload}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Top 5 Metric Cards */}
      <div className="dp-metrics-row">
        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#eff6ff', color: '#1e40af' }}>
            <Users size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Total Faculty</span>
            <span className="dp-stat-value">{summary.totalFaculty || 0}</span>
            <span className="dp-stat-hint">Active teaching faculty</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#f0fdf4', color: '#16a34a' }}>
            <Clock size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Total Assigned Hours</span>
            <span className="dp-stat-value">{summary.totalWeeklyHours || 0} <span style={{ fontSize: '1rem', fontWeight: 500 }}>hrs</span></span>
            <span className="dp-stat-hint">Across all weekly timetable slots</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#faf5ff', color: '#7c3aed' }}>
            <TrendingUp size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Average Weekly Hours</span>
            <span className="dp-stat-value">{summary.avgWeeklyHours || 0} <span style={{ fontSize: '1rem', fontWeight: 500 }}>hrs/fac</span></span>
            <span className="dp-stat-hint">Target: 16 - 20 hrs/week</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#fffbeb', color: '#b45309' }}>
            <Award size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Highest Workload</span>
            <span className="dp-stat-value" style={{ fontSize: '1.25rem' }}>
              {summary.highestWorkloadFaculty?.name ? summary.highestWorkloadFaculty.name : '—'}
            </span>
            <span className="dp-stat-hint" style={{ color: '#b45309', fontWeight: 600 }}>
              {summary.highestWorkloadFaculty?.hours ? `${summary.highestWorkloadFaculty.hours} hrs/week` : 'None'}
            </span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#f1f5f9', color: '#475569' }}>
            <Award size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Lowest Workload</span>
            <span className="dp-stat-value" style={{ fontSize: '1.25rem' }}>
              {summary.lowestWorkloadFaculty?.name ? summary.lowestWorkloadFaculty.name : '—'}
            </span>
            <span className="dp-stat-hint" style={{ color: '#475569', fontWeight: 600 }}>
              {summary.lowestWorkloadFaculty?.hours !== undefined ? `${summary.lowestWorkloadFaculty.hours} hrs/week` : 'None'}
            </span>
          </div>
        </div>
      </div>

      {/* Visual Workload Distribution Chart */}
      <div className="dp-panel-card" style={{ marginBottom: '24px' }}>
        <div className="dp-panel-header">
          <div>
            <h3 className="dp-panel-title">Faculty Workload Comparison (Weekly Teaching Hours)</h3>
            <p className="dp-panel-subtitle">Visual distribution distinguishing Classroom Theory vs. Laboratory Practicals</p>
          </div>
          <div className="dp-legend-row">
            <span className="dp-legend-item">
              <span className="dp-legend-dot" style={{ background: '#1e40af' }}></span>
              <span>Theory Hours</span>
            </span>
            <span className="dp-legend-item">
              <span className="dp-legend-dot" style={{ background: '#10b981' }}></span>
              <span>Practical Hours</span>
            </span>
          </div>
        </div>

        <div className="dp-chart-container">
          {chartData.length === 0 ? (
            <div className="dp-empty-text">No faculty workload data available for comparison.</div>
          ) : (
            <div className="dp-bar-chart-list">
              {chartData.map((item, idx) => {
                const total = item.totalHours || 0;
                const theory = item.theoryHours || 0;
                const practical = item.practicalHours || 0;
                const theoryPct = total > 0 ? (theory / maxChartHours) * 100 : 0;
                const practicalPct = total > 0 ? (practical / maxChartHours) * 100 : 0;

                return (
                  <div key={idx} className="dp-bar-row">
                    <div className="dp-bar-label" title={item.name}>
                      <span className="dp-bar-name">{item.name}</span>
                      <span className="dp-bar-code">{item.code}</span>
                    </div>
                    <div className="dp-bar-track">
                      <div
                        className="dp-bar-segment theory"
                        style={{ width: `${theoryPct}%` }}
                        title={`Theory: ${theory} hrs`}
                      />
                      <div
                        className="dp-bar-segment practical"
                        style={{ width: `${practicalPct}%` }}
                        title={`Practical: ${practical} hrs`}
                      />
                    </div>
                    <div className="dp-bar-total">
                      <strong>{total}</strong> hrs
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="dp-filter-card">
        <div className="dp-filter-grid">
          {/* Search */}
          <div className="dp-search-field">
            <Search size={16} className="dp-field-icon" />
            <input
              type="text"
              placeholder="Search faculty name, code, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="dp-input"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} className="dp-field-clear">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Semester Filter */}
          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            className="dp-select"
          >
            <option value="ALL">All Semesters</option>
            {semesters.map((s) => (
              <option key={s._id} value={s._id}>{s.name}</option>
            ))}
          </select>

          {/* Section Filter */}
          <select
            value={selectedSection}
            onChange={(e) => setSelectedSection(e.target.value)}
            className="dp-select"
          >
            <option value="ALL">All Class Sections</option>
            {sections.map((sec) => (
              <option key={sec._id} value={sec._id}>{sec.name}</option>
            ))}
          </select>

          {/* Department Filter */}
          <select
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
            className="dp-select"
          >
            <option value="ALL">All Departments</option>
            <option value="Computer Science">Computer Science</option>
          </select>
        </div>
      </div>

      {/* Overview Workload Table */}
      <div className="dp-table-card">
        <div className="dp-table-header-row">
          <h3 className="dp-panel-title">Faculty Teaching Allocations Overview</h3>
          <span className="dp-table-badge">{facultyWorkloads.length} Records</span>
        </div>

        <div className="dp-table-container">
          <table className="dp-table">
            <thead>
              <tr>
                <th>FACULTY MEMBER</th>
                <th>FACULTY ID</th>
                <th>DEPARTMENT</th>
                <th>TOTAL WEEKLY HOURS</th>
                <th>THEORY</th>
                <th>PRACTICAL</th>
                <th>CLASSES</th>
                <th>SUBJECTS</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', padding: '40px 0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      <RefreshCw size={20} className="animate-spin" style={{ color: 'var(--dp-primary)' }} />
                      <span>Loading faculty workload records...</span>
                    </div>
                  </td>
                </tr>
              ) : facultyWorkloads.length === 0 ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--dp-secondary)' }}>
                    No faculty found matching the specified filters.
                  </td>
                </tr>
              ) : (
                facultyWorkloads.map((fac) => (
                  <tr
                    key={fac._id}
                    className="dp-clickable-row"
                    onClick={() => handleOpenDetails(fac._id)}
                  >
                    <td>
                      <div className="dp-faculty-cell">
                        <div className="dp-avatar">
                          {fac.fullName?.charAt(0)?.toUpperCase() || 'F'}
                        </div>
                        <div>
                          <span className="dp-faculty-name">{fac.fullName}</span>
                          <span className="dp-faculty-sub">{fac.designation}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="dp-code-badge">{fac.facultyId}</span>
                    </td>
                    <td>
                      <span style={{ fontSize: '0.85rem', color: 'var(--dp-secondary)' }}>
                        {fac.department || 'Computer Science'}
                      </span>
                    </td>
                    <td>
                      <span className="dp-hours-badge total">
                        {fac.totalHours} hrs
                      </span>
                    </td>
                    <td>
                      <span className="dp-hours-badge theory">
                        {fac.theoryHours} hrs
                      </span>
                    </td>
                    <td>
                      <span className="dp-hours-badge practical">
                        {fac.practicalHours} hrs
                      </span>
                    </td>
                    <td>
                      <span className="dp-count-chip" title={fac.assignedClassNames?.join(', ')}>
                        {fac.assignedClassesCount} classes
                      </span>
                    </td>
                    <td>
                      <span className="dp-count-chip" title={fac.assignedSubjectNames?.join(', ')}>
                        {fac.assignedSubjectsCount} courses
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="dp-inspect-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDetails(fac._id);
                        }}
                      >
                        <Eye size={14} />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Faculty Workload Details Modal */}
      {detailModalOpen && (
        <div className="dp-modal-overlay" onClick={handleCloseDetails}>
          <div
            className="dp-modal-container"
            style={{ maxWidth: '960px' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="dp-modal-header">
              <div>
                <h2 className="dp-modal-title">
                  {facultyDetail?.faculty?.fullName || 'Faculty Member Workload Details'}
                </h2>
                <div style={{ display: 'flex', gap: '10px', marginTop: '4px', alignItems: 'center' }}>
                  <span className="dp-code-badge">{facultyDetail?.faculty?.facultyId}</span>
                  <span style={{ color: 'var(--dp-secondary)', fontSize: '0.85rem' }}>
                    {facultyDetail?.faculty?.designation} • {facultyDetail?.faculty?.department}
                  </span>
                  <span style={{ color: 'var(--dp-muted)', fontSize: '0.85rem' }}>
                    {facultyDetail?.faculty?.officialEmail}
                  </span>
                </div>
              </div>
              <button type="button" className="dp-modal-close" onClick={handleCloseDetails}>
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="dp-modal-body">
              {detailLoading ? (
                <div style={{ textAlign: 'center', padding: '60px 0' }}>
                  <RefreshCw size={28} className="animate-spin" style={{ color: 'var(--dp-primary)', margin: '0 auto 12px auto' }} />
                  <span>Loading teaching allocation breakdown...</span>
                </div>
              ) : !facultyDetail ? (
                <div className="dp-empty-text">No detailed allocation data available.</div>
              ) : (
                <>
                  {/* Summary Stat Chips */}
                  <div className="dp-detail-stats-row">
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Total Workload</span>
                      <span className="dp-detail-stat-val" style={{ color: '#1e40af' }}>
                        {facultyDetail.summary?.totalHours || 0} hrs/week
                      </span>
                    </div>
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Theory Hours</span>
                      <span className="dp-detail-stat-val" style={{ color: '#2563eb' }}>
                        {facultyDetail.summary?.theoryHours || 0} hrs
                      </span>
                    </div>
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Practical Hours</span>
                      <span className="dp-detail-stat-val" style={{ color: '#10b981' }}>
                        {facultyDetail.summary?.practicalHours || 0} hrs
                      </span>
                    </div>
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Teaching Sessions</span>
                      <span className="dp-detail-stat-val">
                        {facultyDetail.summary?.sessionCount || 0} slots
                      </span>
                    </div>
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Distinct Classes</span>
                      <span className="dp-detail-stat-val">
                        {facultyDetail.summary?.assignedClassesCount || 0}
                      </span>
                    </div>
                    <div className="dp-detail-stat-box">
                      <span className="dp-detail-stat-label">Subjects</span>
                      <span className="dp-detail-stat-val">
                        {facultyDetail.summary?.assignedSubjectsCount || 0}
                      </span>
                    </div>
                  </div>

                  {/* Calculation Explanation Box */}
                  <div className="dp-calc-explanation-box">
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <Info size={18} style={{ color: '#1e40af', flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong style={{ display: 'block', marginBottom: '2px', color: '#1e40af' }}>
                          Calculation Methodology
                        </strong>
                        <span style={{ fontSize: '0.85rem', color: '#334155', lineHeight: 1.5 }}>
                          {facultyDetail.calculationExplanation}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Allocation Table */}
                  <div style={{ marginTop: '20px' }}>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 10px 0', color: 'var(--dp-text)' }}>
                      Weekly Teaching Schedule & Timetable Slots ({facultyDetail.allocations?.length || 0})
                    </h4>
                    <div className="dp-table-container">
                      <table className="dp-table">
                        <thead>
                          <tr>
                            <th>DAY</th>
                            <th>PERIOD</th>
                            <th>TIME RANGE</th>
                            <th>SUBJECT</th>
                            <th>TYPE</th>
                            <th>CLASS / SECTION</th>
                            <th>ROOM</th>
                            <th>HOURS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {facultyDetail.allocations?.length === 0 ? (
                            <tr>
                              <td colSpan="8" style={{ textAlign: 'center', padding: '24px 0', color: 'var(--dp-secondary)' }}>
                                No teaching sessions currently scheduled in the master timetable.
                              </td>
                            </tr>
                          ) : (
                            facultyDetail.allocations.map((slot, i) => (
                              <tr key={slot._id || i}>
                                <td>
                                  <span style={{ fontWeight: 600 }}>{slot.day}</span>
                                </td>
                                <td>
                                  <span className="dp-period-badge">{slot.period}</span>
                                </td>
                                <td>
                                  <span style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--dp-secondary)' }}>
                                    {slot.time}
                                  </span>
                                </td>
                                <td>
                                  <span style={{ fontWeight: 600 }}>{slot.subject}</span>
                                  {slot.subjectCode && (
                                    <span className="dp-code-chip" style={{ marginLeft: '6px' }}>
                                      {slot.subjectCode}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span className={`dp-type-pill ${slot.subjectType?.toLowerCase()}`}>
                                    {slot.subjectType}
                                  </span>
                                </td>
                                <td>
                                  <span style={{ fontSize: '0.85rem' }}>{slot.class}</span>
                                </td>
                                <td>
                                  <span style={{ fontWeight: 600 }}>{slot.room}</span>
                                  <span style={{ fontSize: '0.75rem', color: 'var(--dp-muted)', display: 'block' }}>
                                    {slot.roomType}
                                  </span>
                                </td>
                                <td>
                                  <span style={{ fontWeight: 700, color: '#1e40af' }}>
                                    {slot.hours} hrs
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="dp-modal-footer">
              <button type="button" className="dp-btn-secondary" onClick={handleCloseDetails}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeanFacultyWorkloadPage;
