import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import api from '../../api/client';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Badge from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  BookOpen,
  CalendarDays,
  Layers,
  Users,
  Clock,
  Sparkles,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  Info,
  Sliders,
  X,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Calculator,
  Building2,
  Cpu,
  DoorOpen,
  GraduationCap,
  Loader2
} from 'lucide-react';
import './ConfigureClassSubjectsPage.css';
import { sortPeriodsChronologically } from '../../utils/timetableSort';

// Helper to convert time string (e.g. "9:30 AM") to minutes since midnight
const parseTimeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridian = match[3].toUpperCase();
  if (meridian === 'AM' && hours === 12) hours = 0;
  if (meridian === 'PM' && hours !== 12) hours += 12;
  return hours * 60 + minutes;
};

export const ConfigureClassSubjectsPage = () => {
  const { user, isDean } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const baseRoute = isDean ? '/dean' : '/admin';

  // Master Data
  const [academicYears, setAcademicYears] = useState(['2026-2027', '2025-2026']);
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [faculties, setFaculties] = useState([]);
  const [classrooms, setClassrooms] = useState([]);
  const [labs, setLabs] = useState([]);
  const [periods, setPeriods] = useState([]);

  // Selection state
  const [selectedAcademicYear, setSelectedAcademicYear] = useState('2026-2027');
  const [selectedSemester, setSelectedSemester] = useState('');
  const [selectedSection, setSelectedSection] = useState('');

  // Configurable Class Period Range (Authoritative Periods Module)
  const [selectedStartPeriod, setSelectedStartPeriod] = useState('');
  const [selectedEndPeriod, setSelectedEndPeriod] = useState('');

  // Autosave Status: 'idle' | 'saving' | 'saved' | 'error'
  const [autosaveStatus, setAutosaveStatus] = useState('idle');
  const [autosaveError, setAutosaveError] = useState(null);
  const autosaveTimerRef = useRef(null);

  // Unsaved changes tracking
  const [isDirty, setIsDirty] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  // Table Assignments State
  const [assignments, setAssignments] = useState([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(false);

  // Inline Combine Class dropdown popover state
  const [openCombineRowIndex, setOpenCombineRowIndex] = useState(null);
  const combineDropdownRef = useRef(null);

  // Create Subject Modal State
  const [isCreateSubjectOpen, setIsCreateSubjectOpen] = useState(false);
  const [newSubjectRowIndex, setNewSubjectRowIndex] = useState(null);
  const [newSubjectForm, setNewSubjectForm] = useState({
    name: '',
    code: '',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom'
  });
  const [isCreatingSubject, setIsCreatingSubject] = useState(false);

  // Summary Report for Generation Readiness
  const [summaryReport, setSummaryReport] = useState(null);
  const [isValidatingReadiness, setIsValidatingReadiness] = useState(false);

  // Close combine dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (combineDropdownRef.current && !combineDropdownRef.current.contains(event.target)) {
        setOpenCombineRowIndex(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 1. Initial Load of Master Data (Including Authoritative Periods)
  useEffect(() => {
    const loadAcademicData = async () => {
      try {
        const [semRes, secRes, subRes, facRes, crRes, labRes, perRes] = await Promise.all([
          api.get('/admin/semesters'),
          api.get('/admin/class-sections'),
          api.get('/admin/subjects'),
          api.get('/admin/faculty'),
          api.get('/admin/classrooms'),
          api.get('/admin/labs'),
          api.get('/admin/periods')
        ]);

        if (semRes?.data) setSemesters(semRes.data);
        if (secRes?.data) setSections(secRes.data);
        if (subRes?.data) setSubjects(subRes.data);
        if (facRes?.data) setFaculties(facRes.data);
        if (crRes?.data) setClassrooms(crRes.data);
        if (labRes?.data) setLabs(labRes.data);
        if (perRes?.data) setPeriods(perRes.data);

        // Derive academic years
        if (semRes?.data && semRes.data.length > 0) {
          const yrs = Array.from(new Set(semRes.data.map((s) => s.academicYear).filter(Boolean)));
          if (yrs.length > 0) {
            setAcademicYears(yrs);
            const preferredYr = yrs.includes('2026-2027') ? '2026-2027' : yrs[0];
            const initialYr = searchParams.get('academicYear') || preferredYr;
            setSelectedAcademicYear(initialYr);

            const activeSem = semRes.data.find(
              (s) => s.academicYear === initialYr && s.name === 'Semester 1'
            ) || semRes.data.find(
              (s) => s.academicYear === initialYr && (s.isActive || s.status === 'ACTIVE')
            ) || semRes.data.find((s) => s.academicYear === initialYr) || semRes.data[0];

            if (activeSem) {
              const urlSemId = searchParams.get('semesterId');
              setSelectedSemester(urlSemId || activeSem._id);
            }
          }
        }
      } catch (err) {
        showToast('Error loading initial academic data', 'error');
      }
    };

    loadAcademicData();
  }, [showToast, searchParams]);

  // Available sections filtered by semester
  const availableSections = useMemo(() => {
    if (!selectedSemester) return [];
    return sections.filter((sec) => {
      const sSemId = sec.semester?._id || sec.semester;
      return sSemId?.toString() === selectedSemester.toString();
    });
  }, [sections, selectedSemester]);

  // Set default section when availableSections changes
  useEffect(() => {
    if (availableSections.length > 0) {
      const urlSecId = searchParams.get('sectionId');
      if (urlSecId && availableSections.some((s) => s._id.toString() === urlSecId.toString())) {
        setSelectedSection(urlSecId);
      } else if (!selectedSection || !availableSections.some((s) => s._id.toString() === selectedSection.toString())) {
        setSelectedSection(availableSections[0]._id);
      }
    } else {
      setSelectedSection('');
    }
  }, [availableSections, searchParams, selectedSection]);

  // Current semester and section objects
  const currentSemesterDoc = useMemo(() => {
    return semesters.find((s) => s._id.toString() === selectedSemester.toString());
  }, [semesters, selectedSemester]);

  const currentSectionDoc = useMemo(() => {
    return sections.find((s) => s._id.toString() === selectedSection.toString());
  }, [sections, selectedSection]);

  // Available subjects for the semester
  const availableSubjects = useMemo(() => {
    if (!selectedSemester) return [];
    return subjects.filter((s) => {
      const semId = s.semester?._id || s.semester;
      return semId && semId.toString() === selectedSemester.toString();
    });
  }, [subjects, selectedSemester]);

  // 2. Load Class Assignments and Timing Configuration
  const loadClassConfiguration = useCallback(async () => {
    if (!selectedSemester || !selectedSection) {
      setAssignments([]);
      return;
    }

    setIsLoadingAssignments(true);
    try {
      // Load Faculty Assignments
      const assignRes = await api.get('/admin/faculty-assignments', {
        semester: selectedSemester,
        section: selectedSection
      });

      if (assignRes?.data) {
        const formatted = assignRes.data.map((item) => ({
          _id: item._id,
          subject: item.subject?._id || item.subject,
          credits: item.credits || item.subject?.credits || 3,
          subjectType: item.subjectType || item.subject?.subjectType || 'Theory',
          faculty: item.faculty?._id || item.faculty,
          requiredVenueType: item.requiredVenueType || item.subject?.requiredVenueType || (item.subjectType === 'Practical' ? 'Lab' : 'Classroom'),
          weeklySessions: item.weeklySessions || 3,
          isCombinedClass: Boolean(item.isCombinedClass),
          combinedSections: Array.isArray(item.combinedSections)
            ? item.combinedSections.map((cs) => cs._id || cs)
            : []
        }));
        setAssignments(formatted);
      } else {
        setAssignments([]);
      }

      // Ensure authoritative periods are available
      if (!periods || periods.length === 0) {
        const perRes = await api.get('/admin/periods');
        if (perRes?.data) setPeriods(perRes.data);
      }

      // Load Readiness Summary
      const summaryRes = await api.get('/admin/configure-class-subjects/summary', {
        semesterId: selectedSemester,
        sectionId: selectedSection
      });
      if (summaryRes?.data) {
        setSummaryReport(summaryRes.data);
        const tc = summaryRes.data.timingConfig;
        if (tc) {
          const spId = tc.startPeriod?._id || tc.startPeriod;
          const epId = tc.endPeriod?._id || tc.endPeriod;
          if (spId) setSelectedStartPeriod(spId.toString());
          if (epId) setSelectedEndPeriod(epId.toString());
        }
      }

      setIsDirty(false);
      setAutosaveStatus('saved');
    } catch (err) {
      showToast('Error loading configuration for selected class', 'error');
    } finally {
      setIsLoadingAssignments(false);
    }
  }, [periods, selectedSemester, selectedSection, showToast]);

  useEffect(() => {
    loadClassConfiguration();
  }, [loadClassConfiguration]);

  // Chronologically sorted active periods list from authoritative Periods module
  const sortedPeriodsList = useMemo(() => {
    return sortPeriodsChronologically((periods || []).filter((p) => p.status === 'ACTIVE'));
  }, [periods]);

  // Derive selected start and end period documents
  const selectedStartPeriodDoc = useMemo(() => {
    return sortedPeriodsList.find((p) => p._id.toString() === (selectedStartPeriod || '').toString()) || sortedPeriodsList[0] || null;
  }, [sortedPeriodsList, selectedStartPeriod]);

  const selectedEndPeriodDoc = useMemo(() => {
    return sortedPeriodsList.find((p) => p._id.toString() === (selectedEndPeriod || '').toString()) || sortedPeriodsList[sortedPeriodsList.length - 1] || null;
  }, [sortedPeriodsList, selectedEndPeriod]);

  // Set default start/end periods once periods are loaded if none selected
  useEffect(() => {
    if (sortedPeriodsList.length > 0) {
      if (!selectedStartPeriod) {
        setSelectedStartPeriod(sortedPeriodsList[0]._id);
      }
      if (!selectedEndPeriod) {
        const defaultEnd = sortedPeriodsList.find((p) => p.periodNumber === 'P6') || sortedPeriodsList[sortedPeriodsList.length - 1];
        setSelectedEndPeriod(defaultEnd._id);
      }
    }
  }, [sortedPeriodsList, selectedStartPeriod, selectedEndPeriod]);

  // Handle Start / End Period range change with autosave
  const handlePeriodRangeChange = async (type, periodId) => {
    const nextStart = type === 'start' ? periodId : selectedStartPeriod;
    const nextEnd = type === 'end' ? periodId : selectedEndPeriod;

    if (type === 'start') setSelectedStartPeriod(periodId);
    if (type === 'end') setSelectedEndPeriod(periodId);

    const pStartObj = sortedPeriodsList.find((p) => p._id.toString() === nextStart.toString());
    const pEndObj = sortedPeriodsList.find((p) => p._id.toString() === nextEnd.toString());

    if (pStartObj && pEndObj && (pStartObj.order || 1) > (pEndObj.order || 1)) {
      showToast(`Start Period (${pStartObj.periodNumber}) cannot be after End Period (${pEndObj.periodNumber})`, 'warning');
      return;
    }

    if (!selectedSemester) return;

    try {
      setAutosaveStatus('saving');
      await api.post('/admin/class-timing-config', {
        academicYear: selectedAcademicYear,
        semester: selectedSemester,
        section: selectedSection || null,
        startPeriod: nextStart || null,
        endPeriod: nextEnd || null,
        startTime: pStartObj?.startTime || '9:00 AM',
        endTime: pEndObj?.endTime || '4:30 PM',
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      });
      setAutosaveStatus('saved');
    } catch (err) {
      setAutosaveStatus('error');
      showToast('Failed to save period range restriction', 'error');
    }
  };

  const isAutosavingRef = useRef(false);

  // Autosave logic: debounced automatic persistence for subjects and assignments
  const triggerAutosave = useCallback((currentAssignments) => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = setTimeout(async () => {
      if (!selectedSemester || !selectedSection) return;
      if (isAutosavingRef.current) {
        // If already in flight, re-trigger after delay
        triggerAutosave(currentAssignments);
        return;
      }

      const validRows = currentAssignments.filter((r) => r.subject && r.faculty);
      if (validRows.length === 0) return;

      isAutosavingRef.current = true;
      setAutosaveStatus('saving');
      setAutosaveError(null);

      try {
        let updatedAny = false;
        const updatedList = [...currentAssignments];

        for (let i = 0; i < updatedList.length; i++) {
          const row = updatedList[i];
          if (!row.subject || !row.faculty) continue;
          if (!row.isDirty && row._id && !row._id.startsWith('temp_')) continue;

          const isRowLab = row.subjectType === 'Practical' || row.subjectType === 'Lab';
          const payload = {
            faculty: row.faculty,
            subject: row.subject,
            semester: selectedSemester,
            section: selectedSection,
            credits: Number(row.credits) || 3,
            subjectType: row.subjectType || 'Theory',
            requiredVenueType: row.requiredVenueType || (isRowLab ? 'Lab' : 'Classroom'),
            weeklySessions: isRowLab ? 2 : (Number(row.weeklySessions) || Number(row.credits) || 3),
            isCombinedClass: Boolean(row.isCombinedClass),
            combinedSections: row.combinedSections || [],
            idempotent: true // Safe repeated autosaves
          };

          try {
            if (row._id && !row._id.startsWith('temp_')) {
              await api.put(`/admin/faculty-assignments/${row._id}`, payload);
              updatedList[i] = { ...row, isDirty: false };
              updatedAny = true;
            } else {
              const res = await api.post('/admin/faculty-assignments', payload);
              const returnedId = res?.data?._id || res?.data?.existingAssignmentId;
              if (returnedId) {
                updatedList[i] = { ...row, _id: returnedId, isDirty: false };
                updatedAny = true;
              }
            }
          } catch (rowErr) {
            console.error(`Row ${i + 1} autosave issue:`, rowErr);
            const existingId = rowErr.data?.existingAssignmentId || rowErr.existingAssignmentId;
            if (existingId) {
              updatedList[i] = { ...row, _id: existingId, isDirty: false };
              updatedAny = true;
            } else {
              throw rowErr;
            }
          }
        }

        if (updatedAny) {
          setAssignments(updatedList);
        }
        setAutosaveStatus('saved');
        setIsDirty(false);
      } catch (err) {
        console.error('Autosave error:', err);
        setAutosaveStatus('error');
        setAutosaveError(err.message || 'Autosave failed');
      } finally {
        isAutosavingRef.current = false;
      }
    }, 600);
  }, [selectedSemester, selectedSection]);

  // Derive academic year group (e.g. 1st Year, 2nd Year) from selected semester
  const yearGroup = useMemo(() => {
    if (currentSemesterDoc) {
      const name = (currentSemesterDoc.name || '').toLowerCase();
      if (name.includes('sem 1') || name.includes('sem 2') || name.includes('semester 1') || name.includes('semester 2') || name.includes('1st')) {
        return '1st Year';
      }
      if (name.includes('sem 3') || name.includes('sem 4') || name.includes('semester 3') || name.includes('semester 4') || name.includes('2nd')) {
        return '2nd Year';
      }
      if (currentSemesterDoc.semesterNumber && currentSemesterDoc.semesterNumber <= 2) {
        return '1st Year';
      }
    }
    return '1st Year';
  }, [currentSemesterDoc]);

  // Authoritative Period Schedule Context derived directly from the Periods module
  const periodSchedule = useMemo(() => {
    const activePeriods = (periods || []).filter((p) => p.status === 'ACTIVE');
    const sorted = sortPeriodsChronologically(activePeriods);

    if (sorted.length === 0) {
      return {
        periodCount: 0,
        periods: [],
        firstPeriod: null,
        lastPeriod: null,
        windowString: 'No periods configured',
        standardDuration: 50,
        totalTeachingMinutes: 0,
        totalTeachingHours: '0.0',
        breaks: [],
        totalBreakMinutes: 0,
        isValid: false,
        statusBadge: 'Missing Periods',
        message: 'No active periods configured in Periods module. Please configure periods first.'
      };
    }

    const firstPeriod = sorted[0];
    const lastPeriod = sorted[sorted.length - 1];
    let totalTeachingMinutes = 0;
    const breaks = [];
    let totalBreakMinutes = 0;

    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const pStart = parseTimeToMinutes(p.startTime);
      const pEnd = parseTimeToMinutes(p.endTime);
      const dur = Math.max(0, pEnd - pStart);
      totalTeachingMinutes += dur;

      if (i < sorted.length - 1) {
        const nextP = sorted[i + 1];
        const nextStart = parseTimeToMinutes(nextP.startTime);
        const gap = Math.max(0, nextStart - pEnd);
        if (gap >= 15) {
          breaks.push({
            name: gap >= 40 ? 'Lunch Break' : 'Recess / Break',
            startTime: p.endTime,
            endTime: nextP.startTime,
            durationMinutes: gap
          });
          totalBreakMinutes += gap;
        }
      }
    }

    const standardDuration = sorted.length > 0 ? Math.round(totalTeachingMinutes / sorted.length) : 50;
    const totalTeachingHours = (totalTeachingMinutes / 60).toFixed(1);
    const isValid = sorted.length >= 4 && totalTeachingMinutes >= 200;

    return {
      periodCount: sorted.length,
      periods: sorted,
      firstPeriod,
      lastPeriod,
      windowString: `${firstPeriod.startTime} – ${lastPeriod.endTime}`,
      standardDuration,
      totalTeachingMinutes,
      totalTeachingHours,
      breaks,
      totalBreakMinutes,
      isValid,
      statusBadge: isValid ? 'Verified Institutional Periods' : 'Insufficient Periods',
      message: isValid
        ? `Authoritative schedule with ${sorted.length} active teaching periods verified from Periods module.`
        : `Fewer than 4 teaching periods configured. Please add valid periods in Academic Administration > Periods.`
    };
  }, [periods]);

  // Live Weekly Workload Capacity Tracking
  const workloadMetrics = useMemo(() => {
    let totalPeriods = 0;
    let theoryCount = 0;
    let labSessions = 0;
    let labPeriods = 0;
    assignments.forEach((a) => {
      const isLab = a.subjectType === 'Practical' || a.subjectType === 'Lab';
      const cr = Number(a.credits) || 3;
      if (isLab) {
        // Super Prompt Requirement 2: Exactly 2 practical sessions per week,
        // each session lasting 2 consecutive periods (4 periods total)
        const sess = 2;
        labSessions += sess;
        labPeriods += sess * 2;
        totalPeriods += sess * 2;
      } else {
        const sess = cr >= 1 ? cr : 3;
        theoryCount += sess;
        totalPeriods += sess;
      }
    });

    // Authoritative dynamic weekly capacity from Periods module (5 weekdays x teaching periods + Saturday up to 3)
    const activeTeachingPeriods = (periods || []).filter((p) => !p.isBreak && p.status === 'ACTIVE');
    const activeTeachingPeriodsCount = activeTeachingPeriods.length;
    const satCount = activeTeachingPeriods.filter(
      (p) => (p.order <= 3 || ['P1', 'P2', 'P3'].includes(p.periodNumber))
    ).length;
    const saturdayCapacity = Math.min(3, satCount);
    const maxWeeklyPeriods = activeTeachingPeriodsCount > 0
      ? (5 * activeTeachingPeriodsCount) + saturdayCapacity
      : 38;
    const isOverloaded = totalPeriods > maxWeeklyPeriods;

    return {
      totalPeriods,
      theoryCount,
      labSessions,
      labPeriods,
      activeTeachingPeriodsCount,
      saturdayCapacity,
      maxWeeklyPeriods,
      isOverloaded
    };
  }, [assignments, periods]);

  // Safe navigation with unsaved changes prompt
  const handleSemesterChange = (newSemId) => {
    if (isDirty) {
      setPendingNavigation({ type: 'semester', id: newSemId });
      setShowUnsavedModal(true);
    } else {
      setSelectedSemester(newSemId);
    }
  };

  const handleSectionChange = (newSecId) => {
    if (isDirty) {
      setPendingNavigation({ type: 'section', id: newSecId });
      setShowUnsavedModal(true);
    } else {
      setSelectedSection(newSecId);
    }
  };

  const handleConfirmDiscard = () => {
    setShowUnsavedModal(false);
    setIsDirty(false);
    if (pendingNavigation?.type === 'semester') {
      setSelectedSemester(pendingNavigation.id);
    } else if (pendingNavigation?.type === 'section') {
      setSelectedSection(pendingNavigation.id);
    }
    setPendingNavigation(null);
  };

  // Row Manipulation
  const handleAddRow = () => {
    // Find first subject for this semester that is not yet configured for this class section
    const unassignedSubject = availableSubjects.find(
      (s) => !assignments.some((a) => (a.subject?._id || a.subject)?.toString() === s._id.toString())
    );

    const isSubLab = unassignedSubject?.subjectType === 'Practical' || unassignedSubject?.subjectType === 'Lab';
    const newRow = {
      _id: `temp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      subject: unassignedSubject?._id || '',
      credits: unassignedSubject?.credits || 3,
      subjectType: unassignedSubject?.subjectType || 'Theory',
      faculty: '', // Unassigned faculty avoids premature conflicts before administrator selection
      requiredVenueType: unassignedSubject?.requiredVenueType || (isSubLab ? 'Lab' : 'Classroom'),
      weeklySessions: isSubLab ? 2 : (unassignedSubject?.weeklySessions || unassignedSubject?.credits || 3),
      isCombinedClass: false,
      combinedSections: [],
      isDirty: true
    };
    const nextList = [...assignments, newRow];
    setAssignments(nextList);
    setIsDirty(true);
  };

  const handleRowChange = (index, field, value) => {
    setAssignments((prev) => {
      const updated = [...prev];
      const row = { ...updated[index], [field]: value, isDirty: true };

      // Auto-update credits and venue type when subject changes
      if (field === 'subject') {
        const selectedSub = subjects.find((s) => s._id.toString() === value.toString());
        if (selectedSub) {
          const isSubLab = selectedSub.subjectType === 'Practical' || selectedSub.subjectType === 'Lab';
          row.credits = selectedSub.credits || 3;
          row.subjectType = selectedSub.subjectType || 'Theory';
          row.requiredVenueType = selectedSub.requiredVenueType || (isSubLab ? 'Lab' : 'Classroom');
          row.weeklySessions = isSubLab ? 2 : (selectedSub.weeklySessions || row.credits || 3);
        }
      }

      // If user toggles subjectType to Practical, default venue to Lab and sessions to 2
      if (field === 'subjectType') {
        if (value === 'Practical' || value === 'Lab') {
          row.requiredVenueType = 'Lab';
          row.weeklySessions = 2; // Exactly 2 sessions per week (4 periods total)
        } else {
          row.requiredVenueType = 'Classroom';
          row.weeklySessions = row.credits || 3;
        }
      }

      // If user changes credits on a Theory subject, update weeklySessions to match credits
      if (field === 'credits') {
        const cr = Number(value) || 3;
        row.credits = cr;
        if (row.subjectType === 'Theory') {
          row.weeklySessions = cr;
        }
      }

      updated[index] = row;
      // Only autosave when both subject and faculty are selected
      if (row.subject && row.faculty) {
        triggerAutosave(updated);
      }
      return updated;
    });
    setIsDirty(true);
  };

  const handleRemoveRow = async (index) => {
    const row = assignments[index];
    if (row._id && !row._id.startsWith('temp_')) {
      try {
        setAutosaveStatus('saving');
        await api.delete(`/admin/faculty-assignments/${row._id}?section=${selectedSection}`);
        showToast('Assignment removed', 'info');
        setAutosaveStatus('saved');
      } catch (err) {
        setAutosaveStatus('error');
        showToast(err.message || 'Failed to remove assignment', 'error');
        return;
      }
    }
    const nextList = assignments.filter((_, i) => i !== index);
    setAssignments(nextList);
    setIsDirty(false);
  };

  // Toggle Section in Combine Class Popover
  const handleToggleCombinedSection = (rowIndex, targetSectionId) => {
    setAssignments((prev) => {
      const updated = [...prev];
      const row = { ...updated[rowIndex] };
      const currentSections = Array.isArray(row.combinedSections) ? [...row.combinedSections] : [];

      // Ensure current class section is always in the combined set
      const selfId = selectedSection.toString();
      const hasTarget = currentSections.some((id) => (id?._id || id).toString() === targetSectionId.toString());

      let nextSections;
      if (hasTarget) {
        // Uncheck
        nextSections = currentSections.filter((id) => (id?._id || id).toString() !== targetSectionId.toString());
      } else {
        // Check
        nextSections = [...currentSections, targetSectionId];
      }

      // Make sure self is included if more than 1 section
      if (nextSections.length > 0 && !nextSections.some((id) => (id?._id || id).toString() === selfId)) {
        nextSections.push(selectedSection);
      }

      const isCombined = nextSections.length > 1;
      row.combinedSections = isCombined ? nextSections : [];
      row.isCombinedClass = isCombined;
      row.isDirty = true;

      updated[rowIndex] = row;
      triggerAutosave(updated);
      return updated;
    });
    setIsDirty(true);
  };

  const handleClearCombined = (rowIndex) => {
    setAssignments((prev) => {
      const updated = [...prev];
      updated[rowIndex] = {
        ...updated[rowIndex],
        isCombinedClass: false,
        combinedSections: [],
        isDirty: true
      };
      triggerAutosave(updated);
      return updated;
    });
    setIsDirty(true);
  };

  // Save All Assignments
  const handleSaveAllAssignments = async () => {
    if (!selectedSemester || !selectedSection) {
      showToast('Please select semester and section', 'warning');
      return false;
    }

    for (const [idx, row] of assignments.entries()) {
      if (!row.subject) {
        showToast(`Row ${idx + 1}: Subject is required`, 'error');
        return false;
      }
      if (!row.faculty) {
        showToast(`Row ${idx + 1}: Faculty assignment is required`, 'error');
        return false;
      }
    }

    try {
      for (const row of assignments) {
        const payload = {
          faculty: row.faculty,
          subject: row.subject,
          semester: selectedSemester,
          section: selectedSection,
          credits: row.credits,
          subjectType: row.subjectType,
          requiredVenueType: row.requiredVenueType,
          weeklySessions: row.weeklySessions,
          isCombinedClass: Boolean(row.isCombinedClass),
          combinedSections: row.combinedSections || []
        };

        if (row._id && !row._id.startsWith('temp_')) {
          await api.put(`/admin/faculty-assignments/${row._id}`, payload);
        } else {
          await api.post('/admin/faculty-assignments', payload);
        }
      }

      showToast('All class subjects & faculty assignments saved successfully', 'success');
      setIsDirty(false);
      loadClassConfiguration();
      return true;
    } catch (err) {
      showToast(err.message || 'Failed to save assignments', 'error');
      return false;
    }
  };

  // Create New Subject Handlers
  const handleOpenCreateSubject = (rowIndex = null) => {
    setNewSubjectRowIndex(rowIndex);
    setNewSubjectForm({
      name: '',
      code: '',
      credits: 4,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom'
    });
    setIsCreateSubjectOpen(true);
  };

  const handleCreateSubjectSubmit = async (e) => {
    e.preventDefault();
    if (!newSubjectForm.name.trim() || !newSubjectForm.code.trim()) {
      showToast('Subject name and code are required', 'warning');
      return;
    }

    setIsCreatingSubject(true);
    try {
      const res = await api.post('/admin/subjects', {
        name: newSubjectForm.name.trim(),
        code: newSubjectForm.code.trim().toUpperCase(),
        semester: selectedSemester,
        credits: Number(newSubjectForm.credits) || 3,
        subjectType: newSubjectForm.subjectType,
        requiredVenueType: newSubjectForm.requiredVenueType
      });

      if (res && res.data) {
        const createdSub = res.data;
        setSubjects((prev) => [...prev, createdSub]);
        showToast(`Subject '${createdSub.code}' created successfully`, 'success');

        // Auto-select in the active row or add new row
        if (newSubjectRowIndex !== null && assignments[newSubjectRowIndex]) {
          handleRowChange(newSubjectRowIndex, 'subject', createdSub._id);
        } else {
          const isCreatedLab = createdSub.subjectType === 'Practical' || createdSub.subjectType === 'Lab';
          const newRow = {
            _id: `temp_${Date.now()}`,
            subject: createdSub._id,
            credits: createdSub.credits || 3,
            subjectType: createdSub.subjectType || 'Theory',
            faculty: faculties[0]?._id || '',
            requiredVenueType: createdSub.requiredVenueType || (isCreatedLab ? 'Lab' : 'Classroom'),
            weeklySessions: isCreatedLab ? 2 : (createdSub.credits || 3),
            isCombinedClass: false,
            combinedSections: [],
            isDirty: true
          };
          const nextList = [...assignments, newRow];
          setAssignments(nextList);
          setIsDirty(true);
          triggerAutosave(nextList);
        }

        setIsCreateSubjectOpen(false);
      }
    } catch (err) {
      showToast(err.message || 'Failed to create subject', 'error');
    } finally {
      setIsCreatingSubject(false);
    }
  };

  // Primary Action: Generate Timetable
  const handleGenerateTimetable = async () => {
    // 1. Validation checks
    if (!selectedSemester) {
      showToast('Please select a semester before generating timetable', 'warning');
      return;
    }
    if (!selectedSection) {
      showToast('Please select a class section before generating timetable', 'warning');
      return;
    }
    if (assignments.length === 0) {
      showToast('Please map at least one subject and faculty assignment before generation', 'warning');
      return;
    }

    // 2. Validate assignments
    for (const [idx, row] of assignments.entries()) {
      if (!row.subject) {
        showToast(`Row ${idx + 1}: Subject is not selected`, 'warning');
        return;
      }
      if (!row.faculty) {
        showToast(`Row ${idx + 1}: Eligible faculty member must be assigned`, 'warning');
        return;
      }
    }

    // 3. Validate Authoritative Period Configuration from Periods Module
    if (!periodSchedule.isValid) {
      showToast('Cannot generate: Authoritative period configuration is missing. Please configure valid teaching periods in Academic Administration > Periods.', 'error');
      return;
    }

    // 4. Save dirty assignments or wait for autosave before proceeding
    if (isDirty || autosaveStatus === 'saving') {
      const savedAssign = await handleSaveAllAssignments();
      if (!savedAssign) return;
    }

    showToast('Configuration verified! Navigating to Automatic Timetable Generator...', 'success');

    // 5. Navigate to Generator with full scope query parameters
    navigate(
      `${baseRoute}/timetable-generator?academicYear=${encodeURIComponent(
        selectedAcademicYear
      )}&semesterId=${selectedSemester}&sectionId=${selectedSection}&autoStart=true`
    );
  };

  return (
    <div className="ccs-page-container">
      {/* 1. Authoritative Top Breadcrumb Bar */}
      <div className="ccs-top-breadcrumb">
        <span className="ccs-crumb-link">Computer Science Dept</span>
        <span className="ccs-crumb-separator">/</span>
        <span className="ccs-crumb-link">Academic Administration</span>
        <span className="ccs-crumb-separator">/</span>
        <span
          className="ccs-crumb-link"
          onClick={() => navigate(`${baseRoute}/timetable-generator`)}
          style={{ cursor: 'pointer' }}
        >
          Timetable Generator
        </span>
        <span className="ccs-crumb-separator">/</span>
        <span className="ccs-crumb-current">Configure Subjects</span>
      </div>

      {/* 2. Page Header with 4-Step Progress Indicator */}
      <div className="ccs-header-card">
        <div className="ccs-header-left">
          <div className="ccs-header-icon-box">
            <Sparkles size={24} className="text-white" />
          </div>
          <div className="ccs-header-text">
            <h1 className="ccs-main-title">Configure Class Subjects</h1>
            <p className="ccs-main-subtitle">
              Select the semester and class, then add subjects with credits, type, faculty and venue. You can also create new subjects and configure combined classes here.
            </p>
          </div>
        </div>

        {/* 4-Step Stepper Component */}
        <div className="ccs-stepper">
          <div className="ccs-step active">
            <div className="ccs-step-circle">1</div>
            <span className="ccs-step-label">Configure</span>
          </div>
          <div className="ccs-step-line" />
          <div className="ccs-step">
            <div className="ccs-step-circle">2</div>
            <span className="ccs-step-label">Generate</span>
          </div>
          <div className="ccs-step-line" />
          <div className="ccs-step">
            <div className="ccs-step-circle">3</div>
            <span className="ccs-step-label">Review & Edit</span>
          </div>
          <div className="ccs-step-line" />
          <div className="ccs-step">
            <div className="ccs-step-circle">4</div>
            <span className="ccs-step-label">Save & Publish</span>
          </div>
        </div>
      </div>

      {/* 3. Academic Selection Card (3 horizontal dropdowns + context chips) */}
      <div className="ccs-selection-card">
        <div className="ccs-selectors-row">
          {/* Academic Year */}
          <div className="ccs-selector-box">
            <label className="ccs-selector-label" htmlFor="select-academic-year">
              <GraduationCap size={16} className="text-primary" />
              Academic Year
            </label>
            <div className="ccs-select-wrapper">
              <select
                id="select-academic-year"
                className="ccs-native-select"
                value={selectedAcademicYear}
                onChange={(e) => setSelectedAcademicYear(e.target.value)}
              >
                {academicYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr} (Active)
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="ccs-select-chevron" />
            </div>
          </div>

          {/* Semester */}
          <div className="ccs-selector-box">
            <label className="ccs-selector-label" htmlFor="select-semester">
              <Users size={16} className="text-primary" />
              Semester
            </label>
            <div className="ccs-select-wrapper">
              <select
                id="select-semester"
                className="ccs-native-select"
                value={selectedSemester}
                onChange={(e) => handleSemesterChange(e.target.value)}
              >
                <option value="">-- Select Semester --</option>
                {semesters.map((sem) => (
                  <option key={sem._id} value={sem._id}>
                    {sem.name} ({sem.academicYear})
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="ccs-select-chevron" />
            </div>
          </div>

          {/* Class / Section */}
          <div className="ccs-selector-box">
            <label className="ccs-selector-label" htmlFor="select-section">
              <Layers size={16} className="text-primary" />
              Class / Section
            </label>
            <div className="ccs-select-wrapper">
              <select
                id="select-section"
                className="ccs-native-select"
                value={selectedSection}
                onChange={(e) => handleSectionChange(e.target.value)}
                disabled={availableSections.length === 0}
              >
                {availableSections.length === 0 ? (
                  <option value="">No sections available</option>
                ) : (
                  availableSections.map((sec) => (
                    <option key={sec._id} value={sec._id}>
                      {sec.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown size={16} className="ccs-select-chevron" />
            </div>
          </div>

          {/* Start Period (Authoritative Periods Module) */}
          <div className="ccs-selector-box">
            <label className="ccs-selector-label" htmlFor="select-start-period">
              <Clock size={16} className="text-primary" />
              Start Period
            </label>
            <div className="ccs-select-wrapper">
              <select
                id="select-start-period"
                className="ccs-native-select"
                value={selectedStartPeriod}
                onChange={(e) => handlePeriodRangeChange('start', e.target.value)}
              >
                {sortedPeriodsList.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.periodNumber} ({p.startTime})
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="ccs-select-chevron" />
            </div>
          </div>

          {/* End Period (Authoritative Periods Module) */}
          <div className="ccs-selector-box">
            <label className="ccs-selector-label" htmlFor="select-end-period">
              <Clock size={16} className="text-primary" />
              End Period
            </label>
            <div className="ccs-select-wrapper">
              <select
                id="select-end-period"
                className="ccs-native-select"
                value={selectedEndPeriod}
                onChange={(e) => handlePeriodRangeChange('end', e.target.value)}
              >
                {sortedPeriodsList.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.periodNumber} ({p.endTime})
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="ccs-select-chevron" />
            </div>
          </div>
        </div>

        {/* Selected Academic Context Bar */}
        <div className="ccs-context-banner">
          <div className="ccs-context-chips">
            <span className="ccs-chip ccs-chip-primary">
              <CalendarDays size={13} />
              {selectedAcademicYear}
            </span>
            <span className="ccs-chip">
              <Layers size={13} />
              {currentSemesterDoc?.name || 'No Semester Selected'}
            </span>
            <span className="ccs-chip">
              <Users size={13} />
              {currentSectionDoc?.name || 'No Section Selected'}
            </span>
            <span className="ccs-chip">
              <Clock size={13} />
              Window: {selectedStartPeriodDoc?.periodNumber || 'P1'}–{selectedEndPeriodDoc?.periodNumber || 'P6'}
            </span>
            <span className="ccs-chip">
              <BookOpen size={13} />
              {assignments.length} Subject(s) Configured
            </span>
            <span
              className={`ccs-chip ${workloadMetrics.isOverloaded ? 'ccs-chip-error' : ''}`}
              style={workloadMetrics.isOverloaded ? { background: '#fee2e2', color: '#991b1b', borderColor: '#fca5a5', fontWeight: 700 } : {}}
            >
              <Calculator size={13} />
              {workloadMetrics.totalPeriods} / {workloadMetrics.maxWeeklyPeriods} Periods ({workloadMetrics.theoryCount}T + {workloadMetrics.labSessions} Lab blocks) {workloadMetrics.isOverloaded ? '— Overloaded!' : ''}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            {autosaveStatus === 'saving' && (
              <span className="ccs-autosave-badge ccs-autosave-saving" id="autosave-status-saving">
                <Loader2 size={13} className="ccs-spin-slow" />
                Saving changes…
              </span>
            )}
            {autosaveStatus === 'saved' && (
              <span className="ccs-autosave-badge ccs-autosave-saved" id="autosave-status-saved">
                <CheckCircle2 size={13} />
                All changes saved
              </span>
            )}
            {autosaveStatus === 'error' && (
              <span className="ccs-autosave-badge ccs-autosave-error" id="autosave-status-error">
                <AlertTriangle size={13} />
                Save failed.
                <button
                  type="button"
                  className="ccs-retry-btn"
                  onClick={() => triggerAutosave(assignments)}
                >
                  Retry
                </button>
              </span>
            )}
            {isDirty && autosaveStatus === 'idle' && (
              <Badge variant="warning">Unsaved Edits in Session</Badge>
            )}
          </div>
        </div>
      </div>

      {/* Workload Capacity Warning Alert (when assigned periods exceed physical weekly capacity) */}
      {workloadMetrics.isOverloaded && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '14px 18px', margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: '12px', color: '#991b1b' }}>
          <AlertTriangle size={22} style={{ flexShrink: 0, color: '#dc2626' }} />
          <div style={{ fontSize: '0.875rem', lineHeight: 1.45 }}>
            <strong>Workload Exceeds Weekly Timetable Capacity:</strong> This class is currently configured for <strong>{workloadMetrics.totalPeriods} weekly teaching periods</strong> ({workloadMetrics.theoryCount} theory periods + {workloadMetrics.labPeriods} practical periods across {workloadMetrics.labSessions} lab sessions), which exceeds the authoritative {workloadMetrics.maxWeeklyPeriods}-period weekly schedule capacity (5 weekdays × {workloadMetrics.activeTeachingPeriodsCount} periods + Saturday {workloadMetrics.saturdayCapacity} periods). Please remove extra courses or reduce credits so the generator can find a feasible conflict-free timetable.
          </div>
        </div>
      )}

      {/* 4. Class Subjects & Faculty Assignments Card */}
      <div className="ccs-table-card">
        <div className="ccs-table-header">
          <div className="ccs-table-header-left">
            <h2 className="ccs-table-title">Class Subjects and Faculty Assignments</h2>
            <p className="ccs-table-subtitle">
              Add subjects for {currentSectionDoc?.name || 'this class'} with credits, type, faculty and venue. Use 'Combine Class' to select multiple sections for the same subject.
            </p>
          </div>

          <div className="ccs-table-header-actions">
            {autosaveStatus === 'saving' && (
              <span className="ccs-autosave-badge ccs-autosave-saving" id="table-autosave-saving">
                <Loader2 size={13} className="ccs-spin-slow" />
                Saving…
              </span>
            )}
            {autosaveStatus === 'saved' && (
              <span className="ccs-autosave-badge ccs-autosave-saved" id="table-autosave-saved">
                <CheckCircle2 size={13} />
                Saved
              </span>
            )}
            {autosaveStatus === 'error' && (
              <span className="ccs-autosave-badge ccs-autosave-error" id="table-autosave-error">
                <AlertTriangle size={13} />
                Save failed
              </span>
            )}
            <button
              type="button"
              className="ccs-btn-outline-purple"
              onClick={() => handleOpenCreateSubject()}
              id="btn-create-subject-header"
            >
              <Plus size={15} />
              Create New Subject
            </button>
            <button
              type="button"
              className="ccs-btn-purple-solid"
              onClick={handleAddRow}
              id="btn-add-subject-row"
            >
              <Plus size={15} />
              Add Subject
            </button>
            <button
              type="button"
              className="ccs-btn-save-assignments"
              onClick={handleSaveAllAssignments}
              id="btn-save-assignments"
            >
              <Save size={15} />
              Save Assignments
            </button>
          </div>
        </div>

        {/* Table Content */}
        {assignments.length === 0 ? (
          <div className="ccs-empty-table-state">
            <Info size={20} className="text-muted" />
            <div>
              <strong>No subjects mapped yet for this class section.</strong> Click "+ Add Subject" or "+ Create New Subject" to configure subjects and assign faculty.
            </div>
          </div>
        ) : (
          <div className="ccs-table-responsive-wrapper" ref={combineDropdownRef}>
            <table className="ccs-reference-table">
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                  <th style={{ minWidth: '180px' }}>Subject</th>
                  <th style={{ width: '85px', minWidth: '85px' }}>Credits</th>
                  <th style={{ width: '120px', minWidth: '120px' }}>Type</th>
                  <th style={{ minWidth: '180px' }}>Faculty</th>
                  <th style={{ width: '140px', minWidth: '140px' }}>Required Venue</th>
                  <th style={{ minWidth: '200px' }}>Combine Class</th>
                  <th style={{ width: '60px', minWidth: '60px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((row, index) => {
                  const combinedClassSections = (row.combinedSections || []).map((id) => {
                    const sec = sections.find((s) => s._id.toString() === (id?._id || id).toString());
                    return sec?.name || 'Class';
                  });

                  const isCombineOpen = openCombineRowIndex === index;

                  return (
                    <tr key={row._id || index} className={row.isCombinedClass ? 'ccs-row-combined' : ''}>
                      <td style={{ textAlign: 'center', fontWeight: 600, color: '#64748b' }}>
                        {index + 1}
                      </td>

                      {/* Subject Dropdown */}
                      <td>
                        <div className="ccs-cell-select-wrapper">
                          <select
                            className="ccs-cell-select"
                            value={row.subject}
                            onChange={(e) => handleRowChange(index, 'subject', e.target.value)}
                            id={`select-subject-row-${index}`}
                          >
                            <option value="">Select Subject</option>
                            {availableSubjects.map((sub) => {
                              const isUsedInOtherRow = assignments.some(
                                (a, aIdx) => aIdx !== index && (a.subject?._id || a.subject)?.toString() === sub._id.toString()
                              );
                              return (
                                <option key={sub._id} value={sub._id} disabled={isUsedInOtherRow}>
                                  {sub.code} — {sub.name} ({sub.credits} cr, {sub.subjectType}){isUsedInOtherRow ? ' (Already Configured)' : ''}
                                </option>
                              );
                            })}
                          </select>
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>
                      </td>

                      {/* Credits Dropdown */}
                      <td>
                        <div className="ccs-cell-select-wrapper">
                          <select
                            className="ccs-cell-select"
                            value={row.credits}
                            onChange={(e) => handleRowChange(index, 'credits', Number(e.target.value))}
                          >
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                            <option value="6">6</option>
                          </select>
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>
                      </td>

                      {/* Subject Type Dropdown */}
                      <td>
                        <div className="ccs-cell-select-wrapper">
                          <select
                            className="ccs-cell-select"
                            value={row.subjectType}
                            onChange={(e) => handleRowChange(index, 'subjectType', e.target.value)}
                          >
                            <option value="Theory">Theory</option>
                            <option value="Practical">Practical</option>
                          </select>
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>
                      </td>

                      {/* Faculty Dropdown */}
                      <td>
                        <div className="ccs-cell-select-wrapper">
                          <select
                            className="ccs-cell-select"
                            value={row.faculty}
                            onChange={(e) => handleRowChange(index, 'faculty', e.target.value)}
                            id={`select-faculty-row-${index}`}
                          >
                            <option value="">Select Faculty</option>
                            {faculties.map((fac) => (
                              <option key={fac._id} value={fac._id}>
                                {fac.name || fac.fullName}
                              </option>
                            ))}
                          </select>
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>
                      </td>

                      {/* Required Venue Dropdown */}
                      <td>
                        <div className="ccs-cell-select-wrapper">
                          <select
                            className="ccs-cell-select"
                            value={row.requiredVenueType}
                            onChange={(e) => handleRowChange(index, 'requiredVenueType', e.target.value)}
                          >
                            <option value="Classroom">Classroom</option>
                            <option value="Lab">Lab</option>
                            <option value="Auditorium">Auditorium</option>
                          </select>
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>
                      </td>

                      {/* Combine Class Inline Multi-Select */}
                      <td style={{ position: 'relative' }}>
                        <div
                          className={`ccs-combine-trigger ${row.isCombinedClass ? 'is-combined' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenCombineRowIndex(isCombineOpen ? null : index);
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          id={`combine-trigger-row-${index}`}
                        >
                          {row.isCombinedClass && combinedClassSections.length > 0 ? (
                            <span className="ccs-combine-pill">
                              {combinedClassSections.join(', ')}
                              <button
                                type="button"
                                className="ccs-pill-close"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleClearCombined(index);
                                }}
                                title="Clear combined classes"
                              >
                                <X size={12} />
                              </button>
                            </span>
                          ) : (
                            <span className="ccs-combine-none">None</span>
                          )}
                          <ChevronDown size={14} className="ccs-cell-chevron" />
                        </div>

                        {/* Inline Multi-Select Popover Dropdown */}
                        {isCombineOpen && (
                          <div
                            className="ccs-combine-popover"
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            <div className="ccs-popover-header">
                              Select Sections to Combine
                            </div>
                            <div className="ccs-popover-options">
                              {availableSections.map((sec) => {
                                const secIdStr = sec._id.toString();
                                const isSelf = secIdStr === selectedSection.toString();
                                const isChecked = isSelf || (row.combinedSections || []).some(
                                  (id) => (id?._id || id).toString() === secIdStr
                                );

                                return (
                                  <label key={secIdStr} className="ccs-popover-checkbox-label">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => handleToggleCombinedSection(index, sec._id)}
                                      className="ccs-checkbox-input"
                                    />
                                    <span>
                                      {sec.name} {isSelf && <em className="text-muted">(Current)</em>}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>

                            {/* Floating Callout Tooltip matching reference screenshot */}
                            <div className="ccs-combine-callout-badge">
                              Select multiple classes to combine for this subject
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="ccs-row-delete-btn"
                          onClick={() => handleRemoveRow(index)}
                          title="Remove assignment row"
                          id={`btn-remove-row-${index}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Authoritative Combine Class Rules Card (Directly below table) */}
      <div className="ccs-combine-rules-card">
        <div className="ccs-rules-icon-box">
          <ArrowUp size={16} className="ccs-rules-icon" />
        </div>
        <div className="ccs-rules-content">
          <h3 className="ccs-rules-title">Combine Class Rules</h3>
          <ul className="ccs-rules-list">
            <li>Select two or more class sections to combine for the same subject.</li>
            <li>The subject will be scheduled in the same period and same room for all selected classes.</li>
            <li>Typically used for labs, seminars, or common subjects.</li>
            <li>Faculty, venue and credit details must be valid for all selected classes.</li>
            <li>The generator will ensure no conflicts across the combined classes.</li>
          </ul>
        </div>
      </div>

      {/* 6. Bottom Action Footer Bar */}
      <div className="ccs-reference-footer-bar">
        <button
          type="button"
          className="ccs-btn-back-outline"
          onClick={() => navigate(-1)}
          id="btn-back-previous"
        >
          <ArrowLeft size={16} />
          Back to Previous
        </button>

        <button
          type="button"
          className="ccs-btn-generate-primary"
          onClick={handleGenerateTimetable}
          id="btn-generate-timetable-footer"
        >
          <Sparkles size={18} />
          Generate Timetable
          <ArrowRight size={18} />
        </button>
      </div>

      {/* Create New Subject Modal */}
      {isCreateSubjectOpen && (
        <Modal
          isOpen={isCreateSubjectOpen}
          onClose={() => setIsCreateSubjectOpen(false)}
          title="Create New Academic Subject"
        >
          <form onSubmit={handleCreateSubjectSubmit} className="ccs-modal-form">
            <div className="ccs-form-group">
              <label className="ccs-label">Subject Name *</label>
              <input
                type="text"
                className="ccs-input"
                placeholder="e.g. Operating Systems Lab"
                value={newSubjectForm.name}
                onChange={(e) => setNewSubjectForm((prev) => ({ ...prev, name: e.target.value }))}
                required
              />
            </div>

            <div className="ccs-form-group">
              <label className="ccs-label">Subject Code *</label>
              <input
                type="text"
                className="ccs-input"
                placeholder="e.g. MCA-LAB401"
                value={newSubjectForm.code}
                onChange={(e) => setNewSubjectForm((prev) => ({ ...prev, code: e.target.value }))}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="ccs-form-group">
                <label className="ccs-label">Credits *</label>
                <select
                  className="ccs-select"
                  value={newSubjectForm.credits}
                  onChange={(e) => setNewSubjectForm((prev) => ({ ...prev, credits: Number(e.target.value) }))}
                >
                  <option value="1">1 Credit</option>
                  <option value="2">2 Credits</option>
                  <option value="3">3 Credits</option>
                  <option value="4">4 Credits</option>
                  <option value="5">5 Credits</option>
                </select>
              </div>

              <div className="ccs-form-group">
                <label className="ccs-label">Subject Type *</label>
                <select
                  className="ccs-select"
                  value={newSubjectForm.subjectType}
                  onChange={(e) => {
                    const type = e.target.value;
                    setNewSubjectForm((prev) => ({
                      ...prev,
                      subjectType: type,
                      requiredVenueType: type === 'Practical' || type === 'Lab' ? 'Lab' : 'Classroom'
                    }));
                  }}
                >
                  <option value="Theory">Theory</option>
                  <option value="Practical">Practical / Lab</option>
                </select>
              </div>
            </div>

            <div className="ccs-form-group">
              <label className="ccs-label">Required Venue Type</label>
              <select
                className="ccs-select"
                value={newSubjectForm.requiredVenueType}
                onChange={(e) => setNewSubjectForm((prev) => ({ ...prev, requiredVenueType: e.target.value }))}
              >
                <option value="Classroom">Classroom</option>
                <option value="Lab">Computer / Hardware Lab</option>
                <option value="Auditorium">Auditorium</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
              <button
                type="button"
                className="ccs-btn-secondary"
                onClick={() => setIsCreateSubjectOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ccs-btn-primary"
                disabled={isCreatingSubject}
              >
                {isCreatingSubject ? 'Saving...' : 'Create & Select Subject'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Unsaved Changes Confirmation Modal */}
      <ConfirmDialog
        isOpen={showUnsavedModal}
        title="Unsaved Configuration Changes"
        message="You have unsaved changes in the subject assignments for this class. If you navigate to another section or semester now, your unsaved edits will be discarded."
        confirmText="Discard and Continue"
        cancelText="Stay on Current Class"
        variant="warning"
        onConfirm={handleConfirmDiscard}
        onCancel={() => setShowUnsavedModal(false)}
      />
    </div>
  );
};

export default ConfigureClassSubjectsPage;
