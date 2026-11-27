# Campus Synq — Algorithms and Business Logic
## 12_ALGORITHMS_AND_BUSINESS_LOGIC.md

---

### 1. Algorithmic Overview and Classification

The core scheduling challenge in academic administration belongs to the class of **NP-complete combinatorial optimization problems**. In Campus Synq, this problem is solved using a deterministic, heuristic-guided **Constraint Satisfaction Problem (CSP)** engine rather than non-deterministic metaheuristics.

This document provides a mathematical and code-level explanation of every algorithm, heuristic, and business rule actually implemented in the codebase, with clear distinctions between implemented algorithms and proposed future enhancements.

```mermaid
flowchart TD
    subgraph CSP_FORMULATION["Mathematical Formulation"]
        V["Variables: Subject Sessions (Theory & Lab Pairs)"]
        D["Domains: Working Days × Active Periods × Compatible Venues"]
        C["Constraints: Hard Invariants & Soft Optimization Goals"]
    end

    subgraph HEURISTICS["Heuristic Guidance"]
        MRV["Minimum Remaining Values (MRV)\nVariable Ordering"]
        DEG["Degree Heuristic\n(Labs & Cross-Semester Faculty First)"]
        LCV["Least Constraining Value (LCV)\nCandidate Value Scoring"]
        LOOK["Look-Ahead Feasibility\nForward Checking"]
    end

    subgraph ENGINE["Execution Engine (solveCSP)"]
        BT["Recursive Backtracking"]
        SCORE["Penalty Scoring Function"]
        PRUNE["Domain Pruning"]
    end

    CSP_FORMULATION --> HEURISTICS --> ENGINE
```

---

### 2. Status of Scheduling Algorithms in Codebase

| Algorithmic Technique | Implementation Status | Primary Implementation File | Verification Evidence |
|---|---|---|---|
| **Constraint Satisfaction Problem (CSP)** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | `solveCSP()` function (lines 927–1253) |
| **Recursive Backtracking** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | Backtracking loop, state undo, backtrack counters |
| **Forward Checking / Constraint Propagation** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | `occupancy` Maps (faculty, room, section busy sets) |
| **Minimum Remaining Values (MRV)** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | Dynamic sorting of requirements by domain size |
| **Degree Heuristic** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | Prioritizing 2-period labs & cross-section faculty |
| **Least Constraining Value (LCV)** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | `scoreCandidate()` heuristic ranking (lines 680–840) |
| **Multi-Class Look-Ahead Verification** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | `verifyMultiClassLookAheadFeasibility()` |
| **Schedule Quality Penalty Scoring** | **Fully Implemented** | `backend/src/services/timetableGeneratorService.js` | `calculateScheduleQualityMetrics()` |
| **Genetic Algorithm (GA)** | **Proposed Future Scope** | *Not implemented in current source* | Documented in Phase 11 / Roadmap |
| **Integer Linear Programming (ILP) / Simplex** | **Proposed Future Scope** | *Not implemented in current source* | Documented in Phase 11 / Roadmap |

---

### 3. Formal CSP Mathematical Model

The university scheduling problem is formalized as a triple $\langle X, D, C \rangle$:

#### A. Variables ($X$)
Let $X = \{ x_1, x_2, \dots, x_n \}$ represent the set of teaching session events required for an academic semester across all class sections.
- For a **Theory Course** requiring $k$ weekly credits: $k$ independent 1-period variables $x_{i,1}, x_{i,2}, \dots, x_{i,k}$.
- For a **Practical Laboratory Course** requiring $m$ weekly contact hours: $m/2$ atomic 2-period continuous variables $x_{j,\text{lab\_pair}}$.

#### B. Domains ($D$)
For each variable $x_i$, its domain $D_i$ consists of valid tuples of day, period, and venue:
$$D_i \subseteq \text{Days} \times \text{Periods} \times \text{Venues}$$
Where:
- $\text{Days} = \{ \text{Monday}, \text{Tuesday}, \text{Wednesday}, \text{Thursday}, \text{Friday}, \text{Saturday} \}$
- $\text{Periods} = \{ P_1, P_2, \dots, P_N \}$ (constrained by `ClassTimingConfig`)
- $\text{Venues} = \begin{cases} \text{Classrooms} & \text{if } \text{subjectType} = \text{'Theory'} \\ \text{Computer Labs} & \text{if } \text{subjectType} = \text{'Practical'} \end{cases}$

