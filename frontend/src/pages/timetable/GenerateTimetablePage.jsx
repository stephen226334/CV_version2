import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import api from '../../api/client';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Badge from '../../components/common/Badge';
import EmptyState from '../../components/common/EmptyState';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  Sparkles,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  BookOpen,
  User,
  Users,
  DoorOpen,
  Eye,
  Edit2,
  Save,
  Send,
  RefreshCw,
  Download,
  Filter,
  Search,
  Check,
  X,
  ChevronRight,
  ShieldAlert,
  Info,
  CalendarDays,
  Cpu,
  Trash2,
  CalendarCheck
} from 'lucide-react';
import {
  sortPeriodsChronologically,
  formatPeriodTimeRange
} from '../../utils/timetableSort';
import './GenerateTimetablePage.css';

/**
 * Coordinated Subject Color Palettes
 */
const SUBJECT_PALETTES = [
  { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af' }, // Blue
  { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534' }, // Green
  { bg: '#fefce8', border: '#fef08a', text: '#854d0e' }, // Amber
  { bg: '#faf5ff', border: '#e9d5ff', text: '#6b21a8' }, // Purple
  { bg: '#fff1f2', border: '#fecdd3', text: '#9f1239' }, // Rose
  { bg: '#f0fdfa', border: '#99f6e4', text: '#115e59' }, // Teal
  { bg: '#fff7ed', border: '#ffedd5', text: '#9a3412' }  // Orange
];

const getSubjectPalette = (subjectKey = '', isLab = false, isCombined = false) => {
  if (isCombined) {
    return {
      bg: '#fdf4ff',
      border: '#c084fc',
      borderStyle: 'dashed',
      borderWidth: '1.5px',
      text: '#581c87'
    };
  }
  let hash = 0;
  const str = String(subjectKey || 'SUB');
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % SUBJECT_PALETTES.length;
  return SUBJECT_PALETTES[idx];
};

const WORKING_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const GenerateTimetablePage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isDean } = useAuth();
  const { showSuccess, showError, showWarning, showToast } = useToast();

  const isDeanPortal = isDean || location.pathname.startsWith('/dean');
  const baseRoute = isDeanPortal ? '/dean' : '/admin';
  const apiPrefix = `${baseRoute}/excel-timetable`;

  // Main Job & Catalogs State
  const [job, setJob] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [catalogs, setCatalogs] = useState({
    semesters: [],
    sections: [],
    subjects: [],
    faculties: [],
    periods: [],
    classrooms: [],
    labs: [],
    auditoriums: []
  });

  // UI Flow & Loading State
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isSavingEdits, setIsSavingEdits] = useState(false);

  // File Upload State
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Extracted Records Filters & Search
  const [recordSearch, setRecordSearch] = useState('');
  const [recordFilterStatus, setRecordFilterStatus] = useState('ALL');
  const [recordFilterClass, setRecordFilterClass] = useState('ALL');

  // Remap Row Override Modal
  const [editingRow, setEditingRow] = useState(null);
  const [overrideForm, setOverrideForm] = useState({
    semesterId: '',
    sectionId: '',
    subjectId: '',
    facultyId: ''
  });

  // Class Section Timetable Grid Modal (Phase 6)
  const [selectedSectionCard, setSelectedSectionCard] = useState(null);
  const [activeGridSection, setActiveGridSection] = useState(null); // { card, session, entries }
  const [editingSessionSlot, setEditingSessionSlot] = useState(null); // { entry, day, period, index }
  const [slotForm, setSlotForm] = useState({
    day: 'Monday',
    periodId: '',
    subjectId: '',
    facultyId: '',
    roomType: 'Classroom',
    roomId: ''
  });
  const [slotConflictError, setSlotConflictError] = useState(null);

  // Publish Confirmation Dialog
  const [isPublishDialogOpen, setIsPublishDialogOpen] = useState(false);

  // 1. Initial Load: Check for active/recent job or catalogs
  const loadJobData = useCallback(async (jobId = null) => {
    setIsLoading(true);
    try {
      const endpoint = jobId ? `${apiPrefix}/jobs/${jobId}` : `${apiPrefix}/latest`;
      const res = await api.get(endpoint);
      if (res?.data?.job) {
        setJob(res.data.job);
        setSessions(res.data.sessions || []);
        if (res.data.catalogs) setCatalogs(res.data.catalogs);
      }
    } catch (err) {
      console.warn('No active timetable generation job loaded:', err.message);
    } finally {
      setIsLoading(false);
    }
  }, [apiPrefix]);

  useEffect(() => {
    loadJobData();
  }, [loadJobData]);

  // Handle Drag & Drop
  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleFileUpload(files[0]);
    }
  };

  // Upload & Parse Excel File
  const handleFileUpload = async (file) => {
    if (!file) return;
    const name = (file.name || '').toLowerCase();
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) {
      showError('Only Excel workbooks (.xlsx or .xls) are supported.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.upload(`${apiPrefix}/parse`, formData);
      if (res?.data?.job) {
        setJob(res.data.job);
        if (res.data.catalogs) setCatalogs(res.data.catalogs);
        setSessions([]);
        showSuccess(res.message || 'Excel sheet parsed and matched against Campus Synq master data.');
      }
    } catch (err) {
      const msg = err.data?.message || err.message || 'Failed to process Excel workbook.';
      setUploadError(msg);
      showError(msg);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Download Sample Excel File
  const handleDownloadSample = async (isOfficial = false) => {
    try {
      const token = api.getToken();
      const origin = import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/$/, '') : '';
      const url = `${origin}/api/v1${apiPrefix}/sample${isOfficial ? '?type=official' : ''}`;

      const response = await fetch(url, {
        headers: {
          Authorization: token ? `Bearer ${token}` : ''
        }
      });
      if (!response.ok) throw new Error('Failed to download preset/template');
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = isOfficial ? '1 DRAFT WORKLOAD.xlsx' : 'campus_synq_academic_assignments_sample.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
      showSuccess(isOfficial ? 'Official PG Workload preset downloaded.' : 'Sample template downloaded.');
    } catch (err) {
      showError('Unable to download Excel workbook.');
    }
  };

  // Instant Load of Official PG Preset from server
  const handleLoadOfficialPreset = async () => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const token = api.getToken();
      const origin = import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/$/, '') : '';
      const url = `${origin}/api/v1${apiPrefix}/preset`;

      const response = await fetch(url, {
        headers: {
          Authorization: token ? `Bearer ${token}` : ''
        }
      });
      if (!response.ok) throw new Error('Official preset workbook not accessible on server.');
      const blob = await response.blob();
      const file = new File([blob], '1 DRAFT WORKLOAD.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      await handleFileUpload(file);
    } catch (err) {
      const msg = err.message || 'Failed to load official preset.';
      setUploadError(msg);
      showError(msg);
      setIsUploading(false);
    }
  };

  // Open Remap Row Modal
  const handleOpenRemapModal = (row) => {
    setEditingRow(row);
    setOverrideForm({
      semesterId: row.overrides?.semesterId || row.semester?._id || '',
      sectionId: row.overrides?.sectionId || row.section?._id || '',
      subjectId: row.overrides?.subjectId || row.subject?._id || '',
      facultyId: row.overrides?.facultyId || row.faculty?._id || ''
    });
  };

  // Save Remap Row Override
  const handleSaveRowOverride = async () => {
    if (!job || !editingRow) return;

    const updatedRows = (job.rows || []).map((r) => {
      if (r.rowKey === editingRow.rowKey) {
        return {
          ...r,
          overrides: {
            ...r.overrides,
            ...overrideForm
          }
        };
      }
      return r;
    });

    try {
      const res = await api.request(`${apiPrefix}/jobs/${job._id}/rows`, {
        method: 'PUT',
        body: JSON.stringify({ rows: updatedRows })
      });
      if (res?.data?.job) {
        setJob(res.data.job);
        if (res.data.catalogs) setCatalogs(res.data.catalogs);
        showSuccess('Row mapping updated and re-validated.');
        setEditingRow(null);
      }
    } catch (err) {
      showError(err.message || 'Failed to update row mapping.');
    }
  };

  // Run Timetable Generation Engine
  const handleGenerateTimetables = async () => {
    if (!job) return;
    setIsGenerating(true);
    try {
      const res = await api.post(`${apiPrefix}/jobs/${job._id}/generate`, {
        academicYear: job.academicYear || '2026-2027'
      });
      if (res?.data?.job) {
        setJob(res.data.job);
        setSessions(res.data.sessions || []);
        if (res.data.catalogs) setCatalogs(res.data.catalogs);
        showSuccess('Weekly timetables generated successfully for all class sections.');
      }
    } catch (err) {
      const msg = err.data?.message || err.message || 'Timetable generation encountered conflicts.';
      showError(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  // Open Class-Wise Card Timetable Grid (Phase 6)
  const handleOpenClassGrid = (card) => {
    setSelectedSectionCard(card);

    // Find the session matching this card's sectionId
    const matchingSession = sessions.find((sess) => {
      return (
        (sess._id === card.sessionId) ||
        (sess.savedTimetables || []).some(
          (st) => (st.section?._id || st.section)?.toString() === card.sectionId?.toString()
        )
      );
    });

    let draftEntries = [];
    if (matchingSession) {
      const saved = (matchingSession.savedTimetables || []).find(
        (st) => (st.section?._id || st.section)?.toString() === card.sectionId?.toString()
      );
      if (saved && saved.entries) {
        draftEntries = saved.entries;
      } else {
        const queueItem = (matchingSession.sectionsQueue || []).find(
          (sq) => (sq.section?._id || sq.section)?.toString() === card.sectionId?.toString()
        );
        if (queueItem && queueItem.draftEntries) {
          draftEntries = queueItem.draftEntries;
        }
      }
    }

    setActiveGridSection({
      card,
      session: matchingSession,
      entries: [...draftEntries]
    });
  };

  // Open Slot Editor Modal
  const handleOpenSlotModal = (entry = null, defaultDay = 'Monday', defaultPeriod = null) => {
    setSlotConflictError(null);
    if (entry) {
      setEditingSessionSlot({ entry });
      setSlotForm({
        day: entry.day || defaultDay,
        periodId: entry.period?._id || entry.period || '',
        subjectId: entry.subject?._id || entry.subject || '',
        facultyId: entry.faculty?._id || entry.faculty || '',
        roomType: entry.roomType || 'Classroom',
        roomId: entry.roomId?._id || entry.roomId || ''
      });
    } else {
      setEditingSessionSlot({ entry: null });
      setSlotForm({
        day: defaultDay,
        periodId: defaultPeriod?._id || '',
        subjectId: '',
        facultyId: '',
        roomType: 'Classroom',
        roomId: ''
      });
    }
  };

  // Save Edited Slot (Re-validates conflicts)
  const handleSaveSlotEdit = async () => {
    if (!activeGridSection || !activeGridSection.session) {
      showError('No active generation session found.');
      return;
    }

    const { card, session, entries } = activeGridSection;
    const sectionId = card.sectionId;

    let updatedEntries = [...entries];

    if (editingSessionSlot?.entry) {
      // Update existing entry
      updatedEntries = updatedEntries.map((e) => {
        if (
          e.day === editingSessionSlot.entry.day &&
          (e.period?._id || e.period)?.toString() === (editingSessionSlot.entry.period?._id || editingSessionSlot.entry.period)?.toString()
        ) {
          return {
            ...e,
            day: slotForm.day,
            period: slotForm.periodId,
            subject: slotForm.subjectId,
            faculty: slotForm.facultyId,
            roomType: slotForm.roomType,
            roomId: slotForm.roomId
          };
        }
        return e;
      });
    } else {
      // Add new slot
      updatedEntries.push({
        day: slotForm.day,
        period: slotForm.periodId,
        subject: slotForm.subjectId,
        faculty: slotForm.facultyId,
        roomType: slotForm.roomType,
        roomId: slotForm.roomId
      });
    }

    // RULE 4: Practical Session Consecutive Limit (Client-side validation)
    const periodMap = new Map((catalogs.periods || []).map((p) => [p._id?.toString(), p]));
    const dayPracticalEntries = updatedEntries.filter((e) => {
      if (e.day !== slotForm.day) return false;
      if (e.isContinuousLab || e.roomType === 'Lab') return true;
      const sub = (catalogs.subjects || []).find((s) => s._id?.toString() === (e.subject?._id || e.subject)?.toString());
      if (sub && (sub.subjectType === 'Practical' || sub.subjectType === 'Lab')) return true;
      return false;
    });

    if (dayPracticalEntries.length > 0) {
      const orders = dayPracticalEntries.map((e) => {
        const pId = (e.period?._id || e.period)?.toString();
        const p = periodMap.get(pId);
        return p?.order || e.periodOrder || 1;
      });
      const uniqueOrders = Array.from(new Set(orders)).sort((a, b) => a - b);
      let streak = 0;
      let prev = null;
      let exceeded = false;
      for (const o of uniqueOrders) {
        if (prev !== null && o === prev + 1) {
          streak++;
        } else {
          streak = 1;
        }
        if (streak >= 3) {
          exceeded = true;
          break;
        }
        prev = o;
      }
      if (exceeded) {
        const errorMsg = 'Maximum two consecutive practical periods are allowed. Please select another period or day.';
        setSlotConflictError(errorMsg);
        showError(errorMsg);
        return;
      }
    }

    setIsSavingEdits(true);
    setSlotConflictError(null);

    try {
      const res = await api.post(`${apiPrefix}/jobs/${job._id}/save-section`, {
        sessionId: session._id,
        sectionId,
        draftEntries: updatedEntries
      });

      if (res?.data?.session) {
        showSuccess('Session updated and conflicts re-validated.');
        setEditingSessionSlot(null);

        // Update local state
        const newSessions = sessions.map((s) => (s._id === session._id ? res.data.session : s));
        setSessions(newSessions);

        if (res.data.job) {
          setJob(res.data.job);
        }

        // Reopen current card with fresh data
        const freshSaved = (res.data.session.savedTimetables || []).find(
          (st) => (st.section?._id || st.section)?.toString() === sectionId?.toString()
        );
        setActiveGridSection({
          card: {
            ...card,
            weeklySessions: updatedEntries.length,
            status: res.data.validation?.hasConflicts ? 'CONFLICT_DETECTED' : 'GENERATED',
            conflictCount: res.data.validation?.conflicts?.length || 0
          },
          session: res.data.session,
          entries: freshSaved?.entries || updatedEntries
        });
      }
    } catch (err) {
      const msg = err.data?.message || err.message || 'Cannot save this session due to conflicts.';
      setSlotConflictError(msg);
      showError(msg);
    } finally {
      setIsSavingEdits(false);
    }
  };

  // Remove Slot
  const handleDeleteSlot = async (entryToDelete) => {
    if (!activeGridSection || !activeGridSection.session) return;
    const { card, session, entries } = activeGridSection;
    const sectionId = card.sectionId;

    const updatedEntries = entries.filter(
      (e) => !(e.day === entryToDelete.day && (e.period?._id || e.period)?.toString() === (entryToDelete.period?._id || entryToDelete.period)?.toString())
    );

    setIsSavingEdits(true);
    try {
      const res = await api.post(`${apiPrefix}/jobs/${job._id}/save-section`, {
        sessionId: session._id,
        sectionId,
        draftEntries: updatedEntries
      });

      if (res?.data?.session) {
        showSuccess('Session removed.');
        setEditingSessionSlot(null);
        setActiveGridSection({
          ...activeGridSection,
          entries: updatedEntries
        });
        if (res.data.job) setJob(res.data.job);
      }
    } catch (err) {
      showError(err.message || 'Failed to remove session.');
    } finally {
      setIsSavingEdits(false);
    }
  };

  // Publish Job
  const handlePublishTimetable = async () => {
    if (!job) return;
    setIsPublishing(true);
    try {
      const res = await api.post(`${apiPrefix}/jobs/${job._id}/publish`);
      if (res?.data?.job) {
        setJob(res.data.job);
        showSuccess('Timetable successfully published into live academic operations!');
        setIsPublishDialogOpen(false);
      }
    } catch (err) {
      const msg = err.data?.message || err.message || 'Publishing failed. Resolve all conflicts first.';
      showError(msg);
    } finally {
      setIsPublishing(false);
    }
  };

  // Filtered Extracted Rows
  const filteredRows = useMemo(() => {
    if (!job || !Array.isArray(job.rows)) return [];
    return job.rows.filter((row) => {
      const matchesSearch =
        !recordSearch ||
        (row.className || '').toLowerCase().includes(recordSearch.toLowerCase()) ||
        (row.subjectName || '').toLowerCase().includes(recordSearch.toLowerCase()) ||
        (row.facultyName || '').toLowerCase().includes(recordSearch.toLowerCase()) ||
        (row.semesterLabel || '').toLowerCase().includes(recordSearch.toLowerCase());

      const matchesStatus =
        recordFilterStatus === 'ALL' ||
        (recordFilterStatus === 'VALID' && row.isValid) ||
        (recordFilterStatus === 'INVALID' && !row.isValid) ||
        (recordFilterStatus === 'UNMATCHED' && (row.sectionStatus !== 'MATCHED' || row.facultyStatus !== 'MATCHED' || row.subjectStatus !== 'MATCHED'));

      const matchesClass =
        recordFilterClass === 'ALL' || (row.className || '') === recordFilterClass;

      return matchesSearch && matchesStatus && matchesClass;
    });
  }, [job, recordSearch, recordFilterStatus, recordFilterClass]);

  // Unique Classes list for filter
  const uniqueClassNames = useMemo(() => {
    if (!job || !Array.isArray(job.rows)) return [];
    return [...new Set(job.rows.map((r) => r.className).filter(Boolean))];
  }, [job]);

  // Current Step Calculation
  const currentStep = useMemo(() => {
    if (!job) return 1;
    if (job.status === 'PUBLISHED') return 5;
    if (job.status === 'GENERATED' || job.status === 'DRAFT_SAVED') return 3;
    if (job.status === 'MATCHED') return 2;
    return 1;
  }, [job]);

  const sortedPeriods = useMemo(() => {
    return sortPeriodsChronologically(catalogs.periods || []);
  }, [catalogs.periods]);

  return (
    <div className="gtp-container">
      {/* Header Bar */}
      <div className="gtp-header">
        <div className="gtp-title-group">
          <div className="gtp-title-row">
            <div className="gtp-title-icon">
              <Sparkles size={22} />
            </div>
            <div>
              <h1 className="gtp-title">Generate Timetable</h1>
              <p className="gtp-subtitle">
                Upload your academic Excel sheet and automatically generate editable weekly timetables for every class section.
              </p>
            </div>
          </div>
        </div>

        <div className="gtp-header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleDownloadSample(true)}
            id="btn-download-official-preset"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <Download size={16} />
            <span>Official PG Preset</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleDownloadSample(false)}
            id="btn-download-sample-template"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <FileSpreadsheet size={16} />
            <span>Standard Template</span>
          </button>

          {job && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setJob(null);
                setSessions([]);
              }}
              id="btn-upload-new-file"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Upload size={16} />
              <span>New Upload</span>
            </button>
          )}

          {job && job.status !== 'PUBLISHED' && job.classCards?.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setIsPublishDialogOpen(true)}
              id="btn-open-publish-dialog"
              disabled={isPublishing || job.conflictReport?.canPublish === false}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Send size={16} />
              <span>Publish Timetable</span>
            </button>
          )}
        </div>
      </div>

      {/* Workflow Stepper */}
      <div className="gtp-stepper">
        <div className={`gtp-step-item ${currentStep === 1 ? 'active' : currentStep > 1 ? 'completed' : ''}`}>
          <div className="gtp-step-circle">{currentStep > 1 ? <Check size={16} /> : '1'}</div>
          <div className="gtp-step-label">
            <span className="gtp-step-title">Upload Excel</span>
            <span className="gtp-step-desc">Worksheets & headers</span>
          </div>
        </div>
        <div className={`gtp-step-connector ${currentStep > 1 ? 'completed' : ''}`} />

        <div className={`gtp-step-item ${currentStep === 2 ? 'active' : currentStep > 2 ? 'completed' : ''}`}>
          <div className="gtp-step-circle">{currentStep > 2 ? <Check size={16} /> : '2'}</div>
          <div className="gtp-step-label">
            <span className="gtp-step-title">Master Matching</span>
            <span className="gtp-step-desc">Faculty & class mapping</span>
          </div>
        </div>
        <div className={`gtp-step-connector ${currentStep > 2 ? 'completed' : ''}`} />

        <div className={`gtp-step-item ${currentStep === 3 ? 'active' : currentStep > 3 ? 'completed' : ''}`}>
          <div className="gtp-step-circle">{currentStep > 3 ? <Check size={16} /> : '3'}</div>
          <div className="gtp-step-label">
            <span className="gtp-step-title">Class Timetables</span>
            <span className="gtp-step-desc">Editable session cards</span>
          </div>
        </div>
        <div className={`gtp-step-connector ${currentStep > 3 ? 'completed' : ''}`} />

        <div className={`gtp-step-item ${currentStep === 4 ? 'active' : currentStep > 4 ? 'completed' : ''}`}>
          <div className="gtp-step-circle">{currentStep > 4 ? <Check size={16} /> : '4'}</div>
          <div className="gtp-step-label">
            <span className="gtp-step-title">Conflict Audit</span>
            <span className="gtp-step-desc">Capacity & overlap checks</span>
          </div>
        </div>
        <div className={`gtp-step-connector ${currentStep >= 5 ? 'completed' : ''}`} />

        <div className={`gtp-step-item ${currentStep === 5 ? 'completed' : ''}`}>
          <div className="gtp-step-circle">{currentStep === 5 ? <Check size={16} /> : '5'}</div>
          <div className="gtp-step-label">
            <span className="gtp-step-title">Live Schedule</span>
            <span className="gtp-step-desc">Scoped publication</span>
          </div>
        </div>
      </div>

      {/* STEP 1: Excel Upload Card (if no job uploaded yet) */}
      {!job && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            className={`gtp-upload-card ${isDragging ? 'dragging' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
              accept=".xlsx, .xls"
              style={{ display: 'none' }}
              id="input-excel-file"
            />

            <div className="gtp-upload-icon-wrapper">
              {isUploading ? <RefreshCw size={28} className="animate-spin" /> : <FileSpreadsheet size={32} />}
            </div>

            <h3 className="gtp-upload-title">
              {isUploading ? 'Analyzing Academic Spreadsheet...' : 'Select or Drag & Drop Academic Excel Sheet'}
            </h3>

            <p className="gtp-upload-subtitle">
              Supports the <strong>Official Department PG Workload preset</strong> and standard 4-column sheets (Class, Semester, Subject, Faculty).
            </p>

            <div className="gtp-file-types-hint">
              <Upload size={14} />
              <span>Supports .xlsx and .xls workbooks • Auto-detects '#NAME?' formula and short codes</span>
            </div>

            {uploadError && (
              <div style={{ marginTop: '16px', color: '#dc2626', fontSize: '0.875rem' }}>
                <AlertTriangle size={16} style={{ display: 'inline', verticalAlign: 'text-bottom', marginRight: '6px' }} />
                {uploadError}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Quick start with the official preset:</span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLoadOfficialPreset}
              disabled={isUploading}
              id="btn-load-official-preset"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#f5f3ff', borderColor: '#c4b5fd', color: '#6d28d9', fontWeight: 600 }}
            >
              <Sparkles size={16} />
              <span>Load Official PG Workload Preset (1 DRAFT WORKLOAD.xlsx)</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Extracted & Generated Content Area */}
      {job && (
        <>
          {/* Summary Metrics Grid */}
          <div className="gtp-metrics-grid">
            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#ede9fe', color: '#7c3aed' }}>
                <FileSpreadsheet size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.stats?.totalRows || job.rows?.length || 0}</span>
                <span className="gtp-metric-label">Total Rows</span>
              </div>
            </div>

            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#dcfce7', color: '#16a34a' }}>
                <CheckCircle2 size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.mappingSummary?.validRows ?? job.stats?.validRows ?? 0}</span>
                <span className="gtp-metric-label">Valid Rows</span>
              </div>
            </div>

            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#fee2e2', color: '#dc2626' }}>
                <AlertTriangle size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.mappingSummary?.invalidRows ?? job.stats?.invalidRows ?? 0}</span>
                <span className="gtp-metric-label">Validation Errors</span>
              </div>
            </div>

            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#e0f2fe', color: '#0284c7' }}>
                <Layers size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.stats?.uniqueClasses || job.mappingSummary?.uniqueMatchedSections || 0}</span>
                <span className="gtp-metric-label">Classes / Sections</span>
              </div>
            </div>

            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#fef3c7', color: '#d97706' }}>
                <CalendarDays size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.stats?.uniqueSemesters || job.mappingSummary?.uniqueMatchedSemesters || 0}</span>
                <span className="gtp-metric-label">Semesters</span>
              </div>
            </div>

            <div className="gtp-metric-card">
              <div className="gtp-metric-icon" style={{ background: '#f3e8ff', color: '#9333ea' }}>
                <Users size={20} />
              </div>
              <div className="gtp-metric-content">
                <span className="gtp-metric-value">{job.stats?.uniqueFaculty || 0}</span>
                <span className="gtp-metric-label">Faculty Assigned</span>
              </div>
            </div>
          </div>

          {/* STEP 3: Class-Wise Timetable Cards (Phase 6 UI Requirement) */}
          {job.classCards && job.classCards.length > 0 && (
            <div className="gtp-section-card">
              <div className="gtp-section-header">
                <div>
                  <h3 className="gtp-section-title">
                    <CalendarCheck size={18} className="text-purple" />
                    <span>Class-Wise Timetable Cards</span>
                  </h3>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.825rem', color: '#64748b' }}>
                    Individually generated weekly timetables for each class section. Click View / Edit to inspect and modify session allocations.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleGenerateTimetables}
                    disabled={isGenerating}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <RefreshCw size={14} className={isGenerating ? 'animate-spin' : ''} />
                    <span>Regenerate All</span>
                  </button>
                </div>
              </div>

              <div className="gtp-cards-grid">
                {job.classCards.map((card, idx) => {
                  const isConflict = card.status === 'CONFLICT_DETECTED' || card.conflictCount > 0;
                  const isPublished = card.status === 'PUBLISHED' || job.status === 'PUBLISHED';

                  return (
                    <div key={`card-${card.sectionId}-${idx}`} className="gtp-class-card">
                      <div className="gtp-class-card-top">
                        <div>
                          <h4 className="gtp-class-name">
                            {card.className || `Section ${idx + 1}`}
                          </h4>
                          <div className="gtp-class-meta">
                            {card.semesterName || 'Semester'} • Academic Year {card.academicYear || '2026-2027'}
                          </div>
                        </div>

                        <div>
                          {isPublished ? (
                            <span className="gtp-badge" style={{ background: '#f3e8ff', color: '#7c3aed' }}>
                              <Check size={12} /> Published
                            </span>
                          ) : isConflict ? (
                            <span className="gtp-badge gtp-badge-unmatched">
                              <AlertTriangle size={12} /> Conflict ({card.conflictCount})
                            </span>
                          ) : (
                            <span className="gtp-badge gtp-badge-matched">
                              <CheckCircle2 size={12} /> Generated
                            </span>
                          )}
                          {card.hasPendingFacultyMapping && (
                            <div style={{ marginTop: '4px', textAlign: 'right' }}>
                              <span style={{ fontSize: '0.68rem', background: '#fef3c7', color: '#92400e', padding: '2px 6px', borderRadius: '4px' }}>
                                Codes Pending Mapping
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="gtp-card-stats">
                        <div className="gtp-stat-box">
                          <span className="gtp-stat-val">{card.weeklySessions || 0}</span>
                          <span className="gtp-stat-lbl">Sessions</span>
                        </div>
                        <div className="gtp-stat-box">
                          <span className="gtp-stat-val">{card.subjectCount || 0}</span>
                          <span className="gtp-stat-lbl">Subjects</span>
                        </div>
                        <div className="gtp-stat-box">
                          <span className="gtp-stat-val">{card.facultyCount || 0}</span>
                          <span className="gtp-stat-lbl">Faculty</span>
                        </div>
                      </div>

                      <div className="gtp-class-card-footer">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleOpenClassGrid(card)}
                          id={`btn-view-edit-${card.sectionId}`}
                          style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        >
                          <Edit2 size={14} />
                          <span>View / Edit Timetable</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 4: Conflict Report Card (Phase 7) */}
          {job.conflictReport && (
            <div className={`gtp-conflict-card ${job.conflictReport.canPublish ? 'all-clear' : ''}`}>
              <div className="gtp-section-header">
                <h3 className="gtp-section-title">
                  {job.conflictReport.canPublish ? (
                    <CheckCircle2 size={18} className="text-success" />
                  ) : (
                    <ShieldAlert size={18} style={{ color: '#ea580c' }} />
                  )}
                  <span>
                    {job.conflictReport.canPublish
                      ? 'Timetable Conflict Audit: Zero Conflicts Detected'
                      : 'Scheduling Conflict & Feasibility Report'}
                  </span>
                </h3>
              </div>

              <div className="gtp-conflict-stats-row">
                <div className="gtp-conflict-pill success">
                  <Check size={14} />
                  <span>Allocated: {job.conflictReport.totalSessionsAllocated || 0} sessions</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.totalSessionsNotAllocated > 0 ? 'has-issues' : ''}`}>
                  <span>Unallocated: {job.conflictReport.totalSessionsNotAllocated || 0}</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.facultyConflicts > 0 ? 'has-issues' : ''}`}>
                  <span>Faculty Conflicts: {job.conflictReport.facultyConflicts || 0}</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.roomConflicts > 0 ? 'has-issues' : ''}`}>
                  <span>Room Conflicts: {job.conflictReport.roomConflicts || 0}</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.sectionConflicts > 0 ? 'has-issues' : ''}`}>
                  <span>Section Conflicts: {job.conflictReport.sectionConflicts || 0}</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.practicalFailures > 0 ? 'has-issues' : ''}`}>
                  <span>Lab Failures: {job.conflictReport.practicalFailures || 0}</span>
                </div>

                <div className={`gtp-conflict-pill ${job.conflictReport.unresolvedExcelMappings > 0 ? 'has-issues' : ''}`}>
                  <span>Unresolved Excel Rows: {job.conflictReport.unresolvedExcelMappings || 0}</span>
                </div>

                <div className="gtp-conflict-pill success" title="Rule 1: 4 teaching sessions per faculty per day target (2 Morning, 2 Afternoon)">
                  <Check size={14} />
                  <span>Rule 1: Workload Target 4 (2M/2A)</span>
                </div>

                <div className="gtp-conflict-pill success" title="Rule 2: Maximum 2 occurrences of same subject per class per day">
                  <Check size={14} />
                  <span>Rule 2: Max 2 Subject/Day</span>
                </div>

                <div className="gtp-conflict-pill success" title="Rule 3: Mixed & balanced timetable allocation avoiding repetitive daily sequences">
                  <Check size={14} />
                  <span>Rule 3: Varied Allocation</span>
                </div>

                <div className="gtp-conflict-pill success" title="Rule 4: Maximum 2 consecutive practical periods per class on any day">
                  <Check size={14} />
                  <span>Rule 4: Max 2 Consecutive Labs</span>
                </div>
              </div>

              {job.conflictReport.conflicts && job.conflictReport.conflicts.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                  {job.conflictReport.conflicts.map((conf, idx) => (
                    <div key={`conf-${idx}`} className="gtp-conflict-item">
                      <AlertTriangle size={16} style={{ color: '#ea580c', flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong>{conf.class ? `${conf.class}: ` : ''}</strong>
                        {conf.reason || conf.message || 'Scheduling constraint violation'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Extracted Records & Database Matching Table (Phase 3 & 4) */}
          <div className="gtp-section-card">
            <div className="gtp-section-header">
              <div>
                <h3 className="gtp-section-title">
                  <FileSpreadsheet size={18} className="text-purple" />
                  <span>Extracted Academic Assignments from Excel</span>
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.825rem', color: '#64748b' }}>
                  File: <strong>{job.filename}</strong> • Worksheets: {(job.worksheets || []).join(', ')}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                {/* Search */}
                <div style={{ position: 'relative', width: '220px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
                  <input
                    type="text"
                    className="gtp-input"
                    placeholder="Search records..."
                    value={recordSearch}
                    onChange={(e) => setRecordSearch(e.target.value)}
                    style={{ paddingLeft: '32px', width: '100%', height: '36px' }}
                  />
                </div>

                {/* Filter Status */}
                <select
                  className="gtp-select"
                  value={recordFilterStatus}
                  onChange={(e) => setRecordFilterStatus(e.target.value)}
                  style={{ height: '36px' }}
                >
                  <option value="ALL">All Records</option>
                  <option value="VALID">Valid Only</option>
                  <option value="INVALID">With Errors</option>
                  <option value="UNMATCHED">Unmatched DB</option>
                </select>

                {/* Filter Class */}
                {uniqueClassNames.length > 1 && (
                  <select
                    className="gtp-select"
                    value={recordFilterClass}
                    onChange={(e) => setRecordFilterClass(e.target.value)}
                    style={{ height: '36px' }}
                  >
                    <option value="ALL">All Classes</option>
                    {uniqueClassNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}

                {/* Trigger Generation */}
                {job.mappingSummary?.validRows > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleGenerateTimetables}
                    disabled={isGenerating}
                    id="btn-generate-timetables"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', height: '36px' }}
                  >
                    {isGenerating ? <RefreshCw size={15} className="animate-spin" /> : <Sparkles size={15} />}
                    <span>{isGenerating ? 'Generating...' : 'Generate Timetables'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Official Preset Detection & Academic Session Banner */}
            {(job.presetMetadata || job.detectedPreset) && (
              <div className="gtp-official-preset-banner">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                  <Sparkles size={22} style={{ color: '#7c3aed', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontWeight: 700, color: '#4c1d95', fontSize: '0.98rem' }}>
                      {job.presetMetadata?.department || 'Department of Computer Science (PG)'} — Current Academic Session: {job.presetMetadata?.academicSession || job.academicSession || 'EVEN SEM 2025-26'}
                    </div>
                    <div style={{ fontSize: '0.825rem', color: '#6d28d9', marginTop: '4px', lineHeight: 1.45 }}>
                      {job.presetMetadata?.formulaIssue?.explanation ||
                        "Official Department Workload preset detected. Unresolved '#NAME?' header formula ('B4:H112Class') was mapped to per-row Class Section Codes. Faculty short codes are preserved as source identifiers (pending profile mapping)."}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Table of Rows */}
            <div className="gtp-table-container">
              <table className="gtp-table">
                <thead>
                  <tr>
                    <th style={{ width: '45px' }}>#</th>
                    <th>Class / Section</th>
                    <th>Semester</th>
                    <th>Subject Name</th>
                    <th>Type / Hours</th>
                    <th>Faculty (Short Code)</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>
                        No records match current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => (
                      <tr key={row.rowKey} className={!row.isValid ? 'has-error' : ''}>
                        <td style={{ fontWeight: 600, color: '#64748b' }}>{row.excelRowNumber}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{row.className}</div>
                          {row.section ? (
                            <div style={{ fontSize: '0.75rem', color: '#16a34a' }}>Matched: {row.section.name}</div>
                          ) : (
                            <div style={{ fontSize: '0.75rem', color: '#dc2626' }}>Not matched in DB</div>
                          )}
                        </td>
                        <td>
                          <div>{row.semesterLabel}</div>
                          {row.semester && (
                            <div style={{ fontSize: '0.75rem', color: '#16a34a' }}>Matched: {row.semester.name}</div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{row.subjectName}</div>
                          {row.subject ? (
                            <div style={{ fontSize: '0.75rem', color: '#16a34a' }}>
                              {row.subject.code || ''} • {row.subject.credits || 3} Credits ({row.subject.subjectType || 'Theory'})
                            </div>
                          ) : (
                            <div style={{ fontSize: '0.75rem', color: '#dc2626' }}>Subject missing from DB</div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                            {row.particulars || (row.practicalHours > 0 ? 'Practical' : 'Theory')}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                            {row.theoryHours > 0 ? `${row.theoryHours}h Theory ` : ''}
                            {row.practicalHours > 0 ? `${row.practicalHours}h Lab ` : ''}
                            {row.totalHours > 0 ? `(${row.totalHours}h Total)` : ''}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>{row.facultyCode || row.facultyName}</span>
                            {row.facultyStatus === 'PENDING_MAPPING' && (
                              <span style={{ background: '#fef3c7', color: '#92400e', fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px' }}>
                                Short Code
                              </span>
                            )}
                          </div>
                          {row.faculty ? (
                            <div style={{ fontSize: '0.75rem', color: '#16a34a' }}>
                              {row.faculty.fullName} ({row.faculty.facultyId || ''})
                            </div>
                          ) : row.facultyStatus === 'PENDING_MAPPING' ? (
                            <div style={{ fontSize: '0.74rem', color: '#854d0e', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <Clock size={11} /> Pending profile mapping
                            </div>
                          ) : (
                            <div style={{ fontSize: '0.75rem', color: '#dc2626' }}>Faculty missing from DB</div>
                          )}
                        </td>
                        <td>
                          {row.isValid ? (
                            <span className="gtp-badge gtp-badge-matched">
                              <CheckCircle2 size={12} /> Matched
                            </span>
                          ) : row.facultyStatus === 'AMBIGUOUS' || row.subjectStatus === 'AMBIGUOUS' ? (
                            <span className="gtp-badge gtp-badge-ambiguous">
                              <AlertTriangle size={12} /> Ambiguous
                            </span>
                          ) : (
                            <span className="gtp-badge gtp-badge-unmatched">
                              <X size={12} /> Unresolved
                            </span>
                          )}
                          {row.errors && row.errors.length > 0 && (
                            <div style={{ fontSize: '0.72rem', color: '#dc2626', marginTop: '4px' }}>
                              {row.errors[0]}
                            </div>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleOpenRemapModal(row)}
                            title="Remap database entity override"
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                          >
                            <Edit2 size={12} /> Remap
                          </button>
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

      {/* MODAL 1: Remap Database Entities for Row */}
      {editingRow && (
        <Modal
          isOpen={Boolean(editingRow)}
          onClose={() => setEditingRow(null)}
          title={`Remap Database Records for Row #${editingRow.excelRowNumber}`}
          maxWidth="560px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ fontSize: '0.875rem', color: '#64748b', margin: 0 }}>
              Correct or explicitly associate spreadsheet record values with existing Campus Synq entities.
            </p>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Spreadsheet Class: <strong>{editingRow.className}</strong></label>
              <select
                className="gtp-select"
                value={overrideForm.sectionId}
                onChange={(e) => setOverrideForm({ ...overrideForm, sectionId: e.target.value })}
              >
                <option value="">-- Choose Class Section from Database --</option>
                {(catalogs.sections || []).map((sec) => (
                  <option key={sec._id} value={sec._id}>
                    {sec.name} {sec.semester ? `(${sec.semester.name || 'Semester'})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Spreadsheet Semester: <strong>{editingRow.semesterLabel}</strong></label>
              <select
                className="gtp-select"
                value={overrideForm.semesterId}
                onChange={(e) => setOverrideForm({ ...overrideForm, semesterId: e.target.value })}
              >
                <option value="">-- Choose Semester from Database --</option>
                {(catalogs.semesters || []).map((sem) => (
                  <option key={sem._id} value={sem._id}>
                    {sem.name} ({sem.academicYear || '2026-2027'})
                  </option>
                ))}
              </select>
            </div>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Spreadsheet Subject: <strong>{editingRow.subjectName}</strong></label>
              <select
                className="gtp-select"
                value={overrideForm.subjectId}
                onChange={(e) => setOverrideForm({ ...overrideForm, subjectId: e.target.value })}
              >
                <option value="">-- Choose Subject from Database --</option>
                {(catalogs.subjects || []).map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.name} [{sub.code || ''}] • {sub.credits || 3}cr ({sub.subjectType || 'Theory'})
                  </option>
                ))}
              </select>
            </div>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Spreadsheet Faculty: <strong>{editingRow.facultyName}</strong></label>
              <select
                className="gtp-select"
                value={overrideForm.facultyId}
                onChange={(e) => setOverrideForm({ ...overrideForm, facultyId: e.target.value })}
              >
                <option value="">-- Choose Faculty from Database --</option>
                {(catalogs.faculties || []).map((fac) => (
                  <option key={fac._id} value={fac._id}>
                    {fac.fullName} ({fac.facultyId || ''}) - {fac.designation || 'Faculty'}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setEditingRow(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSaveRowOverride}>
                Save & Re-Match
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 2: Interactive Class-Section Timetable Grid (Phase 6) */}
      {activeGridSection && (
        <Modal
          isOpen={Boolean(activeGridSection)}
          onClose={() => setActiveGridSection(null)}
          title={`Weekly Timetable — ${activeGridSection.card?.className || 'Class Section'}`}
          maxWidth="1200px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontSize: '0.875rem', color: '#64748b' }}>
                Semester: <strong>{activeGridSection.card?.semesterName}</strong> • Weekly Sessions: <strong>{activeGridSection.entries?.length || 0}</strong> • Status:{' '}
                <span className="gtp-badge gtp-badge-matched">{activeGridSection.card?.status}</span>
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleOpenSlotModal(null, 'Monday', sortedPeriods[0])}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Sparkles size={14} />
                <span>Add Scheduled Session</span>
              </button>
            </div>

            {/* Weekly Timetable Grid */}
            <div className="gtp-grid-container">
              <table className="gtp-timetable-grid">
                <thead>
                  <tr>
                    <th style={{ width: '110px' }}>Day</th>
                    {sortedPeriods.map((period) => (
                      <th key={period._id}>
                        <div style={{ fontWeight: 700 }}>{period.periodNumber}</div>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                          {formatPeriodTimeRange(period)}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {WORKING_DAYS.map((day) => (
                    <tr key={day}>
                      <td className="gtp-day-cell">{day}</td>
                      {sortedPeriods.map((period) => {
                        const matchingEntries = (activeGridSection.entries || []).filter(
                          (e) =>
                            e.day === day &&
                            (e.period?._id || e.period)?.toString() === period._id.toString()
                        );

                        return (
                          <td
                            key={`${day}-${period._id}`}
                            className="gtp-slot-cell"
                            onClick={() => {
                              if (matchingEntries.length > 0) {
                                handleOpenSlotModal(matchingEntries[0], day, period);
                              } else {
                                handleOpenSlotModal(null, day, period);
                              }
                            }}
                          >
                            {matchingEntries.length > 0 ? (
                              matchingEntries.map((sessionEntry, sIdx) => {
                                const subName = sessionEntry.subject?.name || 'Subject';
                                const subCode = sessionEntry.subject?.code || '';
                                const facName = sessionEntry.faculty?.fullName || 'Faculty';
                                const roomName = sessionEntry.roomDetails?.roomNumber || sessionEntry.roomDetails?.name || sessionEntry.roomType || 'Venue';
                                const isLab = sessionEntry.isContinuousLab || sessionEntry.subject?.subjectType === 'Practical';
                                const palette = getSubjectPalette(subName, isLab, sessionEntry.isCombinedClass);

                                return (
                                  <div
                                    key={`entry-${sIdx}`}
                                    className="gtp-session-pill"
                                    style={{
                                      backgroundColor: palette.bg,
                                      borderColor: palette.border,
                                      color: palette.text
                                    }}
                                  >
                                    <div className="gtp-session-subject">
                                      {subName} {subCode ? `(${subCode})` : ''}
                                    </div>
                                    <div className="gtp-session-faculty">
                                      <User size={11} /> {facName}
                                    </div>
                                    <div className="gtp-session-room">
                                      <DoorOpen size={11} /> {roomName}
                                      {isLab && (
                                        <span style={{ marginLeft: '4px', background: '#e0e7ff', padding: '1px 4px', borderRadius: '4px', fontSize: '0.65rem' }}>
                                          LAB
                                        </span>
                                      )}
                                      {sessionEntry.isCombinedClass && (
                                        <span style={{ marginLeft: '4px', background: '#fae8ff', padding: '1px 4px', borderRadius: '4px', fontSize: '0.65rem' }}>
                                          COMBINED
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="gtp-empty-slot">
                                <span>+ Add Slot</span>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setActiveGridSection(null)}
              >
                Close Timetable View
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3: Edit Single Session Slot (Phase 6 Slot Editor) */}
      {editingSessionSlot && (
        <Modal
          isOpen={Boolean(editingSessionSlot)}
          onClose={() => setEditingSessionSlot(null)}
          title={editingSessionSlot.entry ? 'Edit Timetable Session Slot' : 'Add Timetable Session Slot'}
          maxWidth="520px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {slotConflictError && (
              <div style={{ background: '#fee2e2', border: '1px solid #f87171', borderRadius: '8px', padding: '10px', color: '#b91c1c', fontSize: '0.85rem' }}>
                <AlertTriangle size={16} style={{ display: 'inline', marginRight: '6px', verticalAlign: 'text-bottom' }} />
                {slotConflictError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="gtp-form-group">
                <label className="gtp-form-label">Day of Week</label>
                <select
                  className="gtp-select"
                  value={slotForm.day}
                  onChange={(e) => setSlotForm({ ...slotForm, day: e.target.value })}
                >
                  {WORKING_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gtp-form-group">
                <label className="gtp-form-label">Period</label>
                <select
                  className="gtp-select"
                  value={slotForm.periodId}
                  onChange={(e) => setSlotForm({ ...slotForm, periodId: e.target.value })}
                >
                  <option value="">-- Choose Period --</option>
                  {sortedPeriods.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.periodNumber} ({formatPeriodTimeRange(p)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Subject</label>
              <select
                className="gtp-select"
                value={slotForm.subjectId}
                onChange={(e) => setSlotForm({ ...slotForm, subjectId: e.target.value })}
              >
                <option value="">-- Choose Subject --</option>
                {(catalogs.subjects || []).map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.name} [{sub.code || ''}] • {sub.credits || 3} cr ({sub.subjectType || 'Theory'})
                  </option>
                ))}
              </select>
            </div>

            <div className="gtp-form-group">
              <label className="gtp-form-label">Faculty Member</label>
              <select
                className="gtp-select"
                value={slotForm.facultyId}
                onChange={(e) => setSlotForm({ ...slotForm, facultyId: e.target.value })}
              >
                <option value="">-- Choose Faculty --</option>
                {(catalogs.faculties || []).map((fac) => (
                  <option key={fac._id} value={fac._id}>
                    {fac.fullName} ({fac.facultyId || ''}) - {fac.designation || 'Faculty'}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="gtp-form-group">
                <label className="gtp-form-label">Venue Type</label>
                <select
                  className="gtp-select"
                  value={slotForm.roomType}
                  onChange={(e) => setSlotForm({ ...slotForm, roomType: e.target.value, roomId: '' })}
                >
                  <option value="Classroom">Classroom</option>
                  <option value="Lab">Laboratory</option>
                  <option value="Auditorium">Auditorium</option>
                </select>
              </div>

              <div className="gtp-form-group">
                <label className="gtp-form-label">Allocated Room / Lab</label>
                <select
                  className="gtp-select"
                  value={slotForm.roomId}
                  onChange={(e) => setSlotForm({ ...slotForm, roomId: e.target.value })}
                >
                  <option value="">-- Choose Venue --</option>
                  {slotForm.roomType === 'Classroom' &&
                    (catalogs.classrooms || []).map((rm) => (
                      <option key={rm._id} value={rm._id}>
                        {rm.roomNumber} (Cap: {rm.capacity || 60})
                      </option>
                    ))}
                  {slotForm.roomType === 'Lab' &&
                    (catalogs.labs || []).map((lb) => (
                      <option key={lb._id} value={lb._id}>
                        {lb.labNumber || lb.labName} (Cap: {lb.capacity || 60})
                      </option>
                    ))}
                  {slotForm.roomType === 'Auditorium' &&
                    (catalogs.auditoriums || []).map((aud) => (
                      <option key={aud._id} value={aud._id}>
                        {aud.name || aud.roomNumber}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px' }}>
              {editingSessionSlot.entry ? (
                <button
                  type="button"
                  className="btn btn-secondary text-danger"
                  onClick={() => handleDeleteSlot(editingSessionSlot.entry)}
                  disabled={isSavingEdits}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Trash2 size={14} />
                  <span>Delete Session</span>
                </button>
              ) : (
                <div />
              )}

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingSessionSlot(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSaveSlotEdit}
                  disabled={isSavingEdits || !slotForm.periodId || !slotForm.subjectId || !slotForm.facultyId}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Save size={14} />
                  <span>{isSavingEdits ? 'Validating...' : 'Save & Re-Validate'}</span>
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* CONFIRM DIALOG: Publish Timetable into Live System */}
      <ConfirmDialog
        isOpen={isPublishDialogOpen}
        onClose={() => setIsPublishDialogOpen(false)}
        onConfirm={handlePublishTimetable}
        title="Publish Weekly Timetable"
        message="Are you sure you want to publish these generated schedules into the live academic timetable? This action will safely scope updates to the generated sections without modifying any other semesters or sections."
        confirmText={isPublishing ? 'Publishing...' : 'Publish Timetable'}
        cancelText="Keep as Draft"
        variant="primary"
      />
    </div>
  );
};

export default GenerateTimetablePage;

