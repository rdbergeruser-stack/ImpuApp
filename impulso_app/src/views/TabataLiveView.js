// Tabata Live Execution View - High precision sports timer

import { storage } from '../store/storage.js';
import { formatTime } from '../utils/formatters.js';
import { audio } from '../audio/audioService.js';
import { hapticTap, hapticCountdown, hapticPhaseChange } from '../utils/haptics.js';
import { requestWakeLock, releaseWakeLock } from '../utils/wakeLock.js';
import { showConfirmModal, showAlertModal } from '../utils/modal.js';

export function renderTabataLive(container, navigate, params = {}) {
  const config = params.config || storage.getTabataPresets()[0];
  const settings = storage.getSettings();

  const steps = [];

  // Parse exercises if comma-separated, slash-separated or array
  const exerciseList = config.exercises && Array.isArray(config.exercises) && config.exercises.length > 0
    ? config.exercises
    : (config.workName && (config.workName.includes(',') || config.workName.includes('/')))
      ? config.workName.split(/[,/]/).map(s => s.trim()).filter(Boolean)
      : null;

  if (config.prep > 0) {
    const firstEx = exerciseList ? exerciseList[0] : (config.workName || 'INTERVALO');
    steps.push({ type: 'prep', name: 'PREPARACIÓN', exerciseName: firstEx, duration: config.prep, cycle: 0, set: 1 });
  }

  // Entrada en calor: una sola vez al inicio (después de preparación, antes de los ciclos del Tabata)
  if (config.warmupEnabled && config.warmupMinutes > 0) {
    steps.push({
      type: 'warmup',
      name: 'ENTRADA EN CALOR',
      duration: Math.round(config.warmupMinutes * 60),
      cycle: 0,
      set: 1
    });
  }

  for (let s = 1; s <= config.sets; s++) {
    for (let c = 1; c <= config.cycles; c++) {
      const exName = exerciseList ? exerciseList[(c - 1) % exerciseList.length] : (config.workName || 'INTERVALO DE TRABAJO');
      steps.push({
        type: 'work',
        name: exName,
        duration: config.work,
        cycle: c,
        set: s
      });
      if (c < config.cycles || (c === config.cycles && s < config.sets && config.restBetweenSets > 0)) {
        if (c === config.cycles && s < config.sets && config.restBetweenSets > 0) {
          steps.push({
            type: 'restBetween',
            name: 'DESCANSO ENTRE SERIES',
            duration: config.restBetweenSets,
            cycle: c,
            set: s
          });
        } else {
          steps.push({
            type: 'rest',
            name: config.restName || 'DESCANSO ACTIVO',
            duration: config.rest,
            cycle: c,
            set: s
          });
        }
      }
    }
  }

  // No añadir enfriamiento final si el Tabata es parte de una rutina de gimnasio
  if (!params.gymReturn && config.cooldown > 0) {
    steps.push({
      type: 'cooldown',
      name: 'ENFRIAMIENTO FINAL',
      duration: config.cooldown,
      cycle: config.cycles,
      set: config.sets
    });
  }

  let currentStepIdx = 0;
  let remainingInStep = steps[0].duration;
  let isPaused = false;
  let timerTimeoutId = null;
  let nextExpectedTick = 0;
  let totalWorkoutDuration = steps.reduce((acc, s) => acc + s.duration, 0);

  requestWakeLock();

  setTimeout(() => {
    announceStep(steps[0]);
  }, 400);

  function getRemainingTotal() {
    let rem = remainingInStep;
    for (let i = currentStepIdx + 1; i < steps.length; i++) {
      rem += steps[i].duration;
    }
    return rem;
  }

  function announceStep(step) {
    if (step.type === 'prep') {
      const nextStep = steps[currentStepIdx + 1];
      if (nextStep && nextStep.type === 'warmup') {
        audio.speak('Preparación. Comenzamos con la entrada en calor.');
      } else {
        const firstWork = steps.find(s => s.type === 'work');
        audio.speak('Preparación. Primer ejercicio: ' + (firstWork ? firstWork.name : 'comenzar'));
      }
    } else if (step.type === 'warmup') {
      const mins = Math.round(step.duration / 60);
      audio.playGo();
      audio.speak(`Entrada en calor. ${mins} ${mins === 1 ? 'minuto' : 'minutos'}.`);
      hapticPhaseChange();
    } else if (step.type === 'work') {
      audio.playGo();
      audio.speak(`¡A trabajar! ${step.name}`);
      hapticPhaseChange();
    } else if (step.type === 'rest' || step.type === 'restBetween') {
      audio.playRest();
      const nextWork = steps.slice(currentStepIdx + 1).find(s => s.type === 'work');
      if (nextWork) {
        audio.speak(`Descanso. Siguiente: ${nextWork.name}`);
      } else {
        audio.speak('Descanso. ¡Última ronda completada!');
      }
      hapticPhaseChange();
    } else if (step.type === 'cooldown') {
      audio.speak('Enfriamiento final. Excelente trabajo.');
      hapticPhaseChange();
    }
  }

  function tick() {
    if (isPaused) return;

    remainingInStep--;
    // 1. Sincronización visual inmediata a los 0ms del segundo
    updateUI();

    const currentStep = steps[currentStepIdx];
    const isLongCountdown = currentStep && (currentStep.type === 'restBetween' || currentStep.type === 'warmup');

    if (isLongCountdown) {
      // Entre serie y serie de Tabata o al cierre de la entrada en calor: cuenta regresiva desde los 10 segundos
      if (remainingInStep === 11) {
        audio.prewarm();
      } else if (remainingInStep <= 10 && remainingInStep >= 1) {
        const countdownWords = {
          10: 'Diez',
          9: 'Nueve',
          8: 'Ocho',
          7: 'Siete',
          6: 'Seis',
          5: 'Cinco',
          4: 'Cuatro',
          3: 'Tres',
          2: 'Dos',
          1: 'Uno'
        };
        audio.playCountdown();
        audio.speak(countdownWords[remainingInStep], { rate: 1.25 });
        hapticCountdown();
      }
    } else {
      // Intervalos habituales (trabajo, descansos activos simples, preparación): conteo 3-2-1
      if (remainingInStep === 4) {
        audio.prewarm();
      } else if (remainingInStep === 3) {
        audio.playCountdown();
        audio.speak('Tres', { rate: 1.25 });
        hapticCountdown();
      } else if (remainingInStep === 2) {
        audio.playCountdown();
        audio.speak('Dos', { rate: 1.25 });
        hapticCountdown();
      } else if (remainingInStep === 1) {
        audio.playCountdown();
        audio.speak('Uno', { rate: 1.25 });
        hapticCountdown();
      }
    }

    if (remainingInStep <= 0) {
      if (currentStepIdx < steps.length - 1) {
        currentStepIdx++;
        remainingInStep = steps[currentStepIdx].duration;
        updateUI();
        announceStep(steps[currentStepIdx]);
      } else {
        finishWorkout();
        return;
      }
    }
  }

  function scheduleNextTick() {
    if (isPaused) return;
    const now = Date.now();
    const delay = Math.max(0, nextExpectedTick - now);
    timerTimeoutId = setTimeout(() => {
      if (isPaused) return;
      nextExpectedTick += 1000;
      tick();
      if (!isPaused) {
        scheduleNextTick();
      }
    }, delay);
  }

  function startTimer() {
    if (timerTimeoutId) clearTimeout(timerTimeoutId);
    nextExpectedTick = Date.now() + 1000;
    scheduleNextTick();
  }

  function togglePlayPause() {
    hapticTap();
    isPaused = !isPaused;
    const btn = document.getElementById('btn-play-pause');
    if (btn) {
      if (isPaused) {
        if (timerTimeoutId) clearTimeout(timerTimeoutId);
        btn.innerHTML = `<span class="material-symbols-outlined text-[42px]" style="font-variation-settings: 'FILL' 1;">play_arrow</span>`;
        btn.classList.add('bg-amber-500');
        btn.classList.remove('bg-primary-container');
      } else {
        btn.innerHTML = `<span class="material-symbols-outlined text-[42px]" style="font-variation-settings: 'FILL' 1;">pause</span>`;
        btn.classList.remove('bg-amber-500');
        btn.classList.add('bg-primary-container');
        nextExpectedTick = Date.now() + 1000;
        scheduleNextTick();
      }
    }
  }

  function skipNext() {
    hapticTap();
    if (currentStepIdx < steps.length - 1) {
      currentStepIdx++;
      remainingInStep = steps[currentStepIdx].duration;
      announceStep(steps[currentStepIdx]);
      updateUI();
      if (!isPaused) {
        if (timerTimeoutId) clearTimeout(timerTimeoutId);
        nextExpectedTick = Date.now() + 1000;
        scheduleNextTick();
      }
    } else {
      finishWorkout();
    }
  }

  function skipPrev() {
    hapticTap();
    if (currentStepIdx > 0) {
      currentStepIdx--;
      remainingInStep = steps[currentStepIdx].duration;
      announceStep(steps[currentStepIdx]);
      updateUI();
      if (!isPaused) {
        if (timerTimeoutId) clearTimeout(timerTimeoutId);
        nextExpectedTick = Date.now() + 1000;
        scheduleNextTick();
      }
    }
  }

  function finishWorkout() {
    isPaused = true;
    if (timerTimeoutId) {
      clearTimeout(timerTimeoutId);
      timerTimeoutId = null;
    }
    releaseWakeLock();
    try { audio.playFanfare(); } catch (e) {}

    if (params.gymReturn) {
      try { audio.speak('¡Bloque Tabata completado con éxito!'); } catch (e) {}
      const gymData = params.gymReturn;
      const curEx = gymData.routine?.exercises?.[gymData.currentExIdx];
      if (curEx && curEx.id) {
        if (!gymData.completedSets[curEx.id]) {
          gymData.completedSets[curEx.id] = [];
        }
        gymData.completedSets[curEx.id].push({
          setNumber: 1,
          isTabata: true,
          tabataTitle: config.title || 'Tabata HIIT',
          durationSeconds: totalWorkoutDuration,
          completedAt: new Date().toISOString()
        });
      }

      const elapsed = (gymData.workoutElapsedSeconds || 0) + totalWorkoutDuration;
      const startTime = gymData.workoutStartTime || (Date.now() - (elapsed * 1000));

      navigate('gym-live', {
        routine: gymData.routine,
        resumeGym: {
          currentExIdx: gymData.currentExIdx,
          completedSets: gymData.completedSets,
          workoutElapsedSeconds: elapsed,
          workoutStartTime: startTime,
          justFinishedTabata: true
        }
      });
      return;
    }

    try { audio.speak('¡Entrenamiento completado! Excelente trabajo.'); } catch (e) {}

    const summaryData = {
      type: 'tabata',
      routineName: config.title || 'Tabata Personalizado',
      durationSeconds: totalWorkoutDuration,
      caloriesEst: Math.round((totalWorkoutDuration / 60) * 11),
      summary: `${config.cycles * config.sets} intervalos completados al 100%`
    };

    navigate('summary', { workout: summaryData });
  }

  function getStepStyle(type) {
    switch (type) {
      case 'work':
        return {
          badgeBg: 'bg-primary-container/20 border-primary-container text-primary-container',
          meterStroke: 'var(--color-primary-accent, #00ff66)',
          titleColor: 'text-primary-container',
          glow: 'glow-work'
        };
      case 'prep':
        return {
          badgeBg: 'bg-[#ffa276]/20 border-[#ffa276] text-[#ffa276]',
          meterStroke: '#ffa276',
          titleColor: 'text-[#ffa276]',
          glow: 'glow-tertiary',
          label: 'PREPARACIÓN'
        };
      case 'warmup':
        return {
          badgeBg: 'bg-amber-400/20 border-amber-400 text-amber-300',
          meterStroke: '#fbbf24',
          titleColor: 'text-amber-300',
          glow: 'glow-tertiary',
          label: 'ENTRADA EN CALOR'
        };
      case 'rest':
      case 'restBetween':
        return {
          badgeBg: 'bg-secondary/20 border-secondary text-secondary',
          meterStroke: '#e6beab',
          titleColor: 'text-secondary',
          glow: 'glow-rest'
        };
      case 'cooldown':
        return {
          badgeBg: 'bg-teal-500/20 border-teal-500 text-teal-300',
          meterStroke: '#2dd4bf',
          titleColor: 'text-teal-300',
          glow: 'glow-primary'
        };
      default:
        return {
          badgeBg: 'bg-surface-container border-outline text-on-surface',
          meterStroke: '#00ff66',
          titleColor: 'text-white',
          glow: 'glow-primary'
        };
    }
  }

  function renderView() {
    const step = steps[currentStepIdx];
    const nextStep = steps[currentStepIdx + 1] || null;
    const style = getStepStyle(step.type);
    const progressFrac = 1 - (remainingInStep / step.duration);
    const dashOffset = 615.75 * (1 - progressFrac);

    const html = `
      <div class="w-full h-full flex flex-col justify-between overflow-hidden bg-background select-none">
        <header class="w-full px-4 pt-3 pb-2 flex items-center justify-between z-20 shrink-0 safe-area-top">
          <button id="btn-exit" class="w-10 h-10 rounded-full border border-outline-variant bg-surface-container flex items-center justify-center text-on-surface hover:text-error active:scale-95 transition-all" aria-label="Salir">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>

          <div class="flex flex-col items-center justify-center text-center">
            <span class="font-montserrat text-lg uppercase tracking-wider text-white font-black leading-tight">
              ImpuApp
            </span>
            <div class="flex items-center gap-1.5 justify-center mt-0.5">
              <span class="${params.gymReturn ? 'text-amber-400' : 'text-primary-dim'} text-[10px] tracking-widest font-black uppercase font-headline">
                ${params.gymReturn ? `GIMNASIO: ${config.title || 'BLOQUE TABATA'}` : (config.title || 'TABATA INTERVAL')}
              </span>
              <span class="w-1.5 h-1.5 rounded-full ${params.gymReturn ? 'bg-amber-400' : 'bg-primary-container'} animate-ping"></span>
            </div>
          </div>

          <button id="btn-toggle-audio" class="w-10 h-10 rounded-full border border-outline-variant bg-surface-container flex items-center justify-center text-primary-container active:scale-95 transition-all" aria-label="Audio">
            <span class="material-symbols-outlined text-[20px]" id="audio-icon">${settings.soundEnabled ? 'volume_up' : 'volume_off'}</span>
          </button>
        </header>

        <main class="flex-1 flex flex-col justify-between max-w-md mx-auto w-full px-4 py-1">
          
          <!-- Upper Card -->
          <section class="w-full bg-surface-container rounded-2xl p-3 border border-outline-variant flex flex-col gap-1 shadow-lg">
            <div class="flex items-center justify-center gap-2 text-center">
              <span class="material-symbols-outlined text-tertiary text-sm">timer</span>
              <span class="text-on-surface-variant text-[11px] tracking-widest uppercase font-bold">TIEMPO TOTAL RESTANTE</span>
            </div>
            
            <div class="flex flex-col items-center justify-center text-center my-0.5">
              <span id="ui-total-rem" class="font-headline text-3xl text-primary font-black tracking-tight leading-none tabular-nums">
                ${formatTime(getRemainingTotal())}
              </span>
            </div>

            <div class="flex items-center justify-center gap-3 text-center text-xs pt-1 border-t border-outline-variant/30">
              <div>
                <span class="text-on-surface-variant uppercase font-bold text-[10px]">Ciclo: </span>
                <span id="ui-cycle" class="text-on-surface font-black">${step.cycle} / ${config.cycles}</span>
              </div>
              <span class="text-outline-variant">•</span>
              <div>
                <span class="text-on-surface-variant uppercase font-bold text-[10px]">Serie: </span>
                <span id="ui-set" class="text-on-surface font-black">${step.set} / ${config.sets}</span>
              </div>
            </div>
          </section>

          <!-- Phase Badge & Exercise Name -->
          <section class="flex flex-col items-center justify-center text-center my-2">
            <div id="ui-phase-badge" class="inline-flex items-center gap-1.5 px-4 py-1 rounded-full border ${style.badgeBg} mb-2 shadow-sm">
              <span class="w-2 h-2 rounded-full bg-current animate-pulse"></span>
              <span id="ui-phase-text" class="text-[11px] font-black tracking-widest uppercase font-headline">
                ${style.label || step.type.toUpperCase()}
              </span>
            </div>

            <h2 id="ui-exercise-name" class="font-headline text-2xl sm:text-3xl font-black tracking-tight uppercase leading-tight ${style.titleColor}">
              ${step.name}
            </h2>
          </section>

          <!-- Circular Chronometer -->
          <section class="relative w-64 h-64 mx-auto my-auto flex items-center justify-center">
            <svg class="w-full h-full circular-meter" viewBox="0 0 240 240">
              <circle cx="120" cy="120" fill="none" r="98" stroke="#0e2b19" stroke-width="16"></circle>
              <circle id="ui-progress-circle" cx="120" cy="120" fill="none" r="98" 
                stroke="${style.meterStroke}" 
                stroke-dasharray="615.75" 
                stroke-dashoffset="${dashOffset}" 
                stroke-linecap="round" 
                stroke-width="16" 
                class="transition-all duration-300">
              </circle>
            </svg>

            <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span id="ui-seconds" class="font-headline ${step.type === 'warmup' ? 'text-[56px]' : 'text-[76px]'} font-black text-primary tracking-tighter leading-none tabular-nums drop-shadow-md">
                ${step.type === 'warmup' ? formatTime(remainingInStep) : remainingInStep}
              </span>
              <span id="ui-seconds-unit" class="text-on-surface-variant text-[11px] font-bold tracking-widest uppercase mt-1">
                ${step.type === 'warmup' ? 'MIN : SEG' : 'SEGUNDOS'}
              </span>
            </div>
          </section>

          <!-- Next Interval Banner -->
          <section class="w-full my-2">
            <div class="w-full rounded-xl border border-outline-variant bg-surface-container py-2.5 px-4 flex items-center justify-between text-xs">
              <div class="flex items-center gap-2">
                <span class="material-symbols-outlined text-primary-container text-lg">fast_forward</span>
                <span class="text-on-surface-variant font-bold uppercase tracking-wider">SIGUIENTE:</span>
                <span id="ui-next-step" class="text-primary font-black uppercase">
                  ${nextStep ? `${nextStep.name} (${nextStep.type === 'warmup' ? `${Math.round(nextStep.duration / 60)} min` : `${nextStep.duration}s`})` : 'FINALIZAR ENTRENAMIENTO'}
                </span>
              </div>
            </div>
          </section>

          <!-- Sweat-proof Controls -->
          <section class="w-full flex flex-col gap-3 pb-4 safe-area-bottom">
            <div class="flex items-center justify-center gap-6">
              <button id="btn-step-prev" class="w-14 h-14 rounded-full bg-surface-container border border-outline-variant text-on-surface flex items-center justify-center hover:bg-surface-container-high active:scale-95 transition-all shadow-md" aria-label="Anterior">
                <span class="material-symbols-outlined text-[28px]">skip_previous</span>
              </button>

              <button id="btn-play-pause" class="w-22 h-22 p-5 rounded-full bg-primary-container text-on-primary flex items-center justify-center active:scale-95 transition-transform shadow-2xl ${style.glow}" aria-label="Pausar / Reanudar">
                <span class="material-symbols-outlined text-[44px]" style="font-variation-settings: 'FILL' 1;">pause</span>
              </button>

              <button id="btn-step-next" class="w-14 h-14 rounded-full bg-surface-container border border-outline-variant text-on-surface flex items-center justify-center hover:bg-surface-container-high active:scale-95 transition-all shadow-md" aria-label="Siguiente">
                <span class="material-symbols-outlined text-[28px]">skip_next</span>
              </button>
            </div>

            ${params.gymReturn ? `
              <button id="btn-complete-tabata-gym" class="w-full h-12 rounded-xl bg-primary-container text-on-primary font-headline text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md mt-1">
                <span class="material-symbols-outlined text-lg" style="font-variation-settings: 'FILL' 1;">check_circle</span>
                <span>COMPLETAR TABATA Y CONTINUAR RUTINA</span>
              </button>
            ` : ''}
          </section>

        </main>
      </div>
    `;

    container.innerHTML = html;
    attachLiveEvents();
  }

  function updateUI() {
    const step = steps[currentStepIdx];
    const nextStep = steps[currentStepIdx + 1] || null;
    const style = getStepStyle(step.type);

    const isWarmup = step.type === 'warmup';
    const secElem = document.getElementById('ui-seconds');
    if (secElem) {
      secElem.textContent = isWarmup ? formatTime(remainingInStep) : remainingInStep;
      secElem.className = `font-headline ${isWarmup ? 'text-[56px]' : 'text-[76px]'} font-black text-primary tracking-tighter leading-none tabular-nums drop-shadow-md`;
    }

    const secUnitElem = document.getElementById('ui-seconds-unit');
    if (secUnitElem) secUnitElem.textContent = isWarmup ? 'MIN : SEG' : 'SEGUNDOS';

    const totalRemElem = document.getElementById('ui-total-rem');
    if (totalRemElem) totalRemElem.textContent = formatTime(getRemainingTotal());

    const cycleElem = document.getElementById('ui-cycle');
    if (cycleElem) cycleElem.textContent = `${step.cycle} / ${config.cycles}`;

    const setElem = document.getElementById('ui-set');
    if (setElem) setElem.textContent = `${step.set} / ${config.sets}`;

    const phaseBadge = document.getElementById('ui-phase-badge');
    if (phaseBadge) {
      phaseBadge.className = `inline-flex items-center gap-1.5 px-4 py-1 rounded-full border ${style.badgeBg} mb-2 shadow-sm`;
    }

    const phaseText = document.getElementById('ui-phase-text');
    if (phaseText) phaseText.textContent = style.label || step.type.toUpperCase();

    const exName = document.getElementById('ui-exercise-name');
    if (exName) {
      exName.textContent = step.name;
      exName.className = `font-headline text-2xl sm:text-3xl font-black tracking-tight uppercase leading-tight ${style.titleColor}`;
    }

    const nextElem = document.getElementById('ui-next-step');
    if (nextElem) {
      const nextDurText = nextStep ? (nextStep.type === 'warmup' ? `${Math.round(nextStep.duration / 60)} min` : `${nextStep.duration}s`) : '';
      nextElem.textContent = nextStep ? `${nextStep.name} (${nextDurText})` : (params.gymReturn ? 'CONTINUAR RUTINA DE GIMNASIO' : 'FINALIZAR ENTRENAMIENTO');
    }

    const circle = document.getElementById('ui-progress-circle');
    if (circle) {
      const progressFrac = 1 - (remainingInStep / step.duration);
      circle.setAttribute('stroke', style.meterStroke);
      circle.setAttribute('stroke-dashoffset', String(615.75 * (1 - progressFrac)));
    }
  }

  function attachLiveEvents() {
    document.getElementById('btn-play-pause')?.addEventListener('click', togglePlayPause);
    document.getElementById('btn-step-next')?.addEventListener('click', skipNext);
    document.getElementById('btn-step-prev')?.addEventListener('click', skipPrev);
    document.getElementById('btn-complete-tabata-gym')?.addEventListener('click', () => {
      hapticTap();
      finishWorkout();
    });

    document.getElementById('btn-toggle-audio')?.addEventListener('click', () => {
      hapticTap();
      settings.soundEnabled = !settings.soundEnabled;
      storage.saveSettings(settings);
      audio.setSoundEnabled(settings.soundEnabled);
      const icon = document.getElementById('audio-icon');
      if (icon) icon.textContent = settings.soundEnabled ? 'volume_up' : 'volume_off';
    });

    document.getElementById('btn-exit')?.addEventListener('click', async () => {
      hapticTap();
      if (params.gymReturn) {
        const markComplete = await showConfirmModal({
          title: 'Salir de Tabata',
          message: '¿Deseas marcar este bloque Tabata como realizado antes de volver a la rutina de gimnasio, o cancelar y volver sin registrarlo?',
          confirmText: 'Guardar y volver',
          cancelText: 'Salir sin registrar',
          confirmDanger: false,
          icon: 'fitness_center'
        });

        isPaused = true;
        if (timerTimeoutId) clearTimeout(timerTimeoutId);
        releaseWakeLock();

        if (markComplete) {
          finishWorkout();
        } else {
          navigate('gym-live', {
            routine: params.gymReturn.routine,
            resumeGym: { ...params.gymReturn }
          });
        }
        return;
      }

      const confirmed = await showConfirmModal({
        title: 'Salir del Entrenamiento',
        message: '¿Deseas salir del entrenamiento Tabata actual? El progreso de esta sesión se perderá.',
        confirmText: 'Sí, salir',
        cancelText: 'Continuar',
        confirmDanger: true,
        icon: 'logout'
      });
      if (confirmed) {
        isPaused = true;
        if (timerTimeoutId) clearTimeout(timerTimeoutId);
        releaseWakeLock();
        navigate('tabata-config', { preset: config, returnTo: params && params.returnTo ? params.returnTo : 'home' });
      }
    });
  }

  renderView();
  startTimer();
}