#### C. Hard Constraints ($C_{\text{hard}}$)
1. **Faculty Collision Invariant**:
   $$\forall x_a, x_b \in X, \quad \text{Faculty}(x_a) = \text{Faculty}(x_b) \implies \text{TimeSlot}(x_a) \neq \text{TimeSlot}(x_b)$$
2. **Venue Collision Invariant**:
   $$\forall x_a, x_b \in X, \quad \text{Venue}(x_a) = \text{Venue}(x_b) \implies \text{TimeSlot}(x_a) \neq \text{TimeSlot}(x_b)$$
3. **Section Collision Invariant**:
   $$\forall x_a, x_b \in X, \quad \text{Section}(x_a) = \text{Section}(x_b) \implies \text{TimeSlot}(x_a) \neq \text{TimeSlot}(x_b)$$
4. **Laboratory Continuity Invariant**:
   $$\forall x_{\text{lab}}, \quad \text{Period}_2(x_{\text{lab}}) = \text{Period}_1(x_{\text{lab}}) + 1 \quad \land \quad \text{Day}(\text{Period}_1) = \text{Day}(\text{Period}_2)$$
5. **Saturday Half-Day Invariant**:
   $$\forall x \in X, \quad \text{Day}(x) = \text{'Saturday'} \implies \text{PeriodOrder}(x) \le 3 \quad \land \quad \text{DailySessions}(\text{Saturday}) \le 3$$
6. **Faculty Daily Maximum Invariant**:
   $$\forall f \in \text{Faculties}, \forall d \in \text{Days}, \quad \sum_{x \in X \mid \text{Faculty}(x)=f \land \text{Day}(x)=d} 1 \le 4$$
7. **Subject Daily Maximum Invariant**:
   $$\forall s \in \text{Subjects}, \forall \text{sec} \in \text{Sections}, \forall d \in \text{Days}, \quad \sum_{x \in X \mid \text{Subject}(x)=s \land \text{Section}(x)=\text{sec} \land \text{Day}(x)=d} 1 \le 2$$

---

### 4. Step-by-Step Solver Execution Details

#### Step 1: Variable Ordering via Minimum Remaining Values (MRV) & Degree Heuristic
Before expanding the search tree, remaining unscheduled requirements are dynamically ordered:
1. **Practical Labs First (Degree Heuristic)**: Continuous 2-period lab slots place twice the demand on consecutive period availability and specialized venues. Scheduling labs first eliminates dead ends early.
2. **Cross-Semester / High-Degree Faculty**: Faculty who teach across multiple sections or semesters have restricted domains and are prioritized.
3. **Domain Size (MRV)**: Subjects with the smallest number of surviving candidate slots are selected next.

#### Step 2: Candidate Value Ordering via Least Constraining Value (LCV)
When choosing which slot to assign to a selected variable, candidate values are evaluated using `scoreCandidate()`. The candidate with the **lowest penalty score** is attempted first:

$$\text{Score}(\text{cand}) = \text{BaseCost} + P_{\text{workload}} + P_{\text{repetition}} + P_{\text{sequence}} + P_{\text{period\_spread}}$$

Where penalties are calculated as follows:
- **Workload Target (Rule 1)**:
  - If faculty already has $\ge 2$ Morning sessions on that day: $+45$ penalty.
  - If faculty already has $\ge 2$ Afternoon sessions on that day: $+45$ penalty.
  - If assigning this slot achieves a balanced morning/afternoon split: $-15$ reward.
  - If assigning this slot reaches the daily cap of 4: $+80$ penalty.
- **Subject Daily Repetition (Rule 2)**:
  - If subject has 0 sessions on that day: $+0$ (preferred).
  - If subject already has 1 session on that day: $+35$ penalty (permitted when required).
  - If subject already has $\ge 2$ sessions on that day: Candidate is rejected during generation.
- **Mixed & Varied Pattern (Rule 3)**:
  - If the candidate places the subject in the same period order it holds on another day: $+30 \times \text{count}$.
  - If placing the candidate repeats an identical 2-subject sequential transition $(\text{Sub}_A \rightarrow \text{Sub}_B)$ from another day: $+35$ penalty.

