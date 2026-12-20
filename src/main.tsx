import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './token-usage.css';
import './operations.css';
import './quota-gauges.css';
import './device-accessibility.css';
import './phone-reading.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
