import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './app';
// fluentkit CSS must load before globals.css so Tailwind utilities win on layout
// while fk's class-based tokens/base stay intact. fonts.css → styles.css → globals.css.
import '@tuwibu/fluentkit-react/fonts.css';
import '@tuwibu/fluentkit-react/styles.css';
import 'flag-icons/css/flag-icons.min.css';
import '@/styles/globals.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