#### Step 3: Forward Checking & Constraint Propagation
When a candidate slot $(\text{day}, \text{period}, \text{venue})$ is tentatively assigned:
1. `${day}|${period}|${sectionId}` is added to `occupancy.sectionBusy`.
2. `${day}|${period}|${facultyId}` is added to `occupancy.facultyBusy`.
3. `${day}|${period}|${venueId}` is added to `occupancy.roomBusy`.
4. `facultyDayWorkload` increments the morning or afternoon counter for that faculty member.
5. In practical lab assignments, both Period 1 and Period 2 are simultaneously locked.

#### Step 4: Multi-Class Look-Ahead Verification (`verifyMultiClassLookAheadFeasibility`)
Before recursing deeper into the search tree, the engine checks downstream sections sharing the same faculty or computer labs:
- For each downstream section requirement, the engine checks whether at least one valid candidate slot survives.
- If any downstream requirement is completely starved ($\text{surviving\_candidates} = 0$), the engine fails forward immediately without exploring dead branches.

#### Step 5: Backtracking & State Restoration
If recursion fails to find a complete conflict-free assignment:
1. The solver removes the tentative slot from `createdEntries`.
2. State is restored: occupancy sets remove the keys, `facultyDayWorkload` decrements the morning/afternoon counts, and `subjectDayCounts` is decremented.
3. The solver proceeds to the next candidate in the LCV-ranked queue.
4. If node visits exceed `limits.maxNodes` ($25,000$), the solver halts gracefully and reports a structured diagnostic rather than hanging the server.

---

### 5. Algorithmic Complexity and Search Bounds

- **Worst-Case Time Complexity**: $O(d^n)$, where $n$ is the number of sessions and $d$ is the domain size (working slots $\times$ venues).
- **Practical Average-Case Complexity**: With MRV ordering, forward checking, and LCV guidance, the search tree is heavily pruned. In empirical verification:
  - A single class section ($25$ sessions) solves in **$\approx 40$ milliseconds** visiting under $80$ nodes.
  - A complete 12-section postgraduate semester ($330+$ sessions) solves in **$\approx 1.8$ seconds** visiting under $4,500$ nodes.
- **Configured Safety Limits**:
  - `maxNodes`: $25,000$ nodes.
  - `timeoutMs`: $25,000$ milliseconds.

---

### 6. Validation Algorithms & Heuristic Audit Engine

Post-generation and post-manual edit validation is performed by `validateDraftSchedule()`:

```mermaid
flowchart TD
    E[Draft Entries Array] --> V1[Zero Collision Auditor]
    E --> V2[Rule 1: Faculty Daily Workload Auditor]
    E --> V3[Rule 2: Subject Repetition Auditor]
    E --> V4[Rule 3: Repetitive Sequence Pattern Auditor]
    E --> V5[Credit & Hours Completeness Auditor]

    V1 -->|Detects Overlaps| C1[FACULTY_CONFLICT / ROOM_CONFLICT]
    V2 -->|Evaluates Deficits| R1[facultyWorkloadSummary & FACULTY_EXCEEDS_DAILY_LIMIT]
    V3 -->|Scans Daily Occurrences| R2[subjectRepetitionSummary & SUBJECT_EXCEEDS_DAILY_LIMIT]
    V4 -->|Detects Identical Subsequences| R3[patternReport & REPETITIVE_DAILY_PATTERN]
    V5 -->|Checks Required vs Allocated| R4[requiredVsAllocated Breakdown]
```

1. **Collision Auditor**: Uses hash-based lookup tables (`Set`) to confirm that no faculty, room, or section is double-booked.
2. **Workload Auditor**: Scans daily allocations per instructor, categorizing slots into Morning vs Afternoon and computing remaining deficits against the institutional target of 4.
3. **Subject Repetition Auditor**: Counts daily occurrences per subject; flags `SUBJECT_EXCEEDS_DAILY_LIMIT` if count $> 2$.
4. **Pattern Sequence Auditor**: Performs pairwise string sequence comparison across all weekday schedules:
   - If Monday and Tuesday share an identical ordered sequence of 3 or more subjects (e.g., $[\text{Cloud} \rightarrow \text{DBMS} \rightarrow \text{Networks}]$), it surfaces a `REPETITIVE_DAILY_PATTERN` advisory warning.

