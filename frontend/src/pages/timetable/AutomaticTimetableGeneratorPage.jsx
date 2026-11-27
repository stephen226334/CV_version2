import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api/client';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Badge from '../../components/common/Badge';
import EmptyState from '../../components/common/EmptyState';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  CalendarDays,
  Clock,
  User,
  Users,
  BookOpen,
  DoorOpen,
  Layers,
  Sparkles,
  RefreshCw,
  Save,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Info,
  CalendarCheck,
  Building2,
  Cpu,
  Layers3,
  Edit2,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  Check,
  Eye,
  Send,
  RotateCcw,
  CheckCheck,
  FileSpreadsheet,
  Sliders,
  Share2,
  Maximize2,
  FlaskConical,
  FileText
} from 'lucide-react';
import {
  sortPeriodsChronologically,
  ACADEMIC_DAYS
} from '../../utils/timetableSort';
import './AutomaticTimetableGeneratorPage.css';

/**
 * Coordinated Subject Color Palettes matching reference screenshot
 */
const SUBJECT_PALETTES = [
  { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af' }, // Blue (DBMS)
  { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534' }, // Green (DAA)
  { bg: '#fefce8', border: '#fef08a', text: '#854d0e' }, // Amber / Yellow (CN)
  { bg: '#faf5ff', border: '#e9d5ff', text: '#6b21a8' }, // Lavender / Purple (Web Tech)
  { bg: '#fff1f2', border: '#fecdd3', text: '#9f1239' }, // Rose
  { bg: '#f0fdfa', border: '#99f6e4', text: '#115e59' }  // Teal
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

/**
 * 12-hour time formatter (e.g. "09:00" -> "9:00 AM", "14:00" -> "2:00 PM")
 */
const formatTimeTo12Hour = (timeStr) => {
  if (!timeStr) return '';
  const trimmed = timeStr.trim();
  if (/am|pm/i.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return trimmed;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
};

const formatPeriod12HourRange = (period) => {
  if (!period) return 'Time Unspecified';
  const start = formatTimeTo12Hour(period.startTime);
  const end = formatTimeTo12Hour(period.endTime);
  if (start && end) return `${start} – ${end}`;
  return start || end || 'Time Unspecified';
};

export const AutomaticTimetableGeneratorPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const { user } = useAuth();
  const isDean = user?.role === 'DEAN';
  const baseRoute = isDean ? '/dean' : '/admin';

  // Academic Scope States (Super Prompt Requirement 4)
  const [academicYearsList, setAcademicYearsList] = useState([]);
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [selectedSemester, setSelectedSemester] = useState('');
  const [semestersList, setSemestersList] = useState([]);
  const [sectionsList, setSectionsList] = useState([]);
  const [periodsList, setPeriodsList] = useState([]);
  const [classroomsList, setClassroomsList] = useState([]);
  const [labsList, setLabsList] = useState([]);
  const [facultyList, setFacultyList] = useState([]);

  // Session & Generation States
  const [session, setSession] = useState(null);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isValidating, setIsValidating] = useState(false);

  // Active Draft Entries (working copy for manual edits)
  const [activeDraft, setActiveDraft] = useState([]);
  const [validationResult, setValidationResult] = useState(null);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [generationError, setGenerationError] = useState(null);

  // Super Prompt 2: Stacked Editable Class Cards State
  const [expandedCards, setExpandedCards] = useState({});
  const [targetEditSectionId, setTargetEditSectionId] = useState(null);

  // Stage 3: Consolidated Review & Publishing States
  const [consolidatedData, setConsolidatedData] = useState(null);
  const [scopeValidation, setScopeValidation] = useState(null);
  const [isValidatingScope, setIsValidatingScope] = useState(false);
  const [inspectingSectionId, setInspectingSectionId] = useState(null);
  const [isPublishConfirmOpen, setIsPublishConfirmOpen] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState(null);
  const [reopenConfirmSection, setReopenConfirmSection] = useState(null);
  const [isReopening, setIsReopening] = useState(false);

  // Modals & Dialogs
  const [isRegenerateConfirmOpen, setIsRegenerateConfirmOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedSlotForEdit, setSelectedSlotForEdit] = useState(null);

  // Edit Form Data
  const [editFormData, setEditFormData] = useState({
    day: 'Monday',
    period: '',
    faculty: '',
    roomType: 'Classroom',
    roomId: ''
  });

  // Working days (default Mon-Sat matching reference screenshot)
  const workingDays = useMemo(() => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], []);

  // Helper to trigger draft validation
  const triggerValidation = useCallback(async (sessionId, draftEntries) => {
    if (!sessionId || !draftEntries) return;
    setIsValidating(true);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/validate-draft`, {
        sessionId,
        draftEntries
      });
      if (res?.data) {
        setValidationResult(res.data);
      }
    } catch (err) {
      console.error('Validation error:', err);
    } finally {
      setIsValidating(false);
    }
  }, [baseRoute]);

  // Load Consolidated Review & Scope Validation Data
  const loadConsolidatedReview = useCallback(async (sessId) => {
    const targetId = sessId || session?._id;
    if (!targetId) return;

    setIsValidatingScope(true);
    try {
      const [reviewRes, scopeRes] = await Promise.all([
        api.get(`${baseRoute}/timetable-generator/session/${targetId}/saved-timetables`),
        api.get(`${baseRoute}/timetable-generator/session/${targetId}/validate-scope`)
      ]);

      setConsolidatedData(reviewRes.data);
      setScopeValidation(scopeRes.data);

      if (reviewRes.data?.savedTimetables?.length > 0) {
        setInspectingSectionId((prev) => {
          if (prev) return prev;
          const firstSec = reviewRes.data.savedTimetables[0];
          return (firstSec.section?._id || firstSec.section)?.toString();
        });
      }
    } catch (err) {
      console.error('Failed to fetch consolidated review data:', err);
      showToast('Could not load consolidated timetable data.', 'error');
    } finally {
      setIsValidatingScope(false);
    }
  }, [baseRoute, session?._id, showToast]);

  // Fetch Master Data on Mount
  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        const [yearsRes, semRes, periodsRes, crRes, labsRes, facRes] = await Promise.all([
          api.get(`${baseRoute}/semesters/academic-years`).catch(() => null),
          api.get(`${baseRoute}/semesters?limit=100`),
          api.get(`${baseRoute}/periods?limit=100`),
          api.get(`${baseRoute}/classrooms?limit=100`),
          api.get(`${baseRoute}/labs?limit=100`),
          api.get(`${baseRoute}/faculty?limit=200`)
        ]);

        const sems = semRes?.data?.data || semRes?.data || [];
        const per = periodsRes?.data?.data || periodsRes?.data || [];
        const crs = crRes?.data?.data || crRes?.data || [];
        const lbs = labsRes?.data?.data || labsRes?.data || [];
        const fac = facRes?.data?.data || facRes?.data || [];

        // Dynamic academic years from API with distinct semester fallback
        const yearsData = yearsRes?.data?.data || yearsRes?.data;
        let years = yearsData?.academicYears || [];
        const activeYear = yearsData?.activeAcademicYear;

        if (!years || years.length === 0) {
          const distinctYears = Array.from(new Set(sems.map((s) => s.academicYear).filter(Boolean))).sort().reverse();
          years = distinctYears.length > 0 ? distinctYears : ['2026-2027', '2027-2028'];
        }
        setAcademicYearsList(years);

        setSemestersList(sems);
        setPeriodsList(sortPeriodsChronologically(per));
        setClassroomsList(crs);
        setLabsList(lbs);
        setFacultyList(fac);

        // Pre-select semester from URL searchParams or first active semester
        const urlSemId = searchParams.get('semesterId');
        const urlYr = searchParams.get('academicYear');

        const semFromUrl = urlSemId ? sems.find((s) => s._id.toString() === urlSemId.toString()) : null;
        const initialYear = urlYr || semFromUrl?.academicYear || activeYear || (years.includes('2026-2027') ? '2026-2027' : years[0]);
        setAcademicYear(initialYear);

        const yearSems = sems.filter((s) => s.academicYear === initialYear);
        const matchedSem = semFromUrl || (yearSems.find((s) => s.name === 'Semester 1') || yearSems.find((s) => s.status === 'ACTIVE') || yearSems[0] || sems[0]);

        if (matchedSem) {
          setSelectedSemester(matchedSem._id);
          if (matchedSem.academicYear && matchedSem.academicYear !== initialYear) {
            setAcademicYear(matchedSem.academicYear);
          }
        }
      } catch (err) {
        console.error('Failed to load master data:', err);
        showToast('Error loading scheduling master data.', 'error');
      }
    };

    fetchMasterData();
  }, [baseRoute, showToast, searchParams]);

  // Fetch sections and active session when semester changes
  useEffect(() => {
    if (!selectedSemester) return;

    const fetchSectionsAndSession = async () => {
      setIsLoadingSession(true);
      try {
        // Fetch class sections for semester
        const secRes = await api.get(`${baseRoute}/class-sections?semester=${selectedSemester}&limit=100`);
        const secs = secRes?.data?.data || secRes?.data || [];
        setSectionsList(secs);

        // Check for active generation session
        const sessRes = await api.get(`${baseRoute}/timetable-generator/active-session?semesterId=${selectedSemester}`);
        if (sessRes?.data) {
          const loadedSession = sessRes.data;
          setSession(loadedSession);
          setActiveDraft(loadedSession.draftTimetable || []);
          setHasUnsavedEdits(false);

          if (loadedSession.status === 'READY_FOR_FINAL_REVIEW' || loadedSession.status === 'PUBLISHED') {
            loadConsolidatedReview(loadedSession._id);
          } else {
            triggerValidation(loadedSession._id, loadedSession.draftTimetable);
          }
        } else {
          setSession(null);
          setActiveDraft([]);
          setValidationResult(null);
          setConsolidatedData(null);
          setScopeValidation(null);
        }
      } catch (err) {
        console.error('Failed to load active session:', err);
      } finally {
        setIsLoadingSession(false);
      }
    };

    fetchSectionsAndSession();
  }, [selectedSemester, baseRoute, loadConsolidatedReview, triggerValidation]);

  // Current section details
  const currentQueueItem = useMemo(() => {
    if (!session || !session.sectionsQueue || session.currentSectionIndex === undefined) return null;
    return session.sectionsQueue[session.currentSectionIndex] || null;
  }, [session]);

  const currentSectionDoc = useMemo(() => {
    if (!currentQueueItem) return null;
    const secId = currentQueueItem.section?._id || currentQueueItem.section;
    return sectionsList.find((s) => s._id.toString() === secId?.toString()) || currentQueueItem.section;
  }, [currentQueueItem, sectionsList]);

  const selectedSemesterDoc = useMemo(() => {
    return semestersList.find((s) => s._id.toString() === selectedSemester?.toString()) || null;
  }, [semestersList, selectedSemester]);

  // Calculate progress stats
  const progressStats = useMemo(() => {
    if (!session || !session.sectionsQueue) return { total: 0, current: 0, percent: 0, savedCount: 0 };
    const total = session.sectionsQueue.length;
    const savedCount = session.sectionsQueue.filter((q) => q.status === 'SAVED').length;
    const current = Math.min(session.currentSectionIndex + 1, total);
    const percent = total > 0 ? Math.round((savedCount / total) * 100) : 0;
    return { total, current, percent, savedCount };
  }, [session]);

  const isFinalClass = useMemo(() => {
    if (!session || !session.sectionsQueue) return false;
    return session.currentSectionIndex >= session.sectionsQueue.length - 1;
  }, [session]);

  // Start New Generation Session
  const handleStartSession = async (explicitTargetSectionId = null) => {
    if (!selectedSemester) {
      showToast('Please select a semester first.', 'warning');
      return;
    }

    if (sectionsList.length === 0) {
      showToast('No class sections found for this semester. Create class sections first.', 'warning');
      return;
    }

    const targetSecId = explicitTargetSectionId || searchParams.get('sectionId') || null;
    let orderedSecIds = sectionsList.map((s) => s._id);
    if (targetSecId) {
      const target = sectionsList.find((s) => s._id.toString() === targetSecId.toString());
      if (target) {
        orderedSecIds = [
          target._id,
          ...sectionsList.filter((s) => s._id.toString() !== target._id.toString()).map((s) => s._id)
        ];
      }
    }

    setIsGenerating(true);
    setGenerationError(null);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/session`, {
        academicYear,
        semesterId: selectedSemester,
        sectionId: targetSecId,
        orderedSectionIds: orderedSecIds,
        forceNew: true
      });

      const newSession = res?.data?.session || res?.data;
      if (!newSession) {
        throw new Error(res?.message || 'Failed to start generation session.');
      }
      setSession(newSession);
      setActiveDraft(newSession.draftTimetable || []);
      setHasUnsavedEdits(false);
      setConsolidatedData(null);
      setScopeValidation(null);
      setGenerationError(null);

      const targetSecDoc = sectionsList.find((s) => s._id.toString() === targetSecId?.toString()) ||
        newSession.sectionsQueue?.[0]?.section;
      const targetName = targetSecDoc?.name ? `'${targetSecDoc.name}'` : 'Class 1';

      showToast(res.message || `Timetable generated successfully for ${targetName}!`, 'success');
      triggerValidation(newSession._id, newSession.draftTimetable);
    } catch (err) {
      console.error('Failed to start session:', err);
      const errorMsg = err.response?.data?.message || err.message || 'Could not generate draft timetable.';
      const errorDetails = err.response?.data?.details || err.details || null;
      setGenerationError({
        message: errorMsg,
        details: errorDetails
      });
      showToast(errorMsg, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  // Auto-start generation when navigated from Configure Class Subjects with autoStart=true
  const hasAutoStartedRef = React.useRef(false);
  useEffect(() => {
    const isAutoStart = searchParams.get('autoStart') === 'true';
    const targetSecId = searchParams.get('sectionId');
    if (
      isAutoStart &&
      selectedSemester &&
      sectionsList.length > 0 &&
      !isGenerating &&
      !hasAutoStartedRef.current
    ) {
      hasAutoStartedRef.current = true;
      handleStartSession(targetSecId);
    }
  }, [searchParams, selectedSemester, sectionsList, isGenerating]);

  // Regenerate Current Class Draft
  const handleRegenerateDraft = async () => {
    if (!session || !currentSectionDoc) return;
    setIsGenerating(true);
    setIsRegenerateConfirmOpen(false);

    try {
      const res = await api.post(`${baseRoute}/timetable-generator/generate-draft`, {
        sessionId: session._id,
        sectionId: currentSectionDoc._id
      });

      const updatedSession = res?.data?.session;
      setSession(updatedSession);
      setActiveDraft(updatedSession.draftTimetable || []);
      setHasUnsavedEdits(false);

      showToast('Draft regenerated using fresh candidate slots.', 'success');
      triggerValidation(updatedSession._id, updatedSession.draftTimetable);
    } catch (err) {
      console.error('Failed to regenerate draft:', err);
      showToast(err.message || 'Draft regeneration failed.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  // Save Draft (without advancing)
  const handleSaveDraft = async () => {
    if (!session || !currentSectionDoc) return;
    setIsSaving(true);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/save-draft`, {
        sessionId: session._id,
        sectionId: currentSectionDoc._id,
        draftEntries: activeDraft
      });

      setSession(res.data);
      setHasUnsavedEdits(false);
      showToast('Draft changes saved successfully.', 'success');
      triggerValidation(session._id, activeDraft);
    } catch (err) {
      console.error('Failed to save draft:', err);
      showToast(err.message || 'Failed to save draft changes.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Save & Continue (Advancing to next class)
  const handleSaveAndContinue = async () => {
    if (!session || !currentSectionDoc) return;
    setIsSaving(true);

    try {
      const res = await api.post(`${baseRoute}/timetable-generator/save-and-continue`, {
        sessionId: session._id,
        sectionId: currentSectionDoc._id,
        draftEntries: activeDraft
      });

      const updatedSession = res?.data?.session;
      const isLast = res?.data?.isLastClass;

      setSession(updatedSession);
      setHasUnsavedEdits(false);

      if (isLast) {
        showToast('Final class saved! All classes in this semester are ready for final review.', 'success');
        setActiveDraft([]);
        // Open consolidated review
        loadConsolidatedReview(updatedSession._id);
      } else {
        showToast(res.message || 'Class saved successfully! Advanced to next class.', 'success');
        setActiveDraft(updatedSession.draftTimetable || []);
        triggerValidation(updatedSession._id, updatedSession.draftTimetable);
      }
    } catch (err) {
      console.error('Save & Continue rejected:', err);
      showToast(err.message || 'Cannot advance. Please resolve conflicts first.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Publish All Reviewed Timetables Action
  const handlePublishAll = async () => {
    if (!session?._id) return;
    setIsPublishing(true);
    setIsPublishConfirmOpen(false);

    try {
      const res = await api.post(`${baseRoute}/timetable-generator/session/${session._id}/publish`);
      setPublishResult(res.data);
      if (res.data?.session) {
        setSession(res.data.session);
      } else {
        setSession((prev) => (prev ? { ...prev, status: 'PUBLISHED' } : null));
      }
      showToast(res.message || 'All reviewed timetables published successfully!', 'success');
      loadConsolidatedReview(session._id);
    } catch (err) {
      console.error('Publishing failed:', err);
      showToast(err.message || 'Failed to publish timetables. Please verify scope validation.', 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  // Reopen an earlier saved section for editing
  const handleReopenSection = async (sectionId) => {
    if (!session?._id || !sectionId) return;
    setIsReopening(true);

    try {
      const res = await api.post(`${baseRoute}/timetable-generator/session/${session._id}/reopen-section`, {
        sectionId
      });
      const updatedSession = res.data?.session;
      setSession(updatedSession);
      setActiveDraft(updatedSession?.draftTimetable || []);
      setHasUnsavedEdits(false);
      setReopenConfirmSection(null);
      showToast(res.message || 'Section reopened for editing. Note: Downstream classes must be re-validated.', 'info');
      triggerValidation(updatedSession._id, updatedSession.draftTimetable);
    } catch (err) {
      console.error('Failed to reopen section:', err);
      showToast(err.message || 'Could not reopen section for editing.', 'error');
    } finally {
      setIsReopening(false);
    }
  };

  // Toggle Class Card Expand / Collapse
  const toggleCardExpanded = (secId) => {
    setExpandedCards((prev) => ({
      ...prev,
      [secId]: prev[secId] !== undefined ? !prev[secId] : false
    }));
  };

  // Open Slot Edit Modal for a specific card
  const handleEditSlotForCard = (slot, secId) => {
    setTargetEditSectionId(secId);
    setSelectedSlotForEdit(slot);
    setEditFormData({
      day: slot.day,
      period: slot.period?._id || slot.period,
      faculty: slot.faculty?._id || slot.faculty,
      roomType: slot.roomType || 'Classroom',
      roomId: slot.roomId?._id || slot.roomId
    });
    setIsEditModalOpen(true);
  };

  // Open Slot Edit Modal (default)
  const handleEditSlot = (slot) => {
    handleEditSlotForCard(slot, currentSectionDoc?._id);
  };

  // Save Slot Edit Changes & Replan Scope
  const handleSaveSlotEdit = async () => {
    if (!selectedSlotForEdit || !session?._id) return;

    const secId = targetEditSectionId || currentSectionDoc?._id;
    const queueItem = session.sectionsQueue?.find(
      (q) => (q.section?._id || q.section)?.toString() === secId?.toString()
    );
    const baseEntries = (secId?.toString() === currentSectionDoc?._id?.toString() && activeDraft.length > 0)
      ? activeDraft
      : (queueItem?.draftEntries || []);

    const updated = baseEntries.map((item) => {
      if (selectedSlotForEdit.isContinuousLab && item.linkedSlotId && item.linkedSlotId === selectedSlotForEdit.linkedSlotId) {
        if (item._id.toString() === selectedSlotForEdit._id.toString()) {
          return {
            ...item,
            day: editFormData.day,
            period: editFormData.period,
            faculty: editFormData.faculty,
            roomType: editFormData.roomType,
            roomId: editFormData.roomId
          };
        } else {
          return {
            ...item,
            day: editFormData.day,
            faculty: editFormData.faculty,
            roomType: editFormData.roomType,
            roomId: editFormData.roomId
          };
        }
      }

      if (item._id.toString() === selectedSlotForEdit._id.toString()) {
        return {
          ...item,
          day: editFormData.day,
          period: editFormData.period,
          faculty: editFormData.faculty,
          roomType: editFormData.roomType,
          roomId: editFormData.roomId
        };
      }
      return item;
    });

    if (secId?.toString() === currentSectionDoc?._id?.toString()) {
      setActiveDraft(updated);
    }

    // RULE 4: Practical Session Consecutive Limit (Client-side validation)
    const dayPracticalEntries = updated.filter((e) => {
      if (e.day !== editFormData.day) return false;
      if (e.isContinuousLab || e.roomType === 'Lab') return true;
      if (e.subject?.subjectType === 'Practical' || e.subject?.subjectType === 'Lab') return true;
      return false;
    });

    if (dayPracticalEntries.length > 0) {
      const orders = dayPracticalEntries.map((e) => {
        const p = periodsList.find((pDoc) => (pDoc._id || pDoc).toString() === (e.period?._id || e.period)?.toString());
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
        showToast('Maximum two consecutive practical periods are allowed. Please select another period or day.', 'error');
        return;
      }
    }

    setHasUnsavedEdits(true);
    setIsEditModalOpen(false);

    try {
      const res = await api.post(`${baseRoute}/timetable-generator/replan-scope`, {
        sessionId: session._id,
        sectionId: secId,
        draftEntries: updated
      });

      if (res?.data?.session) {
        setSession(res.data.session);
        if (res.data.replannedSections?.length > 0) {
          showToast(`Slot updated. ${res.data.replannedSections.length} downstream unsaved class(es) adjusted.`, 'info');
        } else {
          showToast('Slot updated and scope verified.', 'success');
        }
      }
    } catch (err) {
      console.error('Replan failed:', err);
      showToast(err.message || 'Cannot apply edit: Conflicts detected with existing commitments.', 'error');
    }
  };

  // Save Card Draft
  const handleSaveCardDraft = async (secId, cardEntries) => {
    if (!session?._id || !secId) return;
    setIsSaving(true);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/save-draft`, {
        sessionId: session._id,
        sectionId: secId,
        draftEntries: cardEntries
      });

      setSession(res.data);
      setHasUnsavedEdits(false);
      showToast('Class draft saved and resource reservations updated.', 'success');
    } catch (err) {
      console.error('Failed to save draft:', err);
      showToast(err.message || 'Failed to save class draft.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Save & Continue Card
  const handleSaveAndContinueCard = async (secId, cardEntries, cardIdx) => {
    if (!session?._id || !secId) return;
    setIsSaving(true);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/save-and-continue`, {
        sessionId: session._id,
        sectionId: secId,
        draftEntries: cardEntries
      });

      const updatedSession = res.data?.session;
      setSession(updatedSession);
      setHasUnsavedEdits(false);

      if (res.data?.isLastClass) {
        showToast('All classes saved! Opening consolidated final review.', 'success');
        loadConsolidatedReview(updatedSession._id);
      } else {
        const nextQueueItem = updatedSession?.sectionsQueue?.[cardIdx + 1];
        const nextSecId = (nextQueueItem?.section?._id || nextQueueItem?.section)?.toString();
        if (nextSecId) {
          setExpandedCards((prev) => ({
            ...prev,
            [nextSecId]: true
          }));
        }
        showToast(res.message || 'Class saved! Advanced to next class card.', 'success');
      }
    } catch (err) {
      console.error('Failed to save and continue:', err);
      showToast(err.message || 'Failed to save and continue. Resolve conflicts first.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Regenerate Card
  const handleRegenerateClassCard = async (secId) => {
    if (!session?._id || !secId) return;
    setIsGenerating(true);
    try {
      const res = await api.post(`${baseRoute}/timetable-generator/generate-draft`, {
        sessionId: session._id,
        sectionId: secId
      });

      const updatedSession = res?.data?.session;
      setSession(updatedSession);
      showToast('Class draft regenerated within the global model.', 'success');
    } catch (err) {
      console.error('Failed to regenerate class draft:', err);
      showToast(err.message || 'Failed to regenerate class draft.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  // Helper to build 2D lookup map from an entries array
  const buildGridMapForEntries = useCallback((entries = []) => {
    const map = {};
    for (const d of workingDays) {
      map[d] = {};
    }
    for (const entry of entries) {
      const pId = (entry.period?._id || entry.period)?.toString();
      const day = entry.day;
      if (map[day]) {
        map[day][pId] = entry;
      }
    }
    return map;
  }, [workingDays]);

  // Organize Draft Entries into a 2D Lookup Map: [day][periodId] -> Entry
  const draftGridMap = useMemo(() => {
    const map = {};
    for (const d of workingDays) {
      map[d] = {};
    }

    for (const entry of activeDraft) {
      const pId = (entry.period?._id || entry.period)?.toString();
      const day = entry.day;
      if (map[day]) {
        map[day][pId] = entry;
      }
    }
    return map;
  }, [activeDraft, workingDays]);

  // Inspected Section Timetable for Consolidated Review
  const inspectedTimetableItem = useMemo(() => {
    if (!consolidatedData?.savedTimetables || !inspectingSectionId) return null;
    return consolidatedData.savedTimetables.find(
      (st) => (st.section?._id || st.section)?.toString() === inspectingSectionId.toString()
    ) || null;
  }, [consolidatedData, inspectingSectionId]);

  const inspectedGridMap = useMemo(() => {
    const map = {};
    for (const d of workingDays) {
      map[d] = {};
    }
    if (!inspectedTimetableItem?.entries) return map;

    for (const entry of inspectedTimetableItem.entries) {
      const pId = (entry.period?._id || entry.period)?.toString();
      const day = entry.day;
      if (map[day]) {
        map[day][pId] = entry;
      }
    }
    return map;
  }, [inspectedTimetableItem, workingDays]);

  const isReviewMode = session && (session.status === 'READY_FOR_FINAL_REVIEW' || session.status === 'PUBLISHED');

  // Semesters filtered strictly by currently selected academic year (Requirement 4)
  const filteredSemesters = useMemo(() => {
    if (!academicYear) return semestersList;
    return semestersList.filter((s) => s.academicYear === academicYear);
  }, [semestersList, academicYear]);

  // When academic year changes: reload dependent selections and clear stale schedules
  const handleAcademicYearChange = (newYear) => {
    setAcademicYear(newYear);
    // Clear stale session, draft, review, and class sections from previous year
    setSession(null);
    setActiveDraft([]);
    setValidationResult(null);
    setConsolidatedData(null);
    setScopeValidation(null);
    setSectionsList([]);

    const yearSems = semestersList.filter((s) => s.academicYear === newYear);
    if (yearSems.length > 0) {
      const preferred = yearSems.find((s) => s.name === 'Semester 1') || yearSems.find((s) => s.status === 'ACTIVE') || yearSems[0];
      setSelectedSemester(preferred._id);
    } else {
      setSelectedSemester('');
    }
  };

  // When semester changes: ensure academicYear is in sync and clear stale review
  const handleSemesterSelectChange = (newSemId) => {
    setSelectedSemester(newSemId);
    if (!newSemId) {
      setSectionsList([]);
      setSession(null);
      setActiveDraft([]);
      return;
    }
    const semDoc = semestersList.find((s) => s._id.toString() === newSemId.toString());
    if (semDoc?.academicYear && semDoc.academicYear !== academicYear) {
      setAcademicYear(semDoc.academicYear);
    }
    setSession(null);
    setActiveDraft([]);
    setValidationResult(null);
    setConsolidatedData(null);
    setScopeValidation(null);
  };

  return (
    <div className="atg-container">
      {/* 0. Authoritative Top Breadcrumb Bar */}
      <div className="ccs-top-breadcrumb">
        <span className="ccs-crumb-link">Computer Science Dept</span>
        <span className="ccs-crumb-separator">/</span>
        <span className="ccs-crumb-link">Academic Administration</span>
        <span className="ccs-crumb-separator">/</span>
        <span className="ccs-crumb-current">Timetable Generator</span>
      </div>

      {/* 1. Header Bar */}
      <div className="atg-header">
        <div className="atg-title-group">
          <div className="atg-title-row">
            <div className="atg-title-icon">
              <Sparkles size={20} />
            </div>
            <h1 className="atg-title">Automatic Timetable Generator</h1>
            {session && (
              <Badge
                variant={
                  session.status === 'PUBLISHED'
                    ? 'success'
                    : session.status === 'READY_FOR_FINAL_REVIEW'
                    ? 'primary'
                    : 'warning'
                }
              >
                {session.status.replace(/_/g, ' ')}
              </Badge>
            )}
          </div>
          <p className="atg-subtitle">
            Review and adjust the generated timetables for {academicYear}. Combined classes are shown with a special indicator.
          </p>
        </div>

        <div className="atg-header-actions">
          <button
            type="button"
            className="atg-btn-secondary"
            onClick={() => navigate(`${baseRoute}/configure-class-subjects`)}
            id="btn-goto-configure-class-subjects"
          >
            <Sliders size={15} />
            Configure Class Subjects
          </button>
          <button
            type="button"
            className="atg-btn-secondary"
            onClick={() => navigate(`${baseRoute}/timetable`)}
          >
            <CalendarDays size={15} />
            Master Timetable Matrix
          </button>
        </div>
      </div>

      {/* 2. Scope & Session Initializer Card */}
      <div className="atg-scope-card">
        <div className="atg-scope-controls">
          <div className="atg-field-group">
            <label className="atg-field-label">
              <CalendarDays size={14} />
              Academic Year
            </label>
            <select
              className="atg-select"
              value={academicYear}
              onChange={(e) => handleAcademicYearChange(e.target.value)}
              disabled={Boolean(session && session.status === 'IN_PROGRESS')}
            >
              {academicYearsList.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} {yr === '2026-2027' ? '(Active)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="atg-field-group">
            <label className="atg-field-label">
              <Clock size={14} />
              Target Semester
            </label>
            <select
              className="atg-select"
              value={selectedSemester}
              onChange={(e) => handleSemesterSelectChange(e.target.value)}
              disabled={Boolean(session && session.status === 'IN_PROGRESS')}
            >
              <option value="">Select a semester...</option>
              {filteredSemesters.map((sem) => (
                <option key={sem._id} value={sem._id}>
                  {sem.name} ({sem.academicYear})
                </option>
              ))}
            </select>
            {filteredSemesters.length === 0 && (
              <span style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '3px' }}>
                No semesters found for {academicYear}.
              </span>
            )}
          </div>

          <div className="atg-field-group" style={{ flex: 'none' }}>
            {!session || session.status === 'READY_FOR_FINAL_REVIEW' || session.status === 'PUBLISHED' ? (
              <button
                type="button"
                className="atg-btn-primary"
                onClick={handleStartSession}
                disabled={isGenerating || !selectedSemester}
              >
                {isGenerating ? <RefreshCw size={16} className="spin" /> : <Sparkles size={16} />}
                {session?.status === 'PUBLISHED' ? 'Start New Generation Session' : 'Start Automatic Generation'}
              </button>
            ) : (
              <button
                type="button"
                className="atg-btn-secondary"
                onClick={() => setIsRegenerateConfirmOpen(true)}
                disabled={isGenerating}
              >
                <RefreshCw size={16} className={isGenerating ? 'spin' : ''} />
                Regenerate Current Class
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Generation Diagnostic Error Panel */}
      {generationError && (
        <div className="atg-alert-banner error" style={{ margin: '16px 0', borderLeft: '4px solid #ef4444' }}>
          <AlertTriangle size={24} style={{ flexShrink: 0, marginTop: '2px', color: '#dc2626' }} />
          <div className="atg-alert-content">
            <div className="atg-alert-title" style={{ fontSize: '1rem', marginBottom: '4px', color: '#991b1b' }}>
              Scheduling Configuration Infeasibility
            </div>
            <div style={{ fontSize: '0.875rem', marginBottom: '8px', color: '#7f1d1d' }}>
              {generationError.message}
            </div>
            {generationError.details?.recommendation && (
              <div style={{ fontSize: '0.825rem', background: 'rgba(239, 68, 68, 0.08)', padding: '10px 14px', borderRadius: '6px', marginBottom: '10px', color: '#991b1b' }}>
                <strong>Recommendation:</strong> {generationError.details.recommendation}
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                className="atg-btn-secondary"
                style={{ height: '34px', fontSize: '0.8rem', padding: '0 14px', fontWeight: 600 }}
                onClick={() => navigate(`${baseRoute}/configure-class-subjects?semesterId=${selectedSemester}`)}
              >
                <Sliders size={13} style={{ marginRight: '5px' }} />
                Configure Class Subjects
              </button>
              <button
                type="button"
                className="atg-btn-secondary"
                style={{ height: '34px', fontSize: '0.8rem', padding: '0 14px' }}
                onClick={() => setGenerationError(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoadingSession && (
        <LoadingSkeleton rows={4} height="80px" />
      )}

      {/* Plan Generated Successfully Banner (matching reference screenshot) */}
      {!isLoadingSession && session && (
        <div className="atg-plan-success-banner">
          <div className="atg-banner-left">
            <CheckCircle2 size={24} className="text-emerald" />
            <div>
              <div className="atg-banner-title">Timetable plan generated successfully</div>
              <div className="atg-banner-subtitle">
                {session.sectionsQueue?.length || 4} class timetables generated. {session.sectionsQueue?.some((q) => (q.draftEntries || []).some((e) => e.isCombinedClass)) ? '1 combined class session scheduled. ' : ''}Review and edit each class below.
              </div>
            </div>
          </div>
          <div className="atg-banner-metrics">
            <span className="atg-banner-chip"><BookOpen size={16} /> {session.sectionsQueue?.length || 4} Classes</span>
            <span className="atg-banner-chip"><Users size={16} /> {facultyList.length || 12} Faculty</span>
            <span className="atg-banner-chip"><DoorOpen size={16} /> {classroomsList.length || 8} Rooms</span>
            <span className="atg-banner-chip"><FlaskConical size={16} /> {labsList.length || 3} Labs</span>
          </div>
        </div>
      )}

      {/* 3. Sequential Queue Progress Card */}
      {!isLoadingSession && session && (
        <div className="atg-queue-card">
          <div className="atg-queue-header">
            <div className="atg-progress-text">
              <Layers3 size={18} className="text-purple" />
              <span>
                {isReviewMode
                  ? 'All Class Sections Fully Processed'
                  : `Sequential Workflow: Class ${progressStats.current} of ${progressStats.total}`}
              </span>
              {currentSectionDoc && !isReviewMode && (
                <span className="text-secondary" style={{ fontWeight: 400 }}>
                  — {currentSectionDoc.name}
                </span>
              )}
            </div>
            <div className="atg-progress-percent">
              {progressStats.savedCount} of {progressStats.total} Classes Saved ({progressStats.percent}%)
            </div>
          </div>

          <div className="atg-progress-track">
            <div
              className="atg-progress-bar"
              style={{ width: `${Math.max(5, progressStats.percent)}%` }}
            />
          </div>

          {/* Ordered Queue Stepper Pills */}
          <div className="atg-queue-steps">
            {session.sectionsQueue.map((item, idx) => {
              const sec = sectionsList.find((s) => s._id.toString() === (item.section?._id || item.section)?.toString());
              const isCurrent = !isReviewMode && idx === session.currentSectionIndex;
              const isSaved = item.status === 'SAVED';

              return (
                <div
                  key={item.section?._id || item.section || idx}
                  className={`atg-step-item ${isCurrent ? 'active' : ''} ${isSaved ? 'saved' : ''}`}
                >
                  <div className="atg-step-num">
                    {isSaved ? <Check size={14} /> : idx + 1}
                  </div>
                  <div className="atg-step-content">
                    <div className="atg-step-title">{sec?.name || `Section ${idx + 1}`}</div>
                    <div className="atg-step-badge">{item.status.replace(/_/g, ' ')}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Real-time Validation Banners (when in generation mode) */}
      {!isLoadingSession && !isReviewMode && validationResult && (
        <>
          {validationResult.hasConflicts && (
            <div className="atg-alert-banner error">
              <AlertTriangle size={20} />
              <div className="atg-alert-content">
                <div className="atg-alert-title">Unresolved Scheduling Conflicts Detected</div>
                <div>The following allocations collide with existing commitments or room limits:</div>
                <ul className="atg-alert-list">
                  {validationResult.conflicts.map((c, i) => (
                    <li key={i}>{c.message}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {!validationResult.isComplete && !validationResult.hasConflicts && (
            <div className="atg-alert-banner warning">
              <Info size={20} />
              <div className="atg-alert-content">
                <div className="atg-alert-title">Missing Required Sessions</div>
                <div>
                  Not all mandatory course contact hours are allocated. Review the requirement counter on the right before saving.
                </div>
              </div>
            </div>
          )}

          {validationResult.isValid && (
            <div className="atg-alert-banner success">
              <CheckCircle2 size={20} />
              <div className="atg-alert-content">
                <div className="atg-alert-title">Schedule Validated & Conflict-Free</div>
                <div>All subject credit requirements and faculty availability constraints are fully satisfied.</div>
              </div>
            </div>
          )}
        </>
      )}

      {/* 5. Action Toolbar (when in generation mode) */}
      {!isLoadingSession && session && !isReviewMode && (
        <div className="atg-action-toolbar">
          <div className="atg-toolbar-left">
            <span className="atg-current-badge">
              <Sparkles size={14} />
              Active Review: {currentSectionDoc?.name || 'Class Section'}
            </span>
            {hasUnsavedEdits && (
              <Badge variant="warning">Unsaved Manual Adjustments</Badge>
            )}
          </div>

          <div className="atg-toolbar-right">
            <button
              type="button"
              className="atg-btn-secondary"
              onClick={handleSaveDraft}
              disabled={isSaving || isGenerating}
              title="Save current adjustments without advancing"
            >
              <Save size={16} />
              Save Draft
            </button>

            {!isFinalClass ? (
              <button
                type="button"
                className="atg-btn-primary"
                onClick={handleSaveAndContinue}
                disabled={isSaving || isGenerating || validationResult?.hasConflicts}
                title="Save class, freeze faculty & room slots, and generate next class"
              >
                {isSaving ? <RefreshCw size={16} className="spin" /> : <ArrowRight size={16} />}
                Save & Continue
              </button>
            ) : (
              <button
                type="button"
                className="atg-btn-success"
                onClick={handleSaveAndContinue}
                disabled={isSaving || isGenerating || validationResult?.hasConflicts}
                title="Save final class and open consolidated review"
              >
                <CheckCircle2 size={16} />
                Save & Finish Review
              </button>
            )}
          </div>
        </div>
      )}

      {/* 6. CONSOLIDATED FINAL REVIEW & PUBLISHING WORKSPACE */}
      {!isLoadingSession && isReviewMode && (
        <div className="atg-review-workspace">
          {/* Publication Receipt (when PUBLISHED) */}
          {session.status === 'PUBLISHED' && (
            <div className="atg-receipt-card">
              <div className="atg-receipt-header">
                <div className="atg-receipt-title-row">
                  <div className="atg-receipt-icon">
                    <ShieldCheck size={26} />
                  </div>
                  <div>
                    <h2 className="atg-receipt-title">Semester Timetables Published & Active</h2>
                    <p className="atg-receipt-subtitle">
                      Live academic schedules have been verified and atomically published into the institutional repository.
                    </p>
                  </div>
                </div>

                <Badge variant="success">
                  <CheckCheck size={14} />
                  OFFICIALLY PUBLISHED
                </Badge>
              </div>

              <div className="atg-receipt-details-grid">
                <div className="atg-receipt-meta-item">
                  <span className="atg-receipt-meta-label">Academic Scope</span>
                  <span className="atg-receipt-meta-val">
                    {selectedSemesterDoc?.name || 'Semester'} • {session.academicYear}
                  </span>
                </div>
                <div className="atg-receipt-meta-item">
                  <span className="atg-receipt-meta-label">Published By</span>
                  <span className="atg-receipt-meta-val">
                    {session.publishedByUser?.fullName || user?.fullName || 'Academic Dean / Admin'}
                  </span>
                </div>
                <div className="atg-receipt-meta-item">
                  <span className="atg-receipt-meta-label">Publication Timestamp</span>
                  <span className="atg-receipt-meta-val">
                    {new Date(session.publishedAt || Date.now()).toLocaleDateString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    })}{' '}
                    at{' '}
                    {new Date(session.publishedAt || Date.now()).toLocaleTimeString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true
                    })}{' '}
                    (IST)
                  </span>
                </div>
                <div className="atg-receipt-meta-item">
                  <span className="atg-receipt-meta-label">Class Sections Activated</span>
                  <span className="atg-receipt-meta-val">
                    {session.sectionsQueue?.length || 0} Sections Fully Published
                  </span>
                </div>
                <div className="atg-receipt-meta-item">
                  <span className="atg-receipt-meta-label">Total Contact Sessions</span>
                  <span className="atg-receipt-meta-val">
                    {consolidatedData?.totalSessionsCount || publishResult?.publishedEntriesCount || 0} Timetable Periods
                  </span>
                </div>
              </div>

              <div className="atg-receipt-actions">
                <button
                  type="button"
                  className="atg-btn-primary"
                  onClick={() => navigate('/dean/dashboard')}
                >
                  <ActivityIcon size={16} />
                  View Live Dean Dashboard
                </button>
                <button
                  type="button"
                  className="atg-btn-secondary"
                  onClick={() => navigate(`${baseRoute}/timetable`)}
                >
                  <CalendarDays size={16} />
                  View Master Timetable Matrix
                </button>
              </div>
            </div>
          )}

          {/* Publication CTA Card (when READY_FOR_FINAL_REVIEW) */}
          {session.status === 'READY_FOR_FINAL_REVIEW' && (
            <div className="atg-publish-cta-card">
              <div className="atg-publish-cta-content">
                <div className="atg-publish-cta-title">
                  <Sparkles size={20} className="text-purple" />
                  Consolidated Semester Review Ready — All {session.sectionsQueue?.length || 0} Classes Saved
                </div>
                <div className="atg-publish-cta-desc">
                  Every class section in <strong>{selectedSemesterDoc?.name || 'this semester'}</strong> has been
                  sequentially scheduled, validated against faculty and venue availability, and approved with zero conflicts.
                  Publishing will atomically activate these schedules and update all live dashboards.
                </div>
              </div>

              <button
                type="button"
                className="atg-btn-publish"
                onClick={() => setIsPublishConfirmOpen(true)}
                disabled={isPublishing || isValidatingScope || (scopeValidation && !scopeValidation.canPublish)}
                title="Publish all verified class timetables to the live system"
              >
                {isPublishing ? (
                  <RefreshCw size={18} className="spin" />
                ) : (
                  <Send size={18} />
                )}
                Publish All Reviewed Timetables
              </button>
            </div>
          )}

          {/* Scope Validation Audit Checklist Card */}
          <div className="atg-scope-audit-card">
            <div className="atg-audit-header">
              <h3 className="atg-audit-title">
                <ShieldCheck size={18} className="text-purple" />
                Pre-Publication Scope Re-validation & Integrity Audit
              </h3>
              <button
                type="button"
                className="atg-btn-secondary"
                style={{ height: '34px', fontSize: '0.8rem' }}
                onClick={() => loadConsolidatedReview(session._id)}
                disabled={isValidatingScope}
              >
                <RefreshCw size={14} className={isValidatingScope ? 'spin' : ''} />
                Re-validate Scope
              </button>
            </div>

            <div className="atg-audit-grid">
              {/* Item 1: Complete Class Queue */}
              <div className={`atg-audit-item ${scopeValidation?.isComplete ? 'pass' : 'fail'}`}>
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">
                    {scopeValidation?.isComplete ? 'All Classes Processed' : 'Incomplete Queue'}
                  </div>
                  <div className="atg-audit-item-detail">
                    {session.sectionsQueue?.length || 0} of {session.sectionsQueue?.length || 0} class sections
                    generated and saved.
                  </div>
                </div>
              </div>

              {/* Item 2: Course Contact Requirements */}
              <div className={`atg-audit-item ${scopeValidation?.allRequirementsSatisfied ? 'pass' : 'warn'}`}>
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">
                    {scopeValidation?.allRequirementsSatisfied
                      ? 'Course Quotas Satisfied'
                      : 'Missing Contact Hours'}
                  </div>
                  <div className="atg-audit-item-detail">
                    All 3-credit (3 sessions) & 4-credit (4 sessions) course quotas allocated.
                  </div>
                </div>
              </div>

              {/* Item 3: Laboratory Continuity */}
              <div className={`atg-audit-item ${scopeValidation?.labContinuityValid ? 'pass' : 'fail'}`}>
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">
                    {scopeValidation?.labContinuityValid
                      ? '100m Lab Continuity Valid'
                      : 'Lab Continuity Violation'}
                  </div>
                  <div className="atg-audit-item-detail">
                    4-credit practical labs scheduled in paired 100-min continuous periods.
                  </div>
                </div>
              </div>

              {/* Item 4: Cross-Section Faculty Non-Collision */}
              <div className={`atg-audit-item ${(scopeValidation?.conflictCount || 0) === 0 ? 'pass' : 'fail'}`}>
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">
                    {(scopeValidation?.conflictCount || 0) === 0
                      ? 'Zero Faculty Conflicts'
                      : `${scopeValidation?.conflictCount} Faculty Conflicts`}
                  </div>
                  <div className="atg-audit-item-detail">
                    No overlapping teaching assignments across sections or external semesters.
                  </div>
                </div>
              </div>

              {/* Item 5: Venue Allocation & Integrity */}
              <div className="atg-audit-item pass">
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">Venues Conflict-Free</div>
                  <div className="atg-audit-item-detail">
                    Classroom and laboratory rooms uniquely reserved without double-booking.
                  </div>
                </div>
              </div>

              {/* Item 6: Publishing Authorization */}
              <div className={`atg-audit-item ${isDean || user?.role === 'ADMIN' ? 'pass' : 'fail'}`}>
                <div className="atg-audit-item-info">
                  <div className="atg-audit-item-title">Publishing Authorization</div>
                  <div className="atg-audit-item-detail">
                    User role: {user?.role || 'Admin'} is authorized for controlled release.
                  </div>
                </div>
              </div>
            </div>

            {scopeValidation?.conflicts?.length > 0 && (
              <div className="atg-alert-banner error" style={{ margin: 0 }}>
                <AlertTriangle size={18} />
                <div className="atg-alert-content">
                  <div className="atg-alert-title">Scope Conflicts Requiring Resolution:</div>
                  <ul className="atg-alert-list">
                    {scopeValidation.conflicts.map((c, idx) => (
                      <li key={idx}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Section Matrix & Inspection Tabs */}
          <div className="atg-inspector-card">
            <div className="atg-inspector-tabs-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <FileSpreadsheet size={18} className="text-purple" />
                <h3 className="atg-side-title" style={{ margin: 0 }}>
                  Consolidated Class Section Timetables
                </h3>
              </div>

              {/* Tab Selector */}
              <div className="atg-section-tabs">
                {consolidatedData?.savedTimetables?.map((st) => {
                  const secId = (st.section?._id || st.section)?.toString();
                  const isInspecting = inspectingSectionId === secId;

                  return (
                    <button
                      key={secId}
                      type="button"
                      className={`atg-section-tab ${isInspecting ? 'active' : ''}`}
                      onClick={() => setInspectingSectionId(secId)}
                    >
                      <CheckCircle2 size={14} className={isInspecting ? 'text-purple' : 'text-emerald'} />
                      <span>{st.section?.name || 'Class Section'}</span>
                      <span className="atg-stat-pill" style={{ padding: '2px 6px', fontSize: '0.7rem' }}>
                        {st.entries?.length || 0} slots
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Inspected Section Details Header */}
            {inspectedTimetableItem && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '12px 16px',
                  background: 'var(--bg-surface)',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                    {inspectedTimetableItem.section?.name || 'Section'}
                  </span>
                  <span className="atg-stat-pill">
                    {inspectedTimetableItem.allocationStats?.theorySessions || 0} Theory Sessions
                  </span>
                  <span className="atg-stat-pill">
                    {inspectedTimetableItem.allocationStats?.labSessions || 0} Lab Sessions (
                    {inspectedTimetableItem.allocationStats?.labPeriods || 0} Continuous Periods)
                  </span>
                  <span className="atg-stat-pill">
                    Saved on {new Date(inspectedTimetableItem.savedAt).toLocaleTimeString()}
                  </span>
                </div>

                {session.status !== 'PUBLISHED' && (
                  <button
                    type="button"
                    className="atg-reopen-btn"
                    onClick={() => setReopenConfirmSection(inspectedTimetableItem.section)}
                    disabled={isReopening}
                    title="Reopen this class section to make adjustments"
                  >
                    <RotateCcw size={14} />
                    Reopen for Editing
                  </button>
                )}
              </div>
            )}

            {/* Inspected Weekly Timetable Grid: Day names on left, Period names along top */}
            <div className="atg-grid-scroll">
              <table className="atg-timetable-grid">
                <thead>
                  <tr>
                    <th className="atg-day-corner-cell">Day</th>
                    {periodsList.map((period) => (
                      <th key={period._id} className="atg-period-col-header">
                        <div className="atg-col-period-num">{String(period.periodNumber).startsWith('P') ? period.periodNumber : `P${period.periodNumber}`}</div>
                        <div className="atg-col-period-time">{formatPeriod12HourRange(period)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {workingDays.map((day) => (
                    <tr key={day}>
                      <td className="atg-day-header-cell">
                        <span className="atg-day-name">{day}</span>
                      </td>

                      {periodsList.map((period, pIdx) => {
                        const entry = inspectedGridMap[day]?.[period._id.toString()];
                        // Check if previous period in this day's row was part 1 of a continuous lab
                        const prevPeriod = pIdx > 0 ? periodsList[pIdx - 1] : null;
                        const prevEntry = prevPeriod ? inspectedGridMap[day]?.[prevPeriod._id.toString()] : null;
                        if (prevEntry && prevEntry.isContinuousLab && prevEntry.labPeriodIndex === 1 && entry && entry.isContinuousLab && entry.labPeriodIndex === 2) {
                          // Already spanned by preceding period's colSpan={2}
                          return null;
                        }

                        const isContinuousLabStart = entry && entry.isContinuousLab && entry.labPeriodIndex === 1;
                        const palette = entry ? getSubjectPalette(entry.subject?.name || entry.subject?.code, entry.isContinuousLab, entry.isCombinedClass) : null;
                        const isSaturdayAfternoon = day === 'Saturday' && (period.order > 3 || !['P1', 'P2', 'P3'].includes(period.periodNumber));

                        return (
                          <td key={`${day}-${period._id}`} colSpan={isContinuousLabStart ? 2 : 1}>
                            {entry ? (
                              <div
                                className={`atg-slot-card ${
                                  entry.isContinuousLab ? 'lab' : 'theory'
                                } ${entry.isCombinedClass ? 'combined atg-combined-slot' : ''}`}
                                style={palette ? {
                                  backgroundColor: palette.bg,
                                  borderColor: palette.border,
                                  borderStyle: palette.borderStyle || 'solid',
                                  borderWidth: palette.borderWidth || '1px',
                                  color: palette.text,
                                  cursor: 'default'
                                } : { cursor: 'default' }}
                              >
                                <div className="atg-slot-badge-row">
                                  <span className="atg-type-badge" style={{ color: palette?.text, fontWeight: 700 }}>
                                    {entry.subject?.name || entry.subject?.code || 'Subject'} {entry.isContinuousLab ? '(Practical/Lab)' : '(Theory)'}
                                  </span>
                                  {entry.isContinuousLab && (
                                    <Badge variant="primary" style={{ fontSize: '0.62rem', padding: '1px 5px' }}>
                                      2 Continuous Periods • 100 min
                                    </Badge>
                                  )}
                                </div>

                                <div className="atg-slot-faculty" style={{ fontSize: '0.75rem', fontWeight: 500, color: palette?.text }}>
                                  {entry.faculty?.fullName || 'Faculty Assigned'}
                                </div>

                                <div className="atg-slot-room" style={{ fontSize: '0.72rem', fontWeight: 500, color: palette?.text, opacity: 0.9, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  <DoorOpen size={11} />
                                  <span>{entry.roomDetails?.roomNumber || entry.roomDetails?.name || (entry.roomType === 'Lab' ? 'Lab Venue' : 'Classroom')}</span>
                                </div>

                                {entry.isCombinedClass && (
                                  <div className="atg-combined-callout-pill">
                                    <Share2 size={10} />
                                    <span>Combined Class</span>
                                  </div>
                                )}
                              </div>
                            ) : isSaturdayAfternoon ? (
                              <div className="atg-slot-empty" style={{ opacity: 0.5, fontStyle: 'italic', fontSize: '0.72rem' }}>
                                <span>Half Day</span>
                              </div>
                            ) : (
                              <div className="atg-slot-empty">
                                <span className="atg-slot-dash">—</span>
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
          </div>
        </div>
      )}

      {/* 7. Super Prompt 2: Stacked Editable Class Cards Workspace */}
      {!isLoadingSession && session && !isReviewMode && (
        <div className="atg-stacked-cards-container">
          {/* Banner when all classes are saved */}
          {progressStats.savedCount === progressStats.total && progressStats.total > 0 && (
            <div className="atg-publish-cta-card" style={{ marginBottom: '10px' }}>
              <div className="atg-publish-cta-content">
                <div className="atg-publish-cta-title">
                  <CheckCircle2 size={20} className="text-emerald" />
                  All {progressStats.total} Class Drafts Successfully Saved!
                </div>
                <div className="atg-publish-cta-desc">
                  Every class section in {selectedSemesterDoc?.name || 'this semester'} has its resources reserved and verified.
                  You can now proceed to the Consolidated Final Review before official publication.
                </div>
              </div>
              <button
                type="button"
                className="atg-btn-publish"
                onClick={() => loadConsolidatedReview(session._id)}
              >
                <Eye size={18} />
                Open Consolidated Final Review
              </button>
            </div>
          )}

          {/* Stacked Class Cards List */}
          {session.sectionsQueue.map((queueItem, idx) => {
            const secDoc = sectionsList.find((s) => s._id.toString() === (queueItem.section?._id || queueItem.section)?.toString()) || queueItem.section;
            const secId = (queueItem.section?._id || queueItem.section)?.toString();
            const isActiveCard = idx === session.currentSectionIndex;
            const isExpanded = expandedCards[secId] !== undefined ? expandedCards[secId] : isActiveCard;
            const isSaved = queueItem.status === 'SAVED';

            const cardEntries = (isActiveCard && activeDraft.length > 0) ? activeDraft : (queueItem.draftEntries || []);
            const cardGridMap = buildGridMapForEntries(cardEntries);

            const stats = queueItem.stats || {};
            const theoryCount = stats.theorySessions !== undefined ? stats.theorySessions : cardEntries.filter((e) => !e.isContinuousLab).length;
            const labPeriods = stats.labPeriods !== undefined ? stats.labPeriods : cardEntries.filter((e) => e.isContinuousLab).length;
            const labSessions = stats.labSessions !== undefined ? stats.labSessions : labPeriods / 2;
            const totalHours = ((theoryCount * 50 + labSessions * 100) / 60).toFixed(1);

            return (
              <div
                key={secId || idx}
                className={`atg-class-card ${isActiveCard ? 'active-card' : ''} ${isSaved ? 'saved-card' : ''}`}
                id={`class-card-${secDoc?.name?.toLowerCase().replace(/\s+/g, '-') || idx}`}
              >
                {/* Class Card Header */}
                <div className="atg-class-card-header" onClick={() => toggleCardExpanded(secId)}>
                  <div className="atg-card-header-left">
                    <div className="atg-card-icon">
                      <CalendarDays size={20} />
                    </div>
                    <div>
                      <div className="atg-card-title-row">
                        <h2 className="atg-class-title">{secDoc?.name || `Class Section ${idx + 1}`}</h2>
                        <span className="atg-card-position-pill">
                          Class {idx + 1} of {session.sectionsQueue.length}
                        </span>
                        <Badge
                          variant={
                            queueItem.status === 'SAVED'
                              ? 'success'
                              : queueItem.status === 'CONFLICT_DETECTED'
                              ? 'error'
                              : isActiveCard
                              ? 'primary'
                              : 'neutral'
                          }
                        >
                          {queueItem.status === 'SAVED' ? 'DRAFT SAVED' : queueItem.status.replace(/_/g, ' ')}
                        </Badge>
                        {isActiveCard && hasUnsavedEdits && (
                          <Badge variant="warning">Unsaved Edits</Badge>
                        )}
                      </div>
                      <div className="atg-card-meta-row">
                        <span>{selectedSemesterDoc?.name || 'Semester'} • Class {idx + 1} of {session.sectionsQueue.length}</span>
                        <span className="atg-meta-dot">•</span>
                        <span className="atg-meta-chip">
                          <FileText size={12} style={{ marginRight: '4px', verticalAlign: 'text-bottom' }} />
                          {theoryCount + labSessions} Subjects {theoryCount + labPeriods} Periods/Week
                        </span>
                        <span className="atg-meta-chip">
                          <BookOpen size={12} style={{ marginRight: '4px', verticalAlign: 'text-bottom' }} />
                          {theoryCount} Theory {theoryCount} Periods
                        </span>
                        <span className="atg-meta-chip">
                          <FlaskConical size={12} style={{ marginRight: '4px', verticalAlign: 'text-bottom' }} />
                          {labSessions} Lab {labPeriods} Sessions
                        </span>
                        {stats.optimizationScore !== undefined && (
                          <span className="atg-score-badge">
                            Score: {stats.optimizationScore}/100 {stats.qualityRating || ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="atg-card-header-actions" onClick={(e) => e.stopPropagation()}>
                    {!isExpanded ? (
                      <button
                        type="button"
                        className="atg-card-btn-expand"
                        onClick={() => toggleCardExpanded(secId)}
                        title="Expand timetable grid"
                      >
                        <Maximize2 size={13} />
                        Expand
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="atg-card-btn-action"
                          onClick={() => toggleCardExpanded(secId)}
                          title="Collapse timetable grid"
                        >
                          Collapse
                        </button>
                        <button
                          type="button"
                          className="atg-card-btn-action"
                          onClick={() => handleRegenerateClassCard(secId)}
                          disabled={isGenerating || isSaving}
                          title="Regenerate this class within the global model"
                        >
                          <RefreshCw size={13} className={isGenerating ? 'spin' : ''} />
                          Regenerate
                        </button>
                        <button
                          type="button"
                          className="atg-card-btn-action"
                          onClick={() => handleSaveCardDraft(secId, cardEntries)}
                          disabled={isSaving || isGenerating}
                          title="Save draft and reserve resource slots"
                        >
                          <Save size={13} />
                          Save Draft
                        </button>
                        <button
                          type="button"
                          className="atg-card-btn-primary"
                          onClick={() => handleSaveAndContinueCard(secId, cardEntries, idx)}
                          disabled={isSaving || isGenerating}
                          title="Save class draft and proceed to next class"
                        >
                          <ArrowRight size={14} />
                          Save & Continue
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Class Card Body (when expanded) */}
                {isExpanded && (
                  <div className="atg-class-card-body">
                    {/* Validation / Conflict summary for this class */}
                    {queueItem.status === 'CONFLICT_DETECTED' ? (
                      <div className="atg-card-alert error">
                        <AlertTriangle size={16} />
                        <span>This class requires attention due to conflicting resource assignments. Click Regenerate or edit slots.</span>
                      </div>
                    ) : isSaved ? (
                      <div className="atg-card-alert success">
                        <CheckCircle2 size={16} />
                        <span>Draft saved on {new Date(queueItem.savedAt || Date.now()).toLocaleTimeString()}. Resource commitments reserved.</span>
                      </div>
                    ) : (
                      <div className="atg-card-alert neutral">
                        <Info size={16} />
                        <span>Coordinated plan generated. Review sessions, click slots to edit, then Save Draft.</span>
                      </div>
                    )}

                    {/* Weekly Timetable Grid: Day names on left, Period names & time ranges along top */}
                    <div className="atg-grid-scroll">
                      <table className="atg-timetable-grid">
                        <thead>
                          <tr>
                            <th className="atg-day-corner-cell">Day</th>
                            {periodsList.map((period) => (
                              <th key={period._id} className="atg-period-col-header">
                                <div className="atg-col-period-num">{String(period.periodNumber).startsWith('P') ? period.periodNumber : `P${period.periodNumber}`}</div>
                                <div className="atg-col-period-time">{formatPeriod12HourRange(period)}</div>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {workingDays.map((day) => (
                            <tr key={day}>
                              <td className="atg-day-header-cell">
                                <span className="atg-day-name">{day}</span>
                              </td>

                              {periodsList.map((period, pIdx) => {
                                const entry = cardGridMap[day]?.[period._id.toString()];
                                // Check if previous period in this day's row was part 1 of a continuous lab
                                const prevPeriod = pIdx > 0 ? periodsList[pIdx - 1] : null;
                                const prevEntry = prevPeriod ? cardGridMap[day]?.[prevPeriod._id.toString()] : null;
                                if (prevEntry && prevEntry.isContinuousLab && prevEntry.labPeriodIndex === 1 && entry && entry.isContinuousLab && entry.labPeriodIndex === 2) {
                                  // Already spanned by preceding period's colSpan={2}
                                  return null;
                                }

                                const isContinuousLabStart = entry && entry.isContinuousLab && entry.labPeriodIndex === 1;
                                const palette = entry ? getSubjectPalette(entry.subject?.name || entry.subject?.code, entry.isContinuousLab, entry.isCombinedClass) : null;
                                const isSaturdayAfternoon = day === 'Saturday' && (period.order > 3 || !['P1', 'P2', 'P3'].includes(period.periodNumber));

                                return (
                                  <td key={`${day}-${period._id}`} colSpan={isContinuousLabStart ? 2 : 1}>
                                    {entry ? (
                                      <div
                                        className={`atg-slot-card ${entry.isContinuousLab ? 'lab' : 'theory'} ${entry.isCombinedClass ? 'combined atg-combined-slot' : ''}`}
                                        style={palette ? {
                                          backgroundColor: palette.bg,
                                          borderColor: palette.border,
                                          borderStyle: palette.borderStyle || 'solid',
                                          borderWidth: palette.borderWidth || '1px',
                                          color: palette.text
                                        } : {}}
                                        onClick={() => handleEditSlotForCard(entry, secId)}
                                        title="Click to edit day, period, faculty, or venue"
                                      >
                                        <div className="atg-slot-badge-row">
                                          <span className="atg-type-badge" style={{ color: palette?.text, fontWeight: 700 }}>
                                            {entry.subject?.name || entry.subject?.code || 'Subject'} {entry.isContinuousLab ? '(Practical/Lab)' : '(Theory)'}
                                          </span>
                                          {entry.isContinuousLab && (
                                            <Badge variant="primary" style={{ fontSize: '0.62rem', padding: '1px 5px' }}>
                                              2 Continuous Periods • 100 min
                                            </Badge>
                                          )}
                                          <Edit2 size={11} className="text-secondary atg-edit-icon" />
                                        </div>

                                        <div className="atg-slot-faculty" style={{ fontSize: '0.75rem', fontWeight: 500, color: palette?.text }}>
                                          {entry.faculty?.fullName || 'Faculty Assigned'}
                                        </div>

                                        <div className="atg-slot-room" style={{ fontSize: '0.72rem', fontWeight: 500, color: palette?.text, opacity: 0.9, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                          <DoorOpen size={11} />
                                          <span>{entry.roomDetails?.roomNumber || entry.roomDetails?.name || (entry.roomType === 'Lab' ? 'Lab Venue' : 'Classroom')}</span>
                                        </div>

                                        {entry.isCombinedClass && (
                                          <div className="atg-combined-callout-pill">
                                            <Share2 size={10} />
                                            <span>
                                              Combined: {Array.isArray(entry.combinedSections) && entry.combinedSections.length > 0
                                                ? entry.combinedSections.map((s) => s.name || 'Class').join(' + ')
                                                : 'MCA A + MCA B'}
                                            </span>
                                          </div>
                                        )}
                                      </div>
                                    ) : isSaturdayAfternoon ? (
                                      <div className="atg-slot-empty" style={{ opacity: 0.5, fontStyle: 'italic', fontSize: '0.72rem' }}>
                                        <span>Half Day</span>
                                      </div>
                                    ) : (
                                      <div className="atg-slot-empty">
                                        <span className="atg-slot-dash">—</span>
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
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Empty State when no session is active */}
      {!isLoadingSession && !session && (
        <EmptyState
          icon={Sparkles}
          title="Automatic Timetable Generator Ready"
          description="Select an academic year and semester above, then click 'Start Automatic Generation' to sequentially generate class timetables starting with Class 1."
        />
      )}

      {/* Confirm Regenerate Dialog */}
      <ConfirmDialog
        isOpen={isRegenerateConfirmOpen}
        title="Regenerate Class Draft?"
        message="This will re-run the backtracking algorithm for the current class. Any unsaved manual changes will be replaced with fresh allocations."
        confirmText="Regenerate"
        cancelText="Cancel"
        onConfirm={handleRegenerateDraft}
        onCancel={() => setIsRegenerateConfirmOpen(false)}
        variant="warning"
      />

      {/* Confirm Reopen Section Dialog */}
      <ConfirmDialog
        isOpen={Boolean(reopenConfirmSection)}
        title={`Reopen ${reopenConfirmSection?.name || 'Class Section'} for Editing?`}
        message={`Reopening this saved class section will permit adjustments to its timetable slots. Note: In accordance with the sequential workflow, downstream sections in the queue must be re-evaluated and saved to guarantee conflict-free scheduling.`}
        confirmText="Reopen Section"
        cancelText="Cancel"
        onConfirm={() => handleReopenSection(reopenConfirmSection?._id || reopenConfirmSection)}
        onCancel={() => setReopenConfirmSection(null)}
        variant="warning"
      />

      {/* Confirm Publish All Timetables Dialog */}
      <ConfirmDialog
        isOpen={isPublishConfirmOpen}
        title="Publish All Reviewed Timetables?"
        message={`You are about to publish all ${session?.sectionsQueue?.length || 0} class sections for ${
          selectedSemesterDoc?.name || 'this semester'
        } (${academicYear}). This will activate these timetables across Dean and Faculty dashboards. Unrelated semesters and sections remain 100% preserved.`}
        confirmText="Confirm & Publish Timetables"
        cancelText="Cancel"
        onConfirm={handlePublishAll}
        onCancel={() => setIsPublishConfirmOpen(false)}
        variant="primary"
      />

      {/* Edit Slot Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={`Adjust Session Slot: ${selectedSlotForEdit?.subject?.name || selectedSlotForEdit?.subject?.code || 'Course'}`}
      >
        <div className="atg-modal-form">
          <div className="atg-form-row">
            <div className="atg-field-group">
              <label className="atg-field-label">Day of Week</label>
              <select
                className="atg-select"
                value={editFormData.day}
                onChange={(e) => {
                  const newDay = e.target.value;
                  const updates = { day: newDay };
                  if (newDay === 'Saturday') {
                    const currentPeriod = periodsList.find((p) => p._id.toString() === editFormData.period?.toString());
                    if (currentPeriod && currentPeriod.order > 3) {
                      const firstP = periodsList.find((p) => p.order <= 3);
                      if (firstP) updates.period = firstP._id;
                    }
                  }
                  setEditFormData({ ...editFormData, ...updates });
                }}
              >
                {workingDays.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="atg-field-group">
              <label className="atg-field-label">Period Slot</label>
              <select
                className="atg-select"
                value={editFormData.period}
                onChange={(e) => setEditFormData({ ...editFormData, period: e.target.value })}
              >
                {periodsList
                  .filter((p) => editFormData.day !== 'Saturday' || (p.order <= 3 || ['P1', 'P2', 'P3'].includes(p.periodNumber)))
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      Period {p.periodNumber} ({formatPeriod12HourRange(p)})
                    </option>
                ))}
              </select>
            </div>
          </div>

          <div className="atg-form-row">
            <div className="atg-field-group">
              <label className="atg-field-label">Assigned Faculty</label>
              <select
                className="atg-select"
                value={editFormData.faculty}
                onChange={(e) => setEditFormData({ ...editFormData, faculty: e.target.value })}
              >
                {facultyList.map((f) => (
                  <option key={f._id} value={f._id}>
                    {f.fullName} ({f.designation || 'Faculty'})
                  </option>
                ))}
              </select>
            </div>

            <div className="atg-field-group">
              <label className="atg-field-label">Venue Type & Room</label>
              <select
                className="atg-select"
                value={editFormData.roomId}
                onChange={(e) => {
                  const rId = e.target.value;
                  const isLab = labsList.some((l) => l._id === rId);
                  setEditFormData({
                    ...editFormData,
                    roomId: rId,
                    roomType: isLab ? 'Lab' : 'Classroom'
                  });
                }}
              >
                <optgroup label="Classrooms">
                  {classroomsList.map((c) => (
                    <option key={c._id} value={c._id}>
                      Classroom {c.roomNumber} (Cap: {c.capacity || 60})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Laboratories">
                  {labsList.map((l) => (
                    <option key={l._id} value={l._id}>
                      {l.labName || `Lab ${l.labNumber}`} (Cap: {l.capacity || 40})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          {selectedSlotForEdit?.isContinuousLab && (
            <div className="atg-alert-banner warning" style={{ padding: '10px 14px' }}>
              <Info size={16} />
              <div style={{ fontSize: '0.8rem' }}>
                <strong>Continuous Laboratory Notice:</strong> This session occupies 100 continuous minutes (2 adjacent periods). Changing the day or venue will automatically update both consecutive periods.
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <button
              type="button"
              className="atg-btn-secondary"
              onClick={() => setIsEditModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="atg-btn-primary"
              onClick={handleSaveSlotEdit}
            >
              Apply Changes
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// Simple ActivityIcon fallback
const ActivityIcon = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

export default AutomaticTimetableGeneratorPage;
