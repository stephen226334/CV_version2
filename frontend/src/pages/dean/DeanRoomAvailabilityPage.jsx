import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  DoorOpen,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Search,
  Filter,
  RefreshCw,
  Calendar,
  Clock,
  Users,
  MapPin,
  X,
  Eye,
  Info,
  Layers,
  AlertTriangle,
  ChevronRight
} from 'lucide-react';
import deanApi from '../../api/dean';
import useRealtimeEvents from '../../hooks/useRealtimeEvents';
import { useToast } from '../../context/ToastContext';

export const DeanRoomAvailabilityPage = () => {
  const { showToast } = useToast();

  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const [selectedDay, setSelectedDay] = useState('Monday');
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [venueTypeFilter, setVenueTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [availabilityData, setAvailabilityData] = useState({
    summary: {
      totalRooms: 0,
      availableRooms: 0,
      occupiedRooms: 0,
      unavailableRooms: 0
    },
    venues: [],
    periods: []
  });

  // Modal State
  const [selectedVenue, setSelectedVenue] = useState(null);
  const [venueModalOpen, setVenueModalOpen] = useState(false);

  // Fetch Room Availability Report
  const fetchAvailability = useCallback(async () => {
    try {
      setLoading(true);
      const params = { day: selectedDay };
      if (selectedPeriod) params.periodId = selectedPeriod;
      if (venueTypeFilter !== 'ALL') params.venueType = venueTypeFilter;
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (search.trim()) params.search = search.trim();

      const res = await deanApi.getRoomAvailability(params);
      if (res.success && res.data) {
        setAvailabilityData(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch room availability:', err);
      showToast('Failed to load room availability report.', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedDay, selectedPeriod, venueTypeFilter, statusFilter, search, showToast]);

  useEffect(() => {
    fetchAvailability();
  }, [fetchAvailability]);

  // Real-time Event Listener
  useRealtimeEvents(fetchAvailability, {
    endpoint: '/api/v1/dean/events',
    onReconnect: fetchAvailability
  });

  const handleOpenVenueModal = (venue) => {
    setSelectedVenue(venue);
    setVenueModalOpen(true);
  };

  const handleCloseVenueModal = () => {
    setVenueModalOpen(false);
    setSelectedVenue(null);
  };

  const summary = availabilityData.summary || {};
  const venues = availabilityData.venues || [];
  const periods = availabilityData.periods || [];

  return (
    <div className="dp-room-availability-page">
      {/* Header */}
      <div className="dp-workload-header">
        <div>
          <h1 className="dp-page-title">Room Availability & Venues</h1>
          <p className="dp-page-subtitle">
            Enterprise venue management, accurate occupancy tracking, free slot schedules, and maintenance status
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="dp-btn-secondary"
            onClick={fetchAvailability}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Top 4 Summary Cards */}
      <div className="dp-metrics-row">
        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#eff6ff', color: '#1e40af' }}>
            <DoorOpen size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Total Department Venues</span>
            <span className="dp-stat-value">{summary.totalRooms || 0}</span>
            <span className="dp-stat-hint">Classrooms, Labs & Auditoriums</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#f0fdf4', color: '#16a34a' }}>
            <CheckCircle2 size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Available Rooms</span>
            <span className="dp-stat-value" style={{ color: '#16a34a' }}>
              {summary.availableRooms || 0}
            </span>
            <span className="dp-stat-hint">Active with no conflicting class</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#fffbeb', color: '#b45309' }}>
            <Clock size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Occupied Rooms</span>
            <span className="dp-stat-value" style={{ color: '#b45309' }}>
              {summary.occupiedRooms || 0}
            </span>
            <span className="dp-stat-hint">Classes currently allocated</span>
          </div>
        </div>

        <div className="dp-stat-card">
          <div className="dp-stat-icon-wrapper" style={{ background: '#fef2f2', color: '#dc2626' }}>
            <XCircle size={22} />
          </div>
          <div className="dp-stat-body">
            <span className="dp-stat-label">Unavailable Rooms</span>
            <span className="dp-stat-value" style={{ color: '#dc2626' }}>
              {summary.unavailableRooms || 0}
            </span>
            <span className="dp-stat-hint">Disabled or under maintenance</span>
          </div>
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

      {/* Filters Toolbar */}
      <div className="dp-filter-card">
        <div className="dp-filter-grid">
          {/* Search */}
          <div className="dp-search-field">
            <Search size={16} className="dp-field-icon" />
            <input
              type="text"
              placeholder="Search room number, venue, subject, faculty..."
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

          {/* Period Filter */}
          <select
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="dp-select"
          >
            <option value="">All Periods (Day Schedule)</option>
            {periods.map((p) => (
              <option key={p._id} value={p._id}>
                {p.periodNumber} ({p.startTime} - {p.endTime})
              </option>
            ))}
          </select>

          {/* Venue Type Filter */}
          <select
            value={venueTypeFilter}
            onChange={(e) => setVenueTypeFilter(e.target.value)}
            className="dp-select"
          >
            <option value="ALL">All Venue Types</option>
            <option value="Classroom">Classrooms</option>
            <option value="Lab">Laboratories</option>
            <option value="Auditorium">Auditoriums</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="dp-select"
          >
            <option value="ALL">All Statuses</option>
            <option value="AVAILABLE">Available</option>
            <option value="OCCUPIED">Occupied</option>
            <option value="UNAVAILABLE">Unavailable (Disabled/Maintenance)</option>
          </select>
        </div>
      </div>

      {/* Venues Table */}
      <div className="dp-table-card">
        <div className="dp-table-header-row">
          <div>
            <h3 className="dp-panel-title">Venue Status & Allocations — {selectedDay}</h3>
            {selectedPeriod && (
              <span style={{ fontSize: '0.85rem', color: 'var(--dp-secondary)' }}>
                Filtering for slot: {periods.find(p => p._id === selectedPeriod)?.periodNumber}
              </span>
            )}
          </div>
          <span className="dp-table-badge">{venues.length} Venues Found</span>
        </div>

        <div className="dp-table-container">
          <table className="dp-table">
            <thead>
              <tr>
                <th>VENUE / ROOM</th>
                <th>TYPE</th>
                <th>CAPACITY</th>
                <th>CURRENT STATUS</th>
                <th>ASSIGNED CLASS</th>
                <th>FREE PERIODS TODAY</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '40px 0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      <RefreshCw size={20} className="animate-spin" style={{ color: 'var(--dp-primary)' }} />
                      <span>Loading venue availability...</span>
                    </div>
                  </td>
                </tr>
              ) : venues.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--dp-secondary)' }}>
                    No venues found matching the criteria.
                  </td>
                </tr>
              ) : (
                venues.map((venue) => {
                  const statusClass = venue.currentStatus?.toLowerCase() || 'available';

                  return (
                    <tr
                      key={venue._id}
                      className="dp-clickable-row"
                      onClick={() => handleOpenVenueModal(venue)}
                    >
                      <td>
                        <div className="dp-room-cell">
                          <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--dp-text)' }}>
                            {venue.roomNumber}
                          </span>
                          <span className="dp-room-name-sub">{venue.name}</span>
                          {venue.floor && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--dp-muted)' }}>
                              Floor: {venue.floor}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`dp-room-type-tag ${venue.venueType?.toLowerCase()}`}>
                          {venue.venueType}
                        </span>
                      </td>
                      <td>
                        <span className="dp-capacity-chip">
                          <Users size={12} />
                          <span>{venue.capacity} seats</span>
                        </span>
                      </td>
                      <td>
                        <span className={`dp-room-status-badge ${statusClass}`}>
                          {venue.currentStatus === 'AVAILABLE' && <CheckCircle2 size={13} />}
                          {venue.currentStatus === 'OCCUPIED' && <Clock size={13} />}
                          {venue.currentStatus === 'UNAVAILABLE' && <XCircle size={13} />}
                          <span>{venue.currentStatus}</span>
                        </span>
                        {venue.reason && (
                          <span style={{ fontSize: '0.72rem', color: '#dc2626', display: 'block', marginTop: '2px' }}>
                            {venue.reason}
                          </span>
                        )}
                      </td>
                      <td>
                        {venue.assignedClass ? (
                          <div className="dp-assigned-class-box">
                            <span style={{ fontWeight: 700, color: 'var(--dp-text)', display: 'block' }}>
                              {venue.assignedClass.subject}
                              {venue.assignedClass.subjectCode && ` (${venue.assignedClass.subjectCode})`}
                            </span>
                            <span style={{ fontSize: '0.8rem', color: 'var(--dp-secondary)' }}>
                              Section: {venue.assignedClass.section} • {venue.assignedClass.faculty}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: '#1e40af', fontWeight: 600, display: 'block' }}>
                              {venue.assignedClass.period} ({venue.assignedClass.time})
                            </span>
                          </div>
                        ) : venue.currentStatus === 'UNAVAILABLE' ? (
                          <span style={{ fontSize: '0.85rem', color: 'var(--dp-muted)', fontStyle: 'italic' }}>
                            Venue Inactive / Maintenance
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.85rem', color: '#16a34a', fontWeight: 600 }}>
                            No class allocated (Free)
                          </span>
                        )}
                      </td>
                      <td>
                        {venue.currentStatus === 'UNAVAILABLE' ? (
                          <span style={{ fontSize: '0.8rem', color: 'var(--dp-muted)' }}>—</span>
                        ) : venue.freePeriods?.length === 0 ? (
                          <span style={{ fontSize: '0.8rem', color: '#b45309', fontWeight: 600 }}>
                            Fully Booked Today
                          </span>
                        ) : (
                          <div className="dp-free-chips-container">
                            {venue.freePeriods.slice(0, 4).map((fp) => (
                              <span key={fp._id} className="dp-free-period-pill" title={`${fp.startTime} - ${fp.endTime}`}>
                                {fp.periodNumber}
                              </span>
                            ))}
                            {venue.freePeriods.length > 4 && (
                              <span className="dp-free-period-more">
                                +{venue.freePeriods.length - 4} more
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="dp-inspect-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenVenueModal(venue);
                          }}
                        >
                          <Eye size={14} />
                          <span>Schedule</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Venue Details & Full Day Schedule Modal */}
      {venueModalOpen && selectedVenue && (
        <div className="dp-modal-overlay" onClick={handleCloseVenueModal}>
          <div
            className="dp-modal-container"
            style={{ maxWidth: '820px' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="dp-modal-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2 className="dp-modal-title">Venue {selectedVenue.roomNumber}</h2>
                  <span className={`dp-room-status-badge ${selectedVenue.currentStatus?.toLowerCase()}`}>
                    {selectedVenue.currentStatus}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '12px', marginTop: '4px', fontSize: '0.85rem', color: 'var(--dp-secondary)' }}>
                  <span>{selectedVenue.name}</span>
                  <span>•</span>
                  <span>{selectedVenue.venueType}</span>
                  <span>•</span>
                  <span>Capacity: {selectedVenue.capacity} seats</span>
                  {selectedVenue.floor && <span>• Floor: {selectedVenue.floor}</span>}
                </div>
              </div>
              <button type="button" className="dp-modal-close" onClick={handleCloseVenueModal}>
                <X size={20} />
              </button>
            </div>

            {/* Body */}
            <div className="dp-modal-body">
              {/* If Unavailable */}
              {selectedVenue.currentStatus === 'UNAVAILABLE' && (
                <div className="dp-alert-box-unavailable">
                  <AlertTriangle size={20} style={{ color: '#dc2626', flexShrink: 0 }} />
                  <div>
                    <strong style={{ color: '#dc2626' }}>Venue Unavailable</strong>
                    <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: '#7f1d1d' }}>
                      This venue is currently marked as {selectedVenue.rawStatus || 'INACTIVE'} in Master Data ({selectedVenue.reason || 'Not available for classes'}). It cannot be scheduled or double-booked.
                    </p>
                  </div>
                </div>
              )}

              {/* If Occupied Current Session Details */}
              {selectedVenue.assignedClass && (
                <div className="dp-occupied-session-highlight">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <span className="dp-highlight-tag">CURRENTLY SCHEDULED / ACTIVE</span>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '6px 0 2px 0', color: 'var(--dp-text)' }}>
                        {selectedVenue.assignedClass.subject}
                        {selectedVenue.assignedClass.subjectCode && ` (${selectedVenue.assignedClass.subjectCode})`}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--dp-secondary)' }}>
                        Section: <strong>{selectedVenue.assignedClass.section}</strong> • Instructor: <strong>{selectedVenue.assignedClass.faculty}</strong>
                      </p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span className="dp-period-badge" style={{ fontSize: '0.9rem', padding: '4px 10px' }}>
                        {selectedVenue.assignedClass.period}
                      </span>
                      <span style={{ display: 'block', fontSize: '0.8rem', fontFamily: 'monospace', color: 'var(--dp-secondary)', marginTop: '4px' }}>
                        {selectedVenue.assignedClass.time}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Free Periods on this day */}
              {selectedVenue.currentStatus !== 'UNAVAILABLE' && (
                <div style={{ marginBottom: '20px' }}>
                  <h4 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--dp-text)' }}>
                    Free Periods on {selectedDay} ({selectedVenue.freePeriods?.length || 0} slots available)
                  </h4>
                  {selectedVenue.freePeriods?.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: '#b45309' }}>
                      All periods are currently allocated for classes on {selectedDay}.
                    </p>
                  ) : (
                    <div className="dp-free-slots-grid">
                      {selectedVenue.freePeriods.map((fp) => (
                        <div key={fp._id} className="dp-free-slot-card">
                          <span className="dp-free-slot-number">{fp.periodNumber}</span>
                          <span className="dp-free-slot-time">{fp.startTime} - {fp.endTime}</span>
                          <span className="dp-free-slot-avail">AVAILABLE</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Full Day Schedule */}
              <div>
                <h4 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--dp-text)' }}>
                  Complete Daily Timetable Schedule ({selectedVenue.daySchedule?.length || 0} classes on {selectedDay})
                </h4>
                <div className="dp-table-container">
                  <table className="dp-table">
                    <thead>
                      <tr>
                        <th>PERIOD</th>
                        <th>TIME</th>
                        <th>SUBJECT</th>
                        <th>SECTION</th>
                        <th>FACULTY</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedVenue.daySchedule?.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: '20px 0', color: 'var(--dp-secondary)' }}>
                            No classes scheduled in this venue on {selectedDay}.
                          </td>
                        </tr>
                      ) : (
                        selectedVenue.daySchedule.map((item, idx) => (
                          <tr key={item.entryId || idx}>
                            <td>
                              <span className="dp-period-badge">{item.period}</span>
                            </td>
                            <td>
                              <span style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--dp-secondary)' }}>
                                {item.time}
                              </span>
                            </td>
                            <td>
                              <span style={{ fontWeight: 600 }}>{item.subject}</span>
                              {item.subjectCode && (
                                <span className="dp-code-chip" style={{ marginLeft: '6px' }}>
                                  {item.subjectCode}
                                </span>
                              )}
                            </td>
                            <td>
                              <span>{item.section}</span>
                            </td>
                            <td>
                              <span style={{ fontWeight: 500 }}>{item.faculty}</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="dp-modal-footer">
              <button type="button" className="dp-btn-secondary" onClick={handleCloseVenueModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeanRoomAvailabilityPage;
