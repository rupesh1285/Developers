import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'

// After a deploy, an open tab may ask for a page file that no longer exists: reload once to get the new one
window.addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem('finalist_reloaded_at')) < 30000) return;
  sessionStorage.setItem('finalist_reloaded_at', Date.now());
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)