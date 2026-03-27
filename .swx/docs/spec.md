# SwarmX Specification

## Product Overview

**Name**: SwarmX  
**Type**: Multi-agent software development orchestration system  
**Core Functionality**: Coordinate specialized AI agents to collaborate on software development tasks with built-in quality assurance, skill evolution, and memory consolidation  
**Target Users**: Software development teams, AI-assisted coding environments

## Functionality Specification

### Core Features

#### 1. Agent Orchestration
- Centralized task coordination via Conductor agent
- Specialized execution agents: Backend, Frontend, DevOps, Data, Security
- Pool-based agent assignment (Orchestration, Execution, Assurance)
- Dynamic agent pool management

#### 2. Task Management
- Hierarchical task structure with parent/child relationships
- Priority levels: Critical, High, Normal, Low
- Task states: Pending, Assigned, InProgress, AwaitingReview, ReviewPassed, ReviewFailed, Completed, Blocked, Cancelled
- Epic grouping for related tasks

#### 3. Inter-Agent Communication
- Typed message protocol with semantic message kinds
- Message routing via StreamFanOut
- Async message handling with tokio

#### 4. Skill System
- Event-triggered skill invocation
- Built-in skills for verification, testing, dependency management
- Skill evolution based on usage patterns
- JSON-based skill scripts and prompts

#### 5. Quality Assurance
- File ownership enforcement per agent
- Code review workflow
- Arbiter approval for high-risk changes
- Safety tiers for evolution: AutoApply, ProposeTest, ArbiterApproval

#### 6. Intelligence & Evolution
- Episode logging for task completions
- Evolution proposals for skill improvement
- Pre/post scoring to measure effectiveness
- Pattern library for reusable solutions

#### 7. Memory System
- Long-term episode storage
- Context tags for categorization
- Library entry promotion workflow

### User Interactions

1. **Submit Task**: User provides task description → Conductor creates Task
2. **Agent Assignment**: Conductor assigns to appropriate execution agent
3. **Execution**: Agent generates code/changes
4. **Verification**: Skill triggers verify changes
5. **Review**: Assurance agents review output
6. **Completion**: Task marked complete with episode logged

### Data Handling

- **Identifiers**: ULID-based for time-ordered uniqueness
- **Serialization**: JSON with snake_case naming
- **Storage**: RwLock-based in-memory store with persistence
- **Validation**: Schema validation for all inputs

### Edge Cases

- Agent failure: Task returns to queue with retry
- Ownership violation: Reject write, report violation
- Evolution failure: Rollback to previous state
- Message delivery failure: Retry with exponential backoff

## Acceptance Criteria

### Agent System
- [ ] Conductor can create and assign tasks
- [ ] Execution agents receive and process tasks
- [ ] Agent pool assignment respects pool boundaries
- [ ] AgentId serialization/deserialization works correctly

### Task Management
- [ ] Tasks can be created with priority and parent relationships
- [ ] Task state transitions follow valid paths
- [ ] Epic grouping organizes related tasks

### Communication
- [ ] Messages are routed to correct recipients
- [ ] Message serialization preserves all fields
- [ ] Async message handling doesn't block orchestration

### Skills
- [ ] Skill triggers fire on correct events
- [ ] Skill scripts execute and return results
- [ ] Skill evolution updates skill definitions

### Quality Assurance
- [ ] File ownership is enforced
- [ ] Review workflow completes successfully
- [ ] Safety tiers prevent unsafe auto-apply

### Evolution
- [ ] Episodes are logged for completed tasks
- [ ] Evolution proposals are generated
- [ ] Score tracking measures effectiveness
