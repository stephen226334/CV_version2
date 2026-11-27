import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Calendar,
  Filter,
  Clock,
  MapPin,
  Users,
  BookOpen,
  Loader2,
  Edit2,
  Plus,
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  Save,
  RotateCcw
} from 'lucide-react';
import deanApi from '../../api/dean';
import { formatAcademicSection, formatAcademicStatus } from '../../utils/academicFormatter';
import useRealtimeEvents from '../../hooks/useRealtimeEvents';
import { sortTimetableEntries, formatPeriodTimeRange } from '../../utils/timetableSort';
import { useToast } from '../../context/ToastContext';

export const DeanTimetablePage = () => {
  const { openEntityDrawer } = useOutletContext() || {};
  const { showToast } = useToast();

  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const [selectedDay, setSelectedDay] = useState('Monday');
  const [timetableEntries, setTimetableEntries] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [classrooms, setClassrooms] = useState([]);
  const [labs, setLabs] = useState([]);
  const [auditoriums, setAuditoriums] = useState([]);
  const [periods, setPeriods] = useState([]);

  const [selectedSemester, setSelectedSemester] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
  const [selectedFaculty, setSelectedFaculty] = useState('');

  // Modal State for Slot Editing / Creation
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [isNewSlot, setIsNewSlot] = useState(false);
  const [savingSlot, setSavingSlot] = useState(false);
  const [conflictError, setConflictError] = useState(null);

  // Slot Form State
  const [formData, setFormData] = useState({
    day: 'Monday',
    period: '',
    semester: '',
    section: '',
    subject: '',
    faculty: '',
    roomType: 'Classroom',
    roomId: '',
    allowCombinedClass: false
  });

  // Load master data filters & entity options
  useEffect(() => {
    const loadFilters = async () => {
      try {
        const res = await deanApi.getTimetableFilters();
        if (res.success && res.data) {
          const d = res.data;
          setSemesters(d.semesters || []);
          setSections(d.sections || []);
          setFacultyList(d.faculty || []);
          setSubjects(d.subjects || []);
          setClassrooms(d.classrooms || []);
          setLabs(d.labs || []);
          setAuditoriums(d.auditoriums || []);
          setPeriods(d.periods || []);
        }
      } catch (err) {
        console.error('Failed to load timetable filters:', err);
      }
    };
    loadFilters();
  }, []);

  const fetchTimetable = useCallback(async () => {
    try {
      setLoading(true);
      const params = { day: selectedDay };
      if (selectedSemester) params.semesterId = selectedSemester;
      if (selectedSection) params.sectionId = selectedSection;
      if (selectedFaculty) params.facultyId = selectedFaculty;

      const res = await deanApi.getMasterTimetable(params);
      setTimetableEntries(sortTimetableEntries(res.data || []));
    } catch (err) {
      console.error('Failed to load master timetable:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedDay, selectedSemester, selectedSection, selectedFaculty]);

  useEffect(() => {
    fetchTimetable();
  }, [fetchTimetable]);

  const handleRealtimeSync = useCallback(() => {
    fetchTimetable();
  }, [fetchTimetable]);

  // Real-time Event Listener for instant timetable refresh
  useRealtimeEvents(handleRealtimeSync, {
    endpoint: '/api/v1/dean/events',
    onReconnect: handleRealtimeSync
  });

  // Filter sections by selected semester
  const availableSections = useMemo(() => {
    if (!formData.semester) return sections;
    return sections.filter((sec) => sec.semester?._id === formData.semester || sec.semester === formData.semester);
  }, [sections, formData.semester]);

  // Filter subjects by selected semester
  const availableSubjects = useMemo(() => {
    if (!formData.semester) return subjects;
    return subjects.filter((sub) => sub.semester?._id === formData.semester || sub.semester === formData.semester);
  }, [subjects, formData.semester]);

  // Available rooms based on roomType
  const availableRooms = useMemo(() => {
    if (formData.roomType === 'Classroom') return classrooms;
    if (formData.roomType === 'Lab') return labs;
    if (formData.roomType === 'Auditorium') return auditoriums;
    return classrooms;
  }, [formData.roomType, classrooms, labs, auditoriums]);

  // Open Edit Slot Modal
  const handleOpenEditSlot = (entry) => {
    setEditingEntry(entry);
    setIsNewSlot(false);
    setConflictError(null);

    setFormData({
      day: entry.day,
      period: entry.period?._id || entry.period,
      semester: entry.semester?._id || entry.semester,
      section: entry.section?._id || entry.section,
      subject: entry.subject?._id || entry.subject,
      faculty: entry.faculty?._id || entry.faculty || '',
      roomType: entry.roomType || 'Classroom',
      roomId: entry.roomId || '',
      allowCombinedClass: entry.isCombinedClass || false
    });
    setEditModalOpen(true);
  };

  // Open Add Slot Modal
  const handleOpenAddSlot = () => {
    setEditingEntry(null);
    setIsNewSlot(true);
    setConflictError(null);

    const firstPeriod = periods.length > 0 ? periods[0]._id : '';
    const firstSem = selectedSemester || (semesters.length > 0 ? semesters[0]._id : '');
    const firstSec = selectedSection || (sections.length > 0 ? sections[0]._id : '');

    setFormData({
      day: selectedDay,
      period: firstPeriod,
      semester: firstSem,
      section: firstSec,
      subject: '',
      faculty: selectedFaculty || '',
      roomType: 'Classroom',
      roomId: classrooms.length > 0 ? classrooms[0]._id : '',
      allowCombinedClass: false
    });
    setEditModalOpen(true);
  };

  const handleCloseModal = () => {
    setEditModalOpen(false);
    setEditingEntry(null);
    setConflictError(null);
  };

  // Save changes (Update or Create)
  const handleSaveSlot = async (e) => {
    e.preventDefault();
    setConflictError(null);
    setSavingSlot(true);

    try {
      const payload = {
        day: formData.day,
        period: formData.period,
        semester: formData.semester,
        section: formData.section,
        subject: formData.subject,
        faculty: formData.faculty || null,
        roomType: formData.roomType,
        roomId: formData.roomId,
        allowCombinedClass: formData.allowCombinedClass,
        overrideConflict: formData.allowCombinedClass
      };

      if (isNewSlot) {
        const res = await deanApi.createTimetableSlot(payload);
        if (res.success) {
          showToast('Timetable session created successfully.', 'success');
          handleCloseModal();
          fetchTimetable();
        }
      } else {
        const res = await deanApi.updateTimetableSlot(editingEntry._id, payload);
        if (res.success) {
          showToast('Timetable session updated successfully.', 'success');
          handleCloseModal();
          fetchTimetable();
        }
      }
    } catch (err) {
      console.error('Failed to save timetable slot:', err);
      const msg = err.response?.data?.message || 'Failed to save timetable modifications.';
      setConflictError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingSlot(false);
    }
  };

  // Delete Slot
  const handleDeleteSlot = async () => {
    if (!editingEntry) return;
    if (!window.confirm('Are you sure you want to delete this scheduled session? This action cannot be undone.')) {
      return;
    }

    try {
      setSavingSlot(true);
      const res = await deanApi.deleteTimetableSlot(editingEntry._id);
      if (res.success) {
        showToast('Timetable session deleted successfully.', 'info');
        handleCloseModal();
        fetchTimetable();
      }
    } catch (err) {
      console.error('Failed to delete timetable slot:', err);
      showToast(err.response?.data?.message || 'Failed to delete timetable session.', 'error');
    } finally {
      setSavingSlot(false);
    }
  };

  return (
    <div className="dp-timetable-management-page">
      {/* Header */}
      <div className="dp-workload-header">
        <div>
          <h1 className="dp-page-title">Timetable Management</h1>
          <p className="dp-page-subtitle">
            Dean review & editing oversight — Inspect schedules, modify individual periods, resolve conflicts, and manage sessions
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="dp-btn-primary"
            onClick={handleOpenAddSlot}
          >
            <Plus size={16} />
            <span>Add Session</span>
          </button>
        </div>
      </div>

      {/* Filter Row */}
      <div className="dp-filter-card">
        <div className="dp-filter-grid">
          {/* Semester Filter */}
          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            className="dp-select"
          >
            <option value="">All Semesters</option>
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
            <option value="">All Class Sections</option>
            {sections.map((sec) => (
              <option key={sec._id} value={sec._id}>{sec.name}</option>
            ))}
          </select>

          {/* Faculty Filter */}
          <select
            value={selectedFaculty}
            onChange={(e) => setSelectedFaculty(e.target.value)}
            className="dp-select"
          >
            <option value="">All Faculty</option>
            {facultyList.map((f) => (
              <option key={f._id} value={f._id}>{f.fullName}</option>
            ))}
          </select>

          {/* Reset Filters */}
          {(selectedSemester || selectedSection || selectedFaculty) && (
            <button
              type="button"
              className="dp-btn-secondary"
              onClick={() => {
                setSelectedSemester('');
                setSelectedSection('');
                setSelectedFaculty('');
              }}
              style={{ padding: '0 12px' }}
            >
              <RotateCcw size={14} />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Day Selector Tabs */}
      <div className="dp-filter-tabs">
        {days.map((day) => (
          <button
            key={day}
            type="button"
            className={`dp-filter-tab-btn ${selectedDay === day ? 'active' : ''}`}
            onClick={() => setSelectedDay(day)}
          >
            {day}
          </button>
        ))}
      </div>

      {/* Timetable Table / Schedule View */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--dp-secondary)' }}>
          <Loader2 size={32} className="animate-spin" style={{ margin: '0 auto 12px auto', color: 'var(--dp-primary)' }} />
          <span>Loading timetable schedule for {selectedDay}...</span>
        </div>
      ) : timetableEntries.length === 0 ? (
        <div className="dp-panel-card" style={{ textAlign: 'center', padding: '50px 20px' }}>
          <Calendar size={36} style={{ color: 'var(--dp-muted)', margin: '0 auto 12px auto' }} />
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 4px 0', color: 'var(--dp-text)' }}>
            No Classes Scheduled for {selectedDay}
          </h3>
          <p style={{ color: 'var(--dp-secondary)', fontSize: '0.85rem', margin: '0 0 16px 0' }}>
            No timetable sessions match the selected filters on this day.
          </p>
          <button type="button" className="dp-btn-primary" onClick={handleOpenAddSlot} style={{ margin: '0 auto' }}>
            <Plus size={15} />
            <span>Add Session to {selectedDay}</span>
          </button>
        </div>
      ) : (
        <div className="dp-table-card">
          <div className="dp-table-header-row">
            <div>
              <h3 className="dp-panel-title">
                {selectedDay} Schedule ({timetableEntries.length} Sessions)
              </h3>
              <p className="dp-panel-subtitle">Click the edit button on any period to modify subject, faculty, or room.</p>
            </div>
            <span className="dp-table-badge">{timetableEntries.length} Slots</span>
          </div>

          <div className="dp-table-container">
            <table className="dp-table">
              <thead>
                <tr>
                  <th>PERIOD</th>
                  <th>TIME</th>
                  <th>SUBJECT</th>
                  <th>FACULTY</th>
                  <th>CLASS / SECTION</th>
                  <th>VENUE</th>
                  <th>STATUS</th>
                  <th style={{ textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {timetableEntries.map((entry) => {
                  const isSubstituted = entry.isSubstituted && entry.substituteFaculty;
                  const time12h = formatPeriodTimeRange(entry.period);
                  const sessionStatus = isSubstituted ? 'SUBSTITUTED' : (entry.status || 'UPCOMING');

                  return (
                    <tr key={entry._id}>
                      <td>
                        <span className="dp-period-badge">{entry.period?.periodNumber || 'P1'}</span>
                      </td>
                      <td>
                        <span style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: 'var(--dp-secondary)' }}>
                          {time12h}
                        </span>
                      </td>
                      <td>
                        <div className="dp-subject-cell">
                          <span style={{ fontWeight: 700, color: 'var(--dp-text)' }}>
                            {entry.subject?.name}
                          </span>
                          {entry.subject?.code && (
                            <span className="dp-code-chip">{entry.subject?.code}</span>
                          )}
                          {entry.isCombinedClass && (
                            <span className="dp-combined-chip">Combined Class</span>
                          )}
                        </div>
                      </td>
                      <td>
                        {isSubstituted ? (
                          <div className="dp-faculty-sub-split">
                            <span style={{ color: 'var(--dp-muted)', fontSize: '0.8rem' }}>
                              Original: {entry.originalFaculty?.fullName || entry.faculty?.fullName}
                            </span>
                            <span style={{ color: 'var(--dp-primary)', fontWeight: 600 }}>
                              Substitute: {entry.substituteFaculty?.fullName}
                            </span>
                          </div>
                        ) : (
                          <span style={{ fontWeight: 600, color: 'var(--dp-text)' }}>
                            {entry.faculty?.fullName || <span style={{ color: 'var(--dp-muted)' }}>Unassigned</span>}
                          </span>
                        )}
                      </td>
                      <td>
                        <span style={{ fontSize: '0.85rem', color: 'var(--dp-text)', fontWeight: 600 }}>
                          {formatAcademicSection(entry.section?.name, entry.semester?.name)}
                        </span>
                      </td>
                      <td>
                        <div className="dp-room-cell">
                          <span style={{ fontWeight: 700, color: 'var(--dp-text)' }}>
                            {entry.roomDetails?.roomNumber || '—'}
                          </span>
                          <span className="dp-room-type-sub">{entry.roomType || 'Classroom'}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`dp-status-badge ${sessionStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                          {formatAcademicStatus(sessionStatus, 'SESSION')}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="dp-edit-slot-btn"
                          onClick={() => handleOpenEditSlot(entry)}
                          title="Edit Session (Subject, Faculty, Room)"
                        >
                          <Edit2 size={14} />
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit / Add Slot Modal */}
      {editModalOpen && (
        <div className="dp-modal-overlay" onClick={handleCloseModal}>
          <div
            className="dp-modal-container"
            style={{ maxWidth: '640px' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="dp-modal-header">
              <div>
                <h2 className="dp-modal-title">
                  {isNewSlot ? 'Add Timetable Session' : 'Edit Timetable Session'}
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--dp-secondary)' }}>
                  {isNewSlot ? 'Schedule a new class period slot' : 'Modify allocated subject, faculty instructor, or venue'}
                </p>
              </div>
              <button type="button" className="dp-modal-close" onClick={handleCloseModal}>
                <X size={20} />
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleSaveSlot}>
              <div className="dp-modal-body">
                {conflictError && (
                  <div className="dp-alert-conflict">
                    <AlertTriangle size={18} style={{ color: '#dc2626', flexShrink: 0 }} />
                    <div>
                      <strong style={{ color: '#dc2626', display: 'block' }}>Scheduling Conflict Detected</strong>
                      <span style={{ fontSize: '0.85rem', color: '#7f1d1d' }}>{conflictError}</span>
                    </div>
                  </div>
                )}

                <div className="dp-form-grid">
                  {/* Day */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Day of Week</label>
                    <select
                      value={formData.day}
                      onChange={(e) => setFormData({ ...formData, day: e.target.value })}
                      className="dp-select"
                      required
                    >
                      {days.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>

                  {/* Period */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Period Slot</label>
                    <select
                      value={formData.period}
                      onChange={(e) => setFormData({ ...formData, period: e.target.value })}
                      className="dp-select"
                      required
                    >
                      <option value="">Select Period</option>
                      {periods.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.periodNumber} ({p.startTime} - {p.endTime})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Semester */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Semester</label>
                    <select
                      value={formData.semester}
                      onChange={(e) => setFormData({ ...formData, semester: e.target.value, section: '', subject: '' })}
                      className="dp-select"
                      required
                    >
                      <option value="">Select Semester</option>
                      {semesters.map((s) => (
                        <option key={s._id} value={s._id}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Class Section */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Class Section</label>
                    <select
                      value={formData.section}
                      onChange={(e) => setFormData({ ...formData, section: e.target.value })}
                      className="dp-select"
                      required
                    >
                      <option value="">Select Section</option>
                      {availableSections.map((sec) => (
                        <option key={sec._id} value={sec._id}>{sec.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Subject */}
                  <div className="dp-form-group" style={{ gridColumn: 'span 2' }}>
                    <label className="dp-form-label">Subject / Course</label>
                    <select
                      value={formData.subject}
                      onChange={(e) => {
                        const sub = subjects.find((s) => s._id === e.target.value);
                        setFormData({
                          ...formData,
                          subject: e.target.value,
                          roomType: sub && (sub.subjectType === 'Practical' || sub.subjectType === 'Lab') ? 'Lab' : formData.roomType
                        });
                      }}
                      className="dp-select"
                      required
                    >
                      <option value="">Select Subject</option>
                      {availableSubjects.map((sub) => (
                        <option key={sub._id} value={sub._id}>
                          {sub.code ? `${sub.code} — ` : ''}{sub.name} ({sub.subjectType || 'Theory'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Faculty */}
                  <div className="dp-form-group" style={{ gridColumn: 'span 2' }}>
                    <label className="dp-form-label">Faculty Instructor</label>
                    <select
                      value={formData.faculty}
                      onChange={(e) => setFormData({ ...formData, faculty: e.target.value })}
                      className="dp-select"
                    >
                      <option value="">Unassigned Faculty</option>
                      {facultyList.map((f) => (
                        <option key={f._id} value={f._id}>
                          {f.fullName} ({f.facultyId}) — {f.designation || 'Faculty'}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Room Type */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Venue Type</label>
                    <select
                      value={formData.roomType}
                      onChange={(e) => setFormData({ ...formData, roomType: e.target.value, roomId: '' })}
                      className="dp-select"
                      required
                    >
                      <option value="Classroom">Classroom</option>
                      <option value="Lab">Laboratory</option>
                      <option value="Auditorium">Auditorium</option>
                    </select>
                  </div>

                  {/* Room */}
                  <div className="dp-form-group">
                    <label className="dp-form-label">Assigned Venue</label>
                    <select
                      value={formData.roomId}
                      onChange={(e) => setFormData({ ...formData, roomId: e.target.value })}
                      className="dp-select"
                      required
                    >
                      <option value="">Select Venue</option>
                      {availableRooms.map((rm) => (
                        <option key={rm._id} value={rm._id}>
                          {rm.roomNumber || rm.labNumber || rm.auditoriumNumber} ({rm.capacity} seats)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Combined Class Checkbox */}
                  <div className="dp-form-group" style={{ gridColumn: 'span 2', marginTop: '6px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem' }}>
                      <input
                        type="checkbox"
                        checked={formData.allowCombinedClass}
                        onChange={(e) => setFormData({ ...formData, allowCombinedClass: e.target.checked })}
                      />
                      <span>Allow combined cohort session (shared room or joint course override)</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="dp-modal-footer">
                {!isNewSlot && (
                  <button
                    type="button"
                    className="dp-btn-danger"
                    onClick={handleDeleteSlot}
                    disabled={savingSlot}
                    style={{ marginRight: 'auto' }}
                  >
                    <Trash2 size={15} />
                    <span>Delete Session</span>
                  </button>
                )}

                <button
                  type="button"
                  className="dp-btn-secondary"
                  onClick={handleCloseModal}
                  disabled={savingSlot}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="dp-btn-primary"
                  disabled={savingSlot}
                >
                  {savingSlot ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save size={15} />
                      <span>Save Modifications</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeanTimetablePage;
