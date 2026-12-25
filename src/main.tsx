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
    rootElement.textContent = '';
    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;background:#FAF6F0;color:#11141B;text-align:center;';
    const card = document.createElement('div');
    card.style.cssText =
      'max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;';
    const heading = document.createElement('h2');
    heading.style.cssText = 'margin:0 0 8px;font-size:18px;';
    heading.textContent = 'हमर सुरता लोड नहीं हो सका';
    const desc = document.createElement('p');
    desc.style.cssText = 'margin:0 0 16px;font-size:14px;color:#475569;';
    desc.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'पेज रीफ्रेश करें';
    btn.style.cssText =
      'padding:10px 18px;border:0;border-radius:10px;background:#D95D24;color:#fff;cursor:pointer;';
    btn.addEventListener('click', () => window.location.reload());
    card.appendChild(heading);
    card.appendChild(desc);
    card.appendChild(btn);
    wrapper.appendChild(card);
    rootElement.appendChild(wrapper);
  }
}

void bootstrap();
