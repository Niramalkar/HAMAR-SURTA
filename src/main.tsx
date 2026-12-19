import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ensureStaticHostBridgeIfNeeded } from './services/staticHostBridge';
import './index.css';

function hydrateInitialTheme() {
  try {
    const saved = window.localStorage.getItem('hamar_surta_theme');
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch {
    // Ignore storage access errors in sandboxed/private browsers
  }
}

function getOrCreateRootElement(): HTMLElement {
  const existing = document.getElementById('root');
  if (existing) {
    return existing;
  }
  const fallbackRoot = document.createElement('div');
  fallbackRoot.id = 'root';
  document.body.appendChild(fallbackRoot);
  return fallbackRoot;
}

async function bootstrap() {
  (window as Window & { __HAMAR_SURTA_MOUNTED__?: boolean }).__HAMAR_SURTA_MOUNTED__ = true;
  hydrateInitialTheme();

  try {
    await ensureStaticHostBridgeIfNeeded();
  } catch {
    // Continue mounting even if environment probe encounters an error
  }

  const rootElement = getOrCreateRootElement();
  try {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StrictMode>
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'ऐप शुरू करने में त्रुटि हुई।';
    rootElement.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;background:#FAF6F0;color:#11141B;text-align:center;">' +
      '<div style="max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;">' +
      '<h2 style="margin:0 0 8px;font-size:18px;">हमर सुरता लोड नहीं हो सका</h2>' +
      `<p style="margin:0 0 16px;font-size:14px;color:#475569;">${message.replace(/[<>&"]/g, '')}</p>` +
      '<button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:10px;background:#D95D24;color:#fff;cursor:pointer;">पेज रीफ्रेश करें</button>' +
      '</div></div>';
  }
}

void bootstrap();
