import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { PageMessage, Spinner } from './components/ui';
import { Catalog } from './pages/Catalog';
import { History } from './pages/History';
import { Login } from './pages/Login';
import { Start } from './pages/Start';

// The workspace and review pull in Excalidraw and CodeMirror, so they load on demand.
const Workspace = lazy(() => import('./pages/Workspace'));
const Review = lazy(() => import('./pages/Review'));

export function App() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center text-muted">
          <Spinner />
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<Catalog />} />
        <Route path="/p/:round/:id" element={<Start />} />
        <Route path="/a/:id" element={<Workspace />} />
        <Route path="/a/:id/review" element={<Review />} />
        <Route path="/history" element={<History />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<PageMessage title="Nothing here">That page doesn't exist.</PageMessage>} />
      </Routes>
    </Suspense>
  );
}
