import { useState, useEffect } from 'react';
import { TopBar } from './components/TopBar';
import { ArbiterBanner } from './components/ArbiterBanner';
import { Sidebar } from './components/Sidebar';
import { TaskDetail } from './views/TaskDetail';
import { AgentView } from './views/AgentView';
import { Timeline } from './views/Timeline';
import { SkillsView } from './views/SkillsView';
import { EvolutionView } from './views/EvolutionView';
import { DiffViewer } from './views/DiffViewer';
import { TaskGraphView } from './views/TaskGraphView';
import { MemoryBrowser } from './views/MemoryBrowser';
import { connectSSE } from './stores/events';

type Tab = 'timeline' | 'agents' | 'skills' | 'evolutions' | 'diff' | 'graph' | 'memory';

function App() {
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('timeline');

  useEffect(() => {
    connectSSE();
  }, []);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'timeline', label: 'Timeline' },
    { id: 'agents', label: 'Agents' },
    { id: 'graph', label: 'Graph' },
    { id: 'diff', label: 'Diff' },
    { id: 'memory', label: 'Memory' },
    { id: 'skills', label: 'Skills' },
    { id: 'evolutions', label: 'Evolutions' },
  ];

  return (
    <div className="h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <TopBar />
      <ArbiterBanner onSelectTask={setSelectedTask} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar selectedTask={selectedTask} onSelectTask={setSelectedTask} />

        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Tab bar */}
          <div className="flex border-b border-zinc-700 bg-zinc-900">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 text-sm transition-colors ${
                  activeTab === tab.id
                    ? 'text-zinc-100 border-b-2 border-emerald-500'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Content area */}
          <div className="flex flex-1 overflow-hidden min-h-0">
            <div className={`flex-1 ${activeTab === 'diff' ? 'flex flex-col min-h-0' : 'overflow-y-auto'}`}>
              {activeTab === 'timeline' && <Timeline taskId={selectedTask} />}
              {activeTab === 'agents' && <AgentView taskId={selectedTask} />}
              {activeTab === 'graph' && <TaskGraphView taskId={selectedTask} />}
              {activeTab === 'diff' && <DiffViewer taskId={selectedTask} />}
              {activeTab === 'memory' && <MemoryBrowser taskId={selectedTask} />}
              {activeTab === 'skills' && <SkillsView />}
              {activeTab === 'evolutions' && <EvolutionView />}
            </div>

            {/* Right panel: task detail */}
            {selectedTask && (
              <div className="w-96 border-l border-zinc-700 overflow-y-auto">
                <div className="flex justify-between items-center p-3 border-b border-zinc-700">
                  <span className="text-xs font-semibold text-zinc-400 uppercase">Task Detail</span>
                  <button
                    onClick={() => setSelectedTask(null)}
                    className="text-zinc-500 hover:text-zinc-300 text-sm"
                  >
                    &times;
                  </button>
                </div>
                <TaskDetail taskId={selectedTask} />
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
