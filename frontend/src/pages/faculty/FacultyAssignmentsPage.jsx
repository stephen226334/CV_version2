import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../../api/client';
import DataTable from '../../components/common/DataTable';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Badge from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import {
  GraduationCap,
  BookOpen,
  Layers,
  Users,
  Clock,
  Cpu,
  DoorOpen,
  CheckCircle2,
  AlertTriangle,
  Info,
  Calendar,
  Layers3,
  Sliders,
  Check,
  ChevronDown
} from 'lucide-react';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const FacultyAssignmentsPage = () => {
  const [assignments, setAssignments] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [subjectsList, setSubjectsList] = useState([]);
  const [semestersList, setSemestersList] = useState([]);
  const [sectionsList, setSectionsList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [semesterFilter, setSemesterFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modal (Add / Edit) states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState({
    faculty: '',
    subject: '',
    semester: '',
    section: '',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    sessionDurationMinutes: 50,
    periodsPerSession: 1,
    isCombinedClass: false,
    combinedSections: [],
    schedulingRestrictions: {
      maxSessionsPerDay: 1,
      preferredDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      consecutivePeriodsAllowed: true,
      notes: ''
    },
    status: 'ACTIVE'
  });
  const [formErrors, setFormErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dynamic calculation preview state inside modal
  const [calculationPreview, setCalculationPreview] = useState(null);

  // Delete states
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Bulk selection states
  const [selectedIds, setSelectedIds] = useState([]);
  const [isBulkDialogOpen, setIsBulkDialogOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Capacity summary
  const [capacitySummary, setCapacitySummary] = useState(null);

  const { showToast } = useToast();

  // Load dropdown master data
  const loadMasterData = async () => {
    try {
      const [facRes, subRes, semRes, secRes] = await Promise.all([
        api.get('/admin/faculty'),
        api.get('/admin/subjects'),
        api.get('/admin/semesters'),
        api.get('/admin/class-sections')
      ]);

      if (facRes && facRes.data) setFacultyList(facRes.data);
      if (subRes && subRes.data) setSubjectsList(subRes.data);
      if (semRes && semRes.data) setSemestersList(semRes.data);
      if (secRes && secRes.data) setSectionsList(secRes.data);
    } catch (err) {
      console.error('Failed to load master dropdown data:', err);
    }
  };

  // Fetch assignments with filters
  const fetchAssignments = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = {};
      if (searchQuery) params.search = searchQuery;
      if (semesterFilter) params.semester = semesterFilter;
      if (sectionFilter) params.section = sectionFilter;
      if (facultyFilter) params.faculty = facultyFilter;
      if (typeFilter) params.subjectType = typeFilter;
      if (statusFilter) params.status = statusFilter;

      const res = await api.get('/admin/faculty-assignments', params);
      if (res && res.data) {
        setAssignments(res.data);
      }
    } catch (err) {
      showToast(err.message || 'Failed to load faculty assignments', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, semesterFilter, sectionFilter, facultyFilter, typeFilter, statusFilter, showToast]);

  // Fetch capacity summary
  const fetchCapacitySummary = useCallback(async () => {
    try {
      const params = {};
      if (semesterFilter) params.semester = semesterFilter;
      if (sectionFilter) params.section = sectionFilter;
      const res = await api.get('/admin/faculty-assignments/capacity-summary', params);
      if (res && res.data) {
        setCapacitySummary(res.data);
      }
    } catch (err) {
      console.error('Failed to load capacity summary:', err);
    }
  }, [semesterFilter, sectionFilter]);

  useEffect(() => {
    loadMasterData();
  }, []);

  useEffect(() => {
    fetchAssignments();
    fetchCapacitySummary();
  }, [fetchAssignments, fetchCapacitySummary]);

  // Filter subjects and sections by selected semester in modal
  const filteredModalSubjects = useMemo(() => {
    if (!formData.semester) return subjectsList;
    return subjectsList.filter((s) => {
      const sSemId = s.semester?._id || s.semester;
      return sSemId && sSemId.toString() === formData.semester.toString();
    });
  }, [subjectsList, formData.semester]);

  const filteredModalSections = useMemo(() => {
    if (!formData.semester) return sectionsList;
    return sectionsList.filter((sec) => {
      const secSemId = sec.semester?._id || sec.semester;
      return secSemId && secSemId.toString() === formData.semester.toString();
    });
  }, [sectionsList, formData.semester]);

  // Client-side rule calculator for live modal preview
  const updateCalculationPreview = useCallback((credits, subjectType, preferredDays = []) => {
    const isLab = subjectType === 'Practical' || subjectType === 'Lab';
    const numCredits = Number(credits) || 3;

    let weeklySessions = numCredits;
    let sessionDurationMinutes = 50;
    let periodsPerSession = 1;

    if (isLab) {
      weeklySessions = 2; // Exactly 2 practical sessions per week (4 periods total)
      sessionDurationMinutes = 100;
      periodsPerSession = 2;
    } else {
      weeklySessions = numCredits >= 1 ? numCredits : 3;
      sessionDurationMinutes = 50;
      periodsPerSession = 1;
    }

    const totalWeeklyMinutes = weeklySessions * sessionDurationMinutes;
    const totalWeeklyPeriods = weeklySessions * periodsPerSession;
    const effectiveDays = preferredDays.length > 0 ? preferredDays.length : 5;
    const isFeasible = weeklySessions <= effectiveDays;

    setCalculationPreview({
      credits: numCredits,
      subjectType: isLab ? 'Practical' : 'Theory',
      isLab,
      weeklySessions,
      sessionDurationMinutes,
      periodsPerSession,
      totalWeeklyMinutes,
      totalWeeklyPeriods,
      effectiveDays,
      isFeasible,
      message: isFeasible
        ? `${weeklySessions} ${isLab ? '100-min lab sessions (4 periods)' : '50-min theory classes'} can be accommodated across ${effectiveDays} days.`
        : `Capacity Warning: ${weeklySessions} sessions exceed available ${effectiveDays} teaching days (max 1/day).`
    });
  }, []);

  // Handle open add modal
  const handleOpenAdd = () => {
    setEditingItem(null);
    const defaultSem = semestersList[0]?._id || '';
    const initialData = {
      faculty: facultyList[0]?._id || '',
      subject: '',
      semester: defaultSem,
      section: '',
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 3,
      sessionDurationMinutes: 50,
      periodsPerSession: 1,
      isCombinedClass: false,
      combinedSections: [],
      schedulingRestrictions: {
        maxSessionsPerDay: 1,
        preferredDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        consecutivePeriodsAllowed: true,
        notes: ''
      },
      status: 'ACTIVE'
    };
    setFormData(initialData);
    setFormErrors({});
    updateCalculationPreview(3, 'Theory', initialData.schedulingRestrictions.preferredDays);
    setIsModalOpen(true);
  };

  // Handle open edit modal
  const handleOpenEdit = (assignment) => {
    setEditingItem(assignment);
    const facultyId = assignment.faculty?._id || assignment.faculty;
    const subjectId = assignment.subject?._id || assignment.subject;
    const semesterId = assignment.semester?._id || assignment.semester;
    const sectionId = assignment.section?._id || assignment.section;
    const combinedSecIds = (assignment.combinedSections || []).map((s) => s._id || s);

    const initialData = {
      faculty: facultyId,
      subject: subjectId,
      semester: semesterId,
      section: sectionId,
      credits: assignment.credits || 3,
      subjectType: assignment.subjectType || 'Theory',
      requiredVenueType: assignment.requiredVenueType || ((assignment.subjectType === 'Practical' || assignment.subjectType === 'Lab') ? 'Lab' : 'Classroom'),
      weeklySessions: (assignment.subjectType === 'Practical' || assignment.subjectType === 'Lab') ? 2 : (assignment.weeklySessions || assignment.credits || 3),
      sessionDurationMinutes: assignment.sessionDurationMinutes || 50,
      periodsPerSession: assignment.periodsPerSession || 1,
      isCombinedClass: Boolean(assignment.isCombinedClass),
      combinedSections: combinedSecIds,
      schedulingRestrictions: {
        maxSessionsPerDay: assignment.schedulingRestrictions?.maxSessionsPerDay || 1,
        preferredDays: assignment.schedulingRestrictions?.preferredDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        consecutivePeriodsAllowed: assignment.schedulingRestrictions?.consecutivePeriodsAllowed !== false,
        notes: assignment.schedulingRestrictions?.notes || ''
      },
      status: assignment.status || 'ACTIVE'
    };
    setFormData(initialData);
    setFormErrors({});
    updateCalculationPreview(
      initialData.credits,
      initialData.subjectType,
      initialData.schedulingRestrictions.preferredDays
    );
    setIsModalOpen(true);
  };

  // When subject changes in form, auto-fill credits, type, and venue
  const handleSubjectChange = (subjectId) => {
    const selectedSub = subjectsList.find((s) => s._id === subjectId);
    if (selectedSub) {
      const newCredits = selectedSub.credits || 3;
      const newType = selectedSub.subjectType || 'Theory';
      const newVenue = selectedSub.requiredVenueType || (newType === 'Practical' || newType === 'Lab' ? 'Lab' : 'Classroom');

      setFormData((prev) => ({
        ...prev,
        subject: subjectId,
        credits: newCredits,
        subjectType: newType,
        requiredVenueType: newVenue
      }));

      updateCalculationPreview(newCredits, newType, formData.schedulingRestrictions.preferredDays);
    } else {
      setFormData((prev) => ({ ...prev, subject: subjectId }));
    }
  };

  // When credits or type changes manually
  const handleCreditsOrTypeChange = (newCredits, newType) => {
    const isLab = newType === 'Practical' || newType === 'Lab';
    const autoVenue = isLab ? 'Lab' : 'Classroom';

    setFormData((prev) => ({
      ...prev,
      credits: newCredits,
      subjectType: newType,
      requiredVenueType: autoVenue
    }));

    updateCalculationPreview(newCredits, newType, formData.schedulingRestrictions.preferredDays);
  };

  const handleTogglePreferredDay = (day) => {
    const current = formData.schedulingRestrictions.preferredDays || [];
    const nextDays = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day];

    setFormData((prev) => ({
      ...prev,
      schedulingRestrictions: {
        ...prev.schedulingRestrictions,
        preferredDays: nextDays
      }
    }));

    updateCalculationPreview(formData.credits, formData.subjectType, nextDays);
  };

  const validateForm = () => {
    const errs = {};
    if (!formData.faculty) errs.faculty = 'Faculty member is required';
    if (!formData.semester) errs.semester = 'Semester is required';
    if (!formData.subject) errs.subject = 'Subject is required';
    if (!formData.section) errs.section = 'Class section is required';
    if (!formData.credits || formData.credits < 1) errs.credits = 'Credits must be at least 1';

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      if (editingItem) {
        await api.put(`/admin/faculty-assignments/${editingItem._id}`, formData);
        showToast('Faculty assignment updated successfully', 'success');
      } else {
        await api.post('/admin/faculty-assignments', formData);
        showToast('Faculty assignment created successfully', 'success');
      }
      setIsModalOpen(false);
      fetchAssignments();
      fetchCapacitySummary();
    } catch (err) {
      setFormErrors({ submit: err.message || 'Operation failed' });
      showToast(err.message || 'Operation failed', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle active/inactive
  const handleToggleStatus = async (item) => {
    try {
      const res = await api.patch(`/admin/faculty-assignments/${item._id}/status`, {});
      showToast(res.message || 'Status updated', 'success');
      fetchAssignments();
      fetchCapacitySummary();
    } catch (err) {
      showToast(err.message || 'Failed to toggle status', 'error');
    }
  };

  // Delete single assignment
  const handleOpenDelete = (item) => {
    setDeletingItem(item);
    setIsDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      await api.delete(`/admin/faculty-assignments/${deletingItem._id}`);
      showToast('Faculty assignment deleted successfully', 'success');
      setIsDeleteDialogOpen(false);
      setDeletingItem(null);
      fetchAssignments();
      fetchCapacitySummary();
    } catch (err) {
      showToast(err.message || 'Failed to delete assignment', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Bulk selection handlers
  const handleSelectRow = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (visibleIds) => {
    setSelectedIds(visibleIds);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  const handleOpenBulkDelete = () => {
    setIsBulkDialogOpen(true);
  };

  const handleConfirmBulkDelete = async () => {
    setIsBulkDeleting(true);
    try {
      const res = await api.delete('/admin/faculty-assignments/bulk', { ids: selectedIds });
      showToast(res.message || 'Selected assignments deleted', 'success');
      setIsBulkDialogOpen(false);
      setSelectedIds([]);
      fetchAssignments();
      fetchCapacitySummary();
    } catch (err) {
      showToast(err.message || 'Failed to bulk delete assignments', 'error');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Table columns definition
  const columns = [
    {
      header: 'Faculty Member',
      accessor: (row) => (
        <div className="faculty-meta-cell">
          <div className="faculty-name-bold">{row.faculty?.fullName || 'Unassigned'}</div>
          <div className="faculty-sub-text">
            <span className="badge badge-light-purple">{row.faculty?.facultyId || 'N/A'}</span>
            <span className="faculty-designation">{row.faculty?.designation || ''}</span>
          </div>
        </div>
      )
    },
    {
      header: 'Subject & Semester',
      accessor: (row) => (
        <div>
          <div className="subject-title">
            <strong>{row.subject?.code}</strong> — {row.subject?.name}
          </div>
          <div className="semester-pill-text">
            {row.semester?.name} ({row.semester?.academicYear})
          </div>
        </div>
      )
    },
    {
      header: 'Section',
      accessor: (row) => (
        <div>
          <span className="badge badge-primary">{row.section?.name || 'Section'}</span>
          {row.isCombinedClass && (
            <div style={{ marginTop: '4px' }}>
              <span className="badge badge-warning" title="Combined Class across cohort sections">
                Combined ({(row.combinedSections || []).map((s) => s.name).join(', ') || 'Multi'})
              </span>
            </div>
          )}
        </div>
      )
    },
    {
      header: 'Type & Credits',
      accessor: (row) => {
        const isLab = row.subjectType === 'Practical' || row.subjectType === 'Lab';
        return (
          <div>
            <Badge variant={isLab ? 'purple' : 'info'}>
              {isLab ? 'Practical / Lab' : 'Theory'}
            </Badge>
            <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
              {row.credits} Credits
            </div>
          </div>
        );
      }
    },
    {
      header: 'Weekly Workload',
      accessor: (row) => {
        const isLab = row.subjectType === 'Practical' || row.subjectType === 'Lab';
        return (
          <div className="workload-summary-cell">
            <div className="workload-highlight">
              <strong>{row.weeklySessions}</strong> {isLab ? 'lab sessions (4 periods)' : 'classes'} / wk
            </div>
            <div className="workload-detail-pill">
              {isLab ? (
                <span>100 min continuous (2 periods)</span>
              ) : (
                <span>50 min (1 period)</span>
              )}
            </div>
          </div>
        );
      }
    },
    {
      header: 'Required Venue',
      accessor: (row) => (
        <span className="venue-indicator-cell">
          {row.requiredVenueType === 'Lab' ? (
            <span className="badge badge-danger">
              <Cpu size={12} style={{ marginRight: '4px' }} />
              Laboratory
            </span>
          ) : (
            <span className="badge badge-secondary">
              <DoorOpen size={12} style={{ marginRight: '4px' }} />
              Classroom
            </span>
          )}
        </span>
      )
    },
    {
      header: 'Status',
      accessor: (row) => (
        <button
          type="button"
          className="btn-status-toggle"
          onClick={() => handleToggleStatus(row)}
          title={`Click to mark ${row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'}`}
        >
          <Badge variant={row.status === 'ACTIVE' ? 'success' : 'neutral'}>
            {row.status}
          </Badge>
        </button>
      )
    }
  ];

  return (
    <div className="master-data-page faculty-assignments-page">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Faculty Subject Assignments</h1>
          <p className="page-subtitle">
            Configure faculty teaching allocations, subject credit workloads, and laboratory scheduling rules.
          </p>
        </div>
      </div>

      {/* Workload Capacity KPI Banner */}
      {capacitySummary && (
        <div className="assignment-kpi-grid">
          <div className="card kpi-card">
            <div className="kpi-icon-wrapper kpi-purple">
              <GraduationCap size={20} />
            </div>
            <div className="kpi-content">
              <div className="kpi-label">Total Assignments</div>
              <div className="kpi-value">{capacitySummary.totalAssignmentsCount || 0}</div>
            </div>
          </div>

          <div className="card kpi-card">
            <div className="kpi-icon-wrapper kpi-blue">
              <BookOpen size={20} />
            </div>
            <div className="kpi-content">
              <div className="kpi-label">Theory Classes / Wk</div>
              <div className="kpi-value">
                {capacitySummary.breakdown?.theorySessions || 0}
                <span className="kpi-sub-unit"> (50 min each)</span>
              </div>
            </div>
          </div>

          <div className="card kpi-card">
            <div className="kpi-icon-wrapper kpi-amber">
              <Cpu size={20} />
            </div>
            <div className="kpi-content">
              <div className="kpi-label">Lab Sessions / Wk</div>
              <div className="kpi-value">
                {capacitySummary.breakdown?.labSessions || 0}
                <span className="kpi-sub-unit"> (100 min continuous)</span>
              </div>
            </div>
          </div>

          <div className="card kpi-card">
            <div className="kpi-icon-wrapper kpi-green">
              <Clock size={20} />
            </div>
            <div className="kpi-content">
              <div className="kpi-label">Total Contact Time</div>
              <div className="kpi-value">
                {Math.round((capacitySummary.totalWeeklyMinutes || 0) / 60)} hrs
                <span className="kpi-sub-unit"> ({capacitySummary.totalWeeklyPeriods || 0} periods)</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Assignments DataTable */}
      <DataTable
        title="Departmental Faculty Allocations"
        subtitle="Manage faculty course assignments, continuous lab sessions, and credit workload constraints"
        data={assignments}
        columns={columns}
        isLoading={isLoading}
        loadingMessage="Loading faculty assignments..."
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search by faculty, subject code, or section..."
        filters={
          <>
            <select
              className="form-select table-filter-select"
              value={semesterFilter}
              onChange={(e) => setSemesterFilter(e.target.value)}
              aria-label="Filter by Semester"
            >
              <option value="">All Semesters</option>
              {semestersList.map((sem) => (
                <option key={sem._id} value={sem._id}>
                  {sem.name} ({sem.academicYear})
                </option>
              ))}
            </select>

            <select
              className="form-select table-filter-select"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              aria-label="Filter by Section"
            >
              <option value="">All Sections</option>
              {sectionsList.map((sec) => (
                <option key={sec._id} value={sec._id}>
                  {sec.name}
                </option>
              ))}
            </select>

            <select
              className="form-select table-filter-select"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by Subject Type"
            >
              <option value="">All Types</option>
              <option value="Theory">Theory</option>
              <option value="Practical">Practical / Lab</option>
            </select>

            <select
              className="form-select table-filter-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by Status"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </>
        }
        onAddClick={handleOpenAdd}
        addLabel="Assign Faculty"
        onEditClick={handleOpenEdit}
        onDeleteClick={handleOpenDelete}
        emptyTitle="No faculty assignments registered"
        emptyDescription="Assign faculty members to courses and sections to establish scheduling workload rules."
        selectable={true}
        selectedIds={selectedIds}
        onSelectRow={handleSelectRow}
        onSelectAll={handleSelectAll}
        onClearSelection={handleClearSelection}
        onBulkDelete={handleOpenBulkDelete}
        isBulkDeleting={isBulkDeleting}
        bulkDeleteLabel="Delete Selected"
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingItem ? 'Edit Faculty Assignment' : 'Create Faculty Assignment'}
        maxWidth="680px"
      >
        <form onSubmit={handleSubmit} noValidate>
          {formErrors.submit && (
            <div className="alert-box alert-error" role="alert">
              <AlertTriangle size={16} />
              <span>{formErrors.submit}</span>
            </div>
          )}

          <div className="form-grid-2">
            {/* Faculty Member */}
            <div className="form-group">
              <label htmlFor="assign-faculty" className="form-label">
                Faculty Member <span className="required">*</span>
              </label>
              <select
                id="assign-faculty"
                className={`form-select ${formErrors.faculty ? 'error' : ''}`}
                value={formData.faculty}
                onChange={(e) => setFormData({ ...formData, faculty: e.target.value })}
                required
              >
                <option value="">Select Faculty</option>
                {facultyList.map((f) => (
                  <option key={f._id} value={f._id}>
                    {f.fullName} ({f.facultyId} — {f.designation})
                  </option>
                ))}
              </select>
              {formErrors.faculty && <span className="form-error-msg">{formErrors.faculty}</span>}
            </div>

            {/* Semester */}
            <div className="form-group">
              <label htmlFor="assign-semester" className="form-label">
                Semester <span className="required">*</span>
              </label>
              <select
                id="assign-semester"
                className={`form-select ${formErrors.semester ? 'error' : ''}`}
                value={formData.semester}
                onChange={(e) => {
                  const newSem = e.target.value;
                  setFormData((prev) => ({
                    ...prev,
                    semester: newSem,
                    subject: '',
                    section: '',
                    combinedSections: []
                  }));
                }}
                required
              >
                <option value="">Select Semester</option>
                {semestersList.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.academicYear})
                  </option>
                ))}
              </select>
              {formErrors.semester && <span className="form-error-msg">{formErrors.semester}</span>}
            </div>
          </div>

          <div className="form-grid-2">
            {/* Subject */}
            <div className="form-group">
              <label htmlFor="assign-subject" className="form-label">
                Subject <span className="required">*</span>
              </label>
              <select
                id="assign-subject"
                className={`form-select ${formErrors.subject ? 'error' : ''}`}
                value={formData.subject}
                onChange={(e) => handleSubjectChange(e.target.value)}
                required
              >
                <option value="">Select Subject</option>
                {filteredModalSubjects.map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.code} — {sub.name} ({sub.credits || 3}cr • {sub.subjectType || 'Theory'})
                  </option>
                ))}
              </select>
              {formErrors.subject && <span className="form-error-msg">{formErrors.subject}</span>}
            </div>

            {/* Class Section */}
            <div className="form-group">
              <label htmlFor="assign-section" className="form-label">
                Class Section <span className="required">*</span>
              </label>
              <select
                id="assign-section"
                className={`form-select ${formErrors.section ? 'error' : ''}`}
                value={formData.section}
                onChange={(e) => setFormData({ ...formData, section: e.target.value })}
                required
              >
                <option value="">Select Section</option>
                {filteredModalSections.map((sec) => (
                  <option key={sec._id} value={sec._id}>
                    {sec.name}
                  </option>
                ))}
              </select>
              {formErrors.section && <span className="form-error-msg">{formErrors.section}</span>}
            </div>
          </div>

          {/* Credits & Subject Type Controls */}
          <div className="form-grid-3">
            <div className="form-group">
              <label htmlFor="assign-credits" className="form-label">
                Credits <span className="required">*</span>
              </label>
              <select
                id="assign-credits"
                className="form-select"
                value={formData.credits}
                onChange={(e) => handleCreditsOrTypeChange(Number(e.target.value), formData.subjectType)}
              >
                <option value={3}>3 Credits</option>
                <option value={4}>4 Credits</option>
                <option value={2}>2 Credits</option>
                <option value={1}>1 Credit</option>
                <option value={5}>5 Credits</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="assign-type" className="form-label">
                Subject Type <span className="required">*</span>
              </label>
              <select
                id="assign-type"
                className="form-select"
                value={formData.subjectType}
                onChange={(e) => handleCreditsOrTypeChange(formData.credits, e.target.value)}
              >
                <option value="Theory">Theory</option>
                <option value="Practical">Practical / Lab</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="assign-venue" className="form-label">
                Required Venue <span className="required">*</span>
              </label>
              <select
                id="assign-venue"
                className="form-select"
                value={formData.requiredVenueType}
                onChange={(e) => setFormData({ ...formData, requiredVenueType: e.target.value })}
              >
                <option value="Classroom">Classroom</option>
                <option value="Lab">Laboratory</option>
                <option value="Auditorium">Auditorium</option>
              </select>
            </div>
          </div>

          {/* Live Workload Rules Preview Card */}
          {calculationPreview && (
            <div className={`workload-preview-box ${calculationPreview.isLab ? 'preview-lab' : 'preview-theory'}`}>
              <div className="preview-header">
                <div className="preview-title">
                  {calculationPreview.isLab ? <Cpu size={16} /> : <BookOpen size={16} />}
                  <span>Automated Workload & Timetable Rules</span>
                </div>
                <span className="badge badge-primary">
                  {calculationPreview.isLab ? '100 Min Continuous Sessions' : '50 Min Class Periods'}
                </span>
              </div>

              <div className="preview-metrics-row">
                <div className="preview-metric">
                  <span className="metric-label">Weekly Classes</span>
                  <span className="metric-num">{calculationPreview.weeklySessions} sessions/wk</span>
                </div>
                <div className="preview-metric">
                  <span className="metric-label">Session Duration</span>
                  <span className="metric-num">{calculationPreview.sessionDurationMinutes} minutes</span>
                </div>
                <div className="preview-metric">
                  <span className="metric-label">Periods / Session</span>
                  <span className="metric-num">
                    {calculationPreview.periodsPerSession} {calculationPreview.periodsPerSession > 1 ? 'consecutive' : 'single'}
                  </span>
                </div>
                <div className="preview-metric">
                  <span className="metric-label">Total Contact</span>
                  <span className="metric-num">{calculationPreview.totalWeeklyMinutes} min ({calculationPreview.totalWeeklyPeriods} periods)</span>
                </div>
              </div>

              <div className={`preview-feasibility ${calculationPreview.isFeasible ? 'feasibility-ok' : 'feasibility-warn'}`}>
                {calculationPreview.isFeasible ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                <span>{calculationPreview.message}</span>
              </div>
            </div>
          )}

          {/* Combined Class Section */}
          <div className="form-group checkbox-group-box">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={formData.isCombinedClass}
                onChange={(e) => setFormData({ ...formData, isCombinedClass: e.target.checked })}
              />
              <span className="checkbox-text">
                <strong>Combined Class Cohort</strong>
                <span className="checkbox-desc">
                  Combine this class session with additional sections in the same semester.
                </span>
              </span>
            </label>

            {formData.isCombinedClass && (
              <div className="combined-sections-selector">
                <label className="form-label" style={{ fontSize: '0.85rem' }}>
                  Select Additional Sections to Combine:
                </label>
                <div className="combined-tags-list">
                  {filteredModalSections
                    .filter((sec) => sec._id !== formData.section)
                    .map((sec) => {
                      const isSelected = formData.combinedSections.includes(sec._id);
                      return (
                        <button
                          key={sec._id}
                          type="button"
                          className={`combined-tag-btn ${isSelected ? 'selected' : ''}`}
                          onClick={() => {
                            setFormData((prev) => {
                              const next = isSelected
                                ? prev.combinedSections.filter((id) => id !== sec._id)
                                : [...prev.combinedSections, sec._id];
                              return { ...prev, combinedSections: next };
                            });
                          }}
                        >
                          {isSelected && <Check size={13} />}
                          <span>{sec.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {/* Scheduling Restrictions */}
          <div className="scheduling-restrictions-section card-inner">
            <div className="section-title-sm">
              <Sliders size={15} />
              <span>Scheduling Constraints & Preferences</span>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label htmlFor="max-per-day" className="form-label">
                  Max Sessions Per Day
                </label>
                <select
                  id="max-per-day"
                  className="form-select"
                  value={formData.schedulingRestrictions.maxSessionsPerDay}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      schedulingRestrictions: {
                        ...formData.schedulingRestrictions,
                        maxSessionsPerDay: Number(e.target.value)
                      }
                    })
                  }
                >
                  <option value={1}>1 session per day (Recommended for Labs)</option>
                  <option value={2}>2 sessions per day (Allowed for Theory)</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="assign-status" className="form-label">
                  Status
                </label>
                <select
                  id="assign-status"
                  className="form-select"
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </div>
            </div>

            {/* Preferred Teaching Days */}
            <div className="form-group">
              <label className="form-label">Preferred Teaching Days</label>
              <div className="days-chip-grid">
                {WEEKDAYS.map((day) => {
                  const isChecked = (formData.schedulingRestrictions.preferredDays || []).includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`day-chip-btn ${isChecked ? 'active' : ''}`}
                      onClick={() => handleTogglePreferredDay(day)}
                    >
                      {isChecked && <Check size={12} />}
                      <span>{day}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notes */}
            <div className="form-group">
              <label htmlFor="assign-notes" className="form-label">
                Scheduling Notes / Constraints
              </label>
              <input
                id="assign-notes"
                type="text"
                className="form-input"
                placeholder="e.g. Requires smart board, avoid early Monday slot"
                value={formData.schedulingRestrictions.notes}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    schedulingRestrictions: {
                      ...formData.schedulingRestrictions,
                      notes: e.target.value
                    }
                  })
                }
                maxLength={500}
              />
            </div>
          </div>

          {/* Modal Footer */}
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting}
              id="btn-save-assignment"
            >
              {isSubmitting ? 'Saving...' : editingItem ? 'Update Assignment' : 'Create Assignment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Faculty Assignment"
        message={`Are you sure you want to remove the assignment of ${deletingItem?.faculty?.fullName || 'Faculty'} for ${deletingItem?.subject?.code || 'Subject'} (${deletingItem?.section?.name || 'Section'})? This action cannot be undone.`}
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete Assignment'}
        isLoading={isDeleting}
        variant="danger"
      />

      {/* Bulk Delete Dialog */}
      <ConfirmDialog
        isOpen={isBulkDialogOpen}
        onClose={() => setIsBulkDialogOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title="Delete Selected Faculty Assignments"
        message={`Are you sure you want to delete ${selectedIds.length} selected faculty assignment(s)? Assignments referenced by active timetable sessions will be protected from deletion.`}
        confirmLabel={isBulkDeleting ? 'Deleting...' : `Delete ${selectedIds.length} Assignments`}
        isLoading={isBulkDeleting}
        variant="danger"
      />
    </div>
  );
};

export default FacultyAssignmentsPage;
