/**
 * Registro dei pannelli (le schede in alto).
 *
 * Quali sono accesi lo decide features.json, nella cartella principale del progetto:
 * lo stesso file lo legge il processo di sistema (electron/features/index.cjs), che carica
 * solo i comandi dei pannelli accesi. Un nome assente da features.json vale "acceso".
 *
 * Spegnere un pannello: metti false in features.json e rifai la build.
 * Toglierlo del tutto: spegnilo, poi cancella la sua voce qui sotto, i suoi componenti
 * e il suo modulo in electron/features/.
 *
 * Campi:
 *   title      nome della scheda
 *   subtitle   riga sotto il titolo (null = barra di spazio del disco scelto)
 *   usesDisk   mostra la colonna a sinistra con disco e cartelle escluse
 *   keepAlive  resta montato quando cambi scheda (non perde il lavoro in corso)
 *   load       il componente, caricato solo quando serve
 */
import { lazy } from 'react';
import flags from '../../features.json';

const ALL = [
  {
    id: 'pulizia',
    title: 'Pulizia',
    subtitle: null,
    usesDisk: true,
    keepAlive: true,
    load: lazy(() => import('./Pulizia.jsx')),
  },
  {
    id: 'riorganizza',
    title: 'Riorganizza',
    subtitle: null,
    usesDisk: true,
    keepAlive: false,
    load: lazy(() => import('./Riorganizza.jsx')),
  },
  {
    id: 'cronologia',
    title: 'Cronologia',
    subtitle: 'Ogni spostamento registrato, per poter tornare indietro.',
    usesDisk: false,
    keepAlive: false,
    load: lazy(() => import('./Cronologia.jsx')),
  },
  {
    id: 'trasferimento',
    title: 'Trasferimento',
    subtitle: 'Copia i progetti da un disco all’altro, ognuno al suo posto.',
    usesDisk: false,
    keepAlive: true,
    load: lazy(() => import('./Trasferimento.jsx')),
  },
  {
    id: 'lockup',
    title: 'Lockup',
    subtitle: 'Logo, scritta e bollini in PNG trasparenti, dentro le safe area dei social.',
    usesDisk: false,
    keepAlive: true,
    load: lazy(() => import('../components/LockupView.jsx')),
  },
];

export const isEnabled = (id) => flags[id] !== false;
export const PANELS = ALL.filter((p) => isEnabled(p.id));
