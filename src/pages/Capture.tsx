import React from 'react';
import { Activities } from './Activities';
import { Symptoms } from './Symptoms';

/** „Erfassen“: Aktivitäten und Symptome auf einer Seite (vorher zwei Reiter). */
export function Capture({ tab, setTab }: { tab: 'aktivitaeten' | 'symptome'; setTab: (t: 'aktivitaeten' | 'symptome') => void }) {
  return (
    <div className="page">
      <div className="seg">
        <button className={tab === 'aktivitaeten' ? 'on' : ''} onClick={() => setTab('aktivitaeten')}>Aktivitäten & Essen</button>
        <button className={tab === 'symptome' ? 'on' : ''} onClick={() => setTab('symptome')}>Symptome & Crashs</button>
      </div>
      {tab === 'aktivitaeten' ? <Activities /> : <Symptoms />}
    </div>
  );
}
