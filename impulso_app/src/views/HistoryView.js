// History View - Review past workouts and progress logs

import { storage } from '../store/storage.js';
import { formatTime, formatDate, formatKg } from '../utils/formatters.js';
import { hapticTap } from '../utils/haptics.js';
import { renderBottomNav } from '../components/BottomNav.js';
import { showConfirmModal } from '../utils/modal.js';

export function renderHistory(container, navigate) {
  let history = storage.getHistory();
  let filterType = 'TODOS';
  const now = new Date();
  let calYear = now.getFullYear();
  let calMonth = now.getMonth(); // 0-11
  let selectedDateKey = null; // 'YYYY-MM-DD' or null

  const MONTH_NAMES = [
    'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
  ];

  function toLocalDateKey(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (isNaN(d.getTime())) return null;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function buildWorkoutDayMap() {
    const map = {};
    history.forEach(h => {
      const k = toLocalDateKey(h.date);
      if (k) {
        map[k] = (map[k] || 0) + 1;
      }
    });
    return map;
  }

  function renderCalendar(dayMap) {
    const firstDay = new Date(calYear, calMonth, 1);
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    // Monday-first offset: Sun(0)->6, Mon(1)->0, ..., Sat(6)->5
    const startOffset = (firstDay.getDay() + 6) % 7;
    const todayKey = toLocalDateKey(new Date());

    let trainedDaysInMonth = 0;
    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push('<div class="h-8"></div>');
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const count = dayMap[key] || 0;
      if (count > 0) trainedDaysInMonth++;
      const isToday = key === todayKey;
      const isSelected = key === selectedDateKey;

      let cellCls = 'text-on-surface-variant/70 bg-surface-container-low/50 border-transparent';
      if (isSelected) {
        cellCls = 'bg-primary-container text-on-primary font-black border-primary-container shadow-md';
      } else if (count > 0) {
        cellCls = 'bg-primary-container/20 text-primary-container font-black border-primary-container/60';
      } else if (isToday) {
        cellCls = 'bg-surface-container-high text-white font-bold border-outline-variant';
      }

      cells.push(`
        <button data-cal-day="${key}" class="btn-cal-day relative h-8 rounded-lg border text-[11px] font-headline flex items-center justify-center transition-all active:scale-90 ${cellCls}">
          <span>${day}</span>
          ${count > 0 && !isSelected ? `<span class="absolute bottom-0.5 w-1 h-1 rounded-full bg-primary-container"></span>` : ''}
          ${isToday && !isSelected && count === 0 ? `<span class="absolute bottom-0.5 w-1 h-1 rounded-full bg-white/70"></span>` : ''}
        </button>
      `);
    }

    return `
      <section class="bg-surface-container rounded-2xl p-3.5 border border-outline-variant shadow-sm flex flex-col gap-2.5 shrink-0">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-primary-container text-base">calendar_month</span>
            <span class="font-headline text-xs font-black text-white tracking-wider uppercase">${MONTH_NAMES[calMonth]} ${calYear}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="px-2 py-0.5 rounded-full bg-primary-container/15 border border-primary-container/40 text-[9px] font-headline font-black text-primary-container uppercase">
              ${trainedDaysInMonth} ${trainedDaysInMonth === 1 ? 'día' : 'días'}
            </span>
            <button id="btn-cal-prev" class="w-7 h-7 rounded-lg bg-surface-container-high border border-outline-variant flex items-center justify-center text-on-surface active:scale-90" aria-label="Mes anterior">
              <span class="material-symbols-outlined text-base">chevron_left</span>
            </button>
            <button id="btn-cal-next" class="w-7 h-7 rounded-lg bg-surface-container-high border border-outline-variant flex items-center justify-center text-on-surface active:scale-90" aria-label="Mes siguiente">
              <span class="material-symbols-outlined text-base">chevron_right</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-7 gap-1 text-center text-[9px] font-headline font-bold text-on-surface-variant/70 uppercase">
          <span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span>
        </div>

        <div class="grid grid-cols-7 gap-1">
          ${cells.join('')}
        </div>

        ${selectedDateKey ? `
          <div class="flex items-center justify-between pt-2 border-t border-outline-variant/30 text-[10px]">
            <span class="text-primary-container font-bold">Mostrando fecha: ${selectedDateKey}</span>
            <button id="btn-cal-clear-day" class="text-on-surface-variant hover:text-white font-headline font-black uppercase flex items-center gap-0.5 active:scale-95">
              <span>Ver todos</span>
              <span class="material-symbols-outlined text-sm">close</span>
            </button>
          </div>
        ` : ''}
      </section>
    `;
  }

  function getFilteredHistory() {
    return history.filter(h => {
      if (filterType !== 'TODOS' && h.type.toUpperCase() !== filterType) return false;
      if (selectedDateKey && toLocalDateKey(h.date) !== selectedDateKey) return false;
      return true;
    });
  }

  function render() {
    const dayMap = buildWorkoutDayMap();
    const filtered = getFilteredHistory();
    const totalWorkouts = history.length;
    const totalSeconds = history.reduce((acc, h) => acc + (h.durationSeconds || 0), 0);
    const totalCalories = history.reduce((acc, h) => acc + (h.caloriesEst || 0), 0);

    const html = `
      <div class="w-full h-full flex flex-col justify-between overflow-hidden bg-background select-none">
        <!-- Top App Bar -->
        <header class="w-full z-40 bg-surface border-b border-outline-variant shrink-0 safe-area-top">
          <div class="flex justify-between items-center w-full px-4 h-16 max-w-md mx-auto">
            <div class="flex items-center gap-3">
              <button id="btn-back-hub" class="w-10 h-10 rounded-xl bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary-container active:scale-95 transition-transform" aria-label="Volver">
                <span class="material-symbols-outlined text-[22px]">arrow_back</span>
              </button>
              <div>
                <h1 class="font-montserrat text-lg font-black tracking-wider text-white uppercase leading-tight">ImpuApp</h1>
                <span class="block text-[10px] text-on-surface-variant font-bold tracking-widest uppercase">HISTORIAL</span>
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              <button id="btn-goto-weight" class="h-9 px-2.5 rounded-xl bg-surface-container border border-outline-variant text-[10px] font-headline font-black text-primary-container flex items-center gap-1 active:scale-95 transition-all" title="Control de Peso">
                <span class="material-symbols-outlined text-base">scale</span>
                <span>PESO</span>
              </button>
              <button id="btn-clear-history" class="p-2 text-on-surface-variant hover:text-error active:scale-95 transition-all" title="Vaciar historial">
                <span class="material-symbols-outlined text-[20px]">delete_sweep</span>
              </button>
            </div>
          </div>
        </header>

        <!-- Main Content -->
        <main class="w-full flex-1 px-4 py-3 overflow-y-auto no-scrollbar max-w-md mx-auto flex flex-col gap-3.5 pb-24">
          
          <!-- Summary Metrics Bento -->
          <section class="grid grid-cols-3 gap-2 bg-surface-container rounded-2xl p-3 border border-outline-variant shadow-sm text-center shrink-0">
            <div>
              <span class="text-[9px] text-on-surface-variant uppercase font-bold block">Sesiones</span>
              <span class="font-headline text-xl font-black text-white mt-0.5 block">${totalWorkouts}</span>
            </div>
            <div class="border-l border-outline-variant/30">
              <span class="text-[9px] text-on-surface-variant uppercase font-bold block">Tiempo Total</span>
              <span class="font-headline text-xl font-black text-primary-container tabular-nums mt-0.5 block">${Math.round(totalSeconds / 60)}m</span>
            </div>
            <div class="border-l border-outline-variant/30">
              <span class="text-[9px] text-on-surface-variant uppercase font-bold block">Calorías</span>
              <span class="font-headline text-xl font-black text-amber-400 tabular-nums mt-0.5 block">${totalCalories}</span>
            </div>
          </section>

          <!-- Training Calendar -->
          ${renderCalendar(dayMap)}

          <!-- Type Filter Buttons -->
          <div class="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 shrink-0 min-h-[42px]">
            ${['TODOS', 'TABATA', 'RUNNER', 'GYM'].map(t => `
              <button data-type="${t}" class="btn-filter-type shrink-0 h-9 px-4 rounded-xl text-xs font-headline font-black flex items-center justify-center transition-all active:scale-95 ${
                filterType === t
                  ? 'bg-surface-bright border border-primary-container text-primary-container shadow-sm'
                  : 'bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface'
              }">
                ${t}
              </button>
            `).join('')}
          </div>

          <!-- History Records List -->
          <div class="flex flex-col gap-3">
            ${totalWorkouts === 0 ? `
              <div class="bg-surface-container rounded-3xl p-8 text-center border border-outline-variant flex flex-col items-center gap-3 shadow-sm my-4 shrink-0">
                <div class="w-14 h-14 rounded-2xl bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary-container">
                  <span class="material-symbols-outlined text-3xl">fitness_center</span>
                </div>
                <div>
                  <h3 class="font-headline text-base font-black uppercase text-primary tracking-tight">Historial Listo para Empezar</h3>
                  <p class="text-xs text-on-surface-variant font-medium mt-1 max-w-[260px] mx-auto">
                    Completa tu primera sesión en Tabata, Runner o Gym para registrar tus tiempos, calorías y rachas aquí.
                  </p>
                </div>
              </div>
            ` : filtered.length === 0 ? `
              <div class="bg-surface-container rounded-2xl p-6 text-center border border-outline-variant shrink-0">
                <span class="material-symbols-outlined text-3xl text-on-surface-variant mb-2">history</span>
                <p class="text-xs text-on-surface-variant font-medium">Aún no hay entrenamientos registrados en esta categoría.</p>
              </div>
            ` : filtered.map(item => {
              const icon = item.type === 'runner' ? 'directions_run' : item.type === 'gym' ? 'fitness_center' : 'timer';

              return `
                <article class="bg-surface-container rounded-2xl border border-outline-variant p-3.5 flex flex-col gap-2.5 shadow-sm shrink-0">
                  <div class="flex items-center justify-between pb-2 border-b border-outline-variant/30">
                    <div class="flex items-center gap-2">
                      <div class="w-8 h-8 rounded-lg bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary-container shrink-0">
                        <span class="material-symbols-outlined text-base">${icon}</span>
                      </div>
                      <div>
                        <span class="font-headline text-sm font-black text-primary uppercase block leading-tight">
                          ${item.routineName}
                        </span>
                        <span class="text-[10px] text-on-surface-variant font-medium block">
                          ${formatDate(item.date)}
                        </span>
                      </div>
                    </div>

                    <div class="text-right shrink-0">
                      <span class="font-headline text-base font-black text-primary-container tabular-nums block">
                        ${formatTime(item.durationSeconds)}
                      </span>
                      <span class="text-[9px] text-on-surface-variant font-bold uppercase block">
                        DURACIÓN
                      </span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between text-xs text-on-surface-variant gap-2">
                    <span class="text-[11px] font-medium leading-snug flex-1">${item.summary || 'Entrenamiento completado'}</span>
                    <div class="flex items-center gap-1 text-[11px] font-bold text-primary shrink-0 ml-2">
                      <span class="material-symbols-outlined text-sm text-tertiary-fixed">local_fire_department</span>
                      <span>~${item.caloriesEst || 100} kcal</span>
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>

        </main>

        ${renderBottomNav('history')}
      </div>
    `;

    container.innerHTML = html;
    attachEvents();
  }

  function attachEvents() {
    document.getElementById('btn-back-hub')?.addEventListener('click', () => {
      hapticTap();
      navigate('home');
    });

    document.getElementById('btn-goto-weight')?.addEventListener('click', () => {
      hapticTap();
      navigate('weight-tracker');
    });

    document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
      hapticTap();
      const confirmed = await showConfirmModal({
        title: 'Vaciar Historial',
        message: '¿Estás seguro de que deseas vaciar todo el historial de entrenamientos? Esta acción es irreversible.',
        confirmText: 'Sí, vaciar',
        cancelText: 'Cancelar',
        confirmDanger: true,
        icon: 'delete_sweep'
      });
      if (confirmed) {
        storage.clearHistory();
        history = [];
        selectedDateKey = null;
        render();
      }
    });

    // Calendar navigation & day selection
    document.getElementById('btn-cal-prev')?.addEventListener('click', () => {
      hapticTap();
      calMonth--;
      if (calMonth < 0) {
        calMonth = 11;
        calYear--;
      }
      render();
    });

    document.getElementById('btn-cal-next')?.addEventListener('click', () => {
      hapticTap();
      calMonth++;
      if (calMonth > 11) {
        calMonth = 0;
        calYear++;
      }
      render();
    });

    document.getElementById('btn-cal-clear-day')?.addEventListener('click', () => {
      hapticTap();
      selectedDateKey = null;
      render();
    });

    container.querySelectorAll('.btn-cal-day').forEach(btn => {
      btn.addEventListener('click', () => {
        hapticTap();
        const key = btn.getAttribute('data-cal-day');
        selectedDateKey = (selectedDateKey === key) ? null : key;
        render();
      });
    });

    container.querySelectorAll('.btn-filter-type').forEach(btn => {
      btn.addEventListener('click', () => {
        hapticTap();
        filterType = btn.getAttribute('data-type');
        render();
      });
    });

    container.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const navTarget = btn.getAttribute('data-nav');
        hapticTap();
        if (navTarget === 'timers') navigate('home');
        if (navTarget === 'routines') navigate('routines-hub');
        if (navTarget === 'history') navigate('history');
        if (navTarget === 'profile') navigate('profile');
      });
    });
  }

  render();
}
