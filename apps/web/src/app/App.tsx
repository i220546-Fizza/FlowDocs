import { SystemStatus } from './SystemStatus';

export function App() {
  return (
    <div className="min-h-screen">
      <header className="bg-sidebar px-6 py-4 text-on-sidebar">
        <h1 className="text-xl font-semibold">FlowDocs</h1>
        <p className="text-sm opacity-80">Automate. Organize. Grow.</p>
      </header>
      <main className="flex justify-center p-6">
        <SystemStatus />
      </main>
    </div>
  );
}
