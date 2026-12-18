import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import StageEmbedApp from './components/StageEmbedApp';
import './styles.css';

const isStageEmbed =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('embed') === 'stage';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isStageEmbed ? <StageEmbedApp /> : <App />}
  </React.StrictMode>
);
