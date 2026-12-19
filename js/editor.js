/**
 * Editor modal completo usando <dialog> nativo (Modern Web Guidance):
 * - Participante, acompañantes, Botón Rojo, perfiles guardados, Export/Import JSON
 * - Escalera de Niveles y Premios 100% editable (dinero, shots/retos, castigos, presets)
 * - Preguntas principales + Preguntas de repuesto + Pegado rápido masivo
 * - Audio, volúmenes, prueba de clips Fish Audio / SFX y subida de audio local
 */
import { PRESETS } from './presets.js';
import { getLevelMap, uid } from './state.js';
import { VOICE_LABELS } from './audio.js';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export class EditorDialog {
  constructor(store, sound, onToast) {
    this.store = store;
    this.sound = sound;
    this.onToast = onToast;
    this.dialog = document.getElementById('editor-dialog');
    this.activeTab = 'tab-setup';
    this.setupLightDismissFallback();
    this.bindTabs();
    this.dialog.addEventListener('close', () => {
      this.dialog.returnValue = '';
    });
  }

  setupLightDismissFallback() {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = this.dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      this.dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      this.dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) this.dialog.close();
      });
    }
  }

  bindTabs() {
    const tabButtons = this.dialog.querySelectorAll('[role="tab"]');
    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('aria-controls');
        this.switchTab(targetId);
      });
    });
  }

  switchTab(panelId) {
    this.activeTab = panelId;
    this.dialog.querySelectorAll('[role="tab"]').forEach((btn) => {
      const active = btn.getAttribute('aria-controls') === panelId;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    this.dialog.querySelectorAll('.dialog-panel').forEach((panel) => {
      panel.hidden = panel.id !== panelId;
    });
    if (panelId === 'tab-audio') this.renderAudioTab();
  }

  open(initialTab = 'tab-setup') {
    this.sound.preloadAll().then(() => {
      if (this.dialog.open && this.activeTab === 'tab-audio') this.renderAudioTab();
    }).catch(() => {});
    this.renderAll();
    this.switchTab(initialTab);
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
  }

  renderAll() {
    this.renderSetupTab();
    this.renderLevelsTab();
    this.renderQuestionsTab();
    this.renderAudioTab();
  }

  // ---- TAB 1: PARTICIPANTE, REGLAS & PERFILES ----
  renderSetupTab() {
    const host = document.getElementById('tab-setup');
    const s = this.store.state;
    host.replaceChildren();

    const fsPlayer = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Participante y Set' }),
      el('div', { class: 'field-row' }, [
        el('div', { class: 'field' }, [
          el('label', { for: 'ed-contestant', text: 'Nombre en el Sillón Rojo' }),
          el('input', {
            type: 'text',
            id: 'ed-contestant',
            value: s.contestant,
            maxlength: '60',
            required: true,
            oninput: (e) => this.store.update((st) => { st.contestant = e.target.value; }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'ed-companions', text: 'Amigos / Acompañantes' }),
          el('input', {
            type: 'text',
            id: 'ed-companions',
            value: s.companions,
            maxlength: '90',
            oninput: (e) => this.store.update((st) => { st.companions = e.target.value; }),
          }),
        ]),
      ]),
      el('div', { class: 'field-row' }, [
        el('div', { class: 'field' }, [
          el('label', { for: 'ed-redmax', text: 'Usos del Botón Rojo' }),
          el('input', {
            type: 'number',
            id: 'ed-redmax',
            min: '0',
            max: '5',
            value: String(s.redButtonsMax),
            onchange: (e) => this.store.update((st) => {
              st.redButtonsMax = Math.max(0, Math.min(5, Number(e.target.value) || 0));
              if (st.redButtonsUsed > st.redButtonsMax) st.redButtonsUsed = st.redButtonsMax;
            }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'ed-suspense-sec', text: 'Pausa dramática antes del veredicto (seg)' }),
          el('input', {
            type: 'number',
            id: 'ed-suspense-sec',
            min: '0',
            max: '15',
            step: '0.5',
            value: String(s.audio.suspenseBeforeVerdictSec ?? 3),
            onchange: (e) => this.store.update((st) => {
              st.audio.suspenseBeforeVerdictSec = Math.max(0, Math.min(15, Number(e.target.value) || 0));
            }),
          }),
        ]),
      ]),
      el('div', { style: 'display:flex; gap:18px; flex-wrap:wrap; align-items:center;' }, [
        el('label', { style: 'display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:0.88rem;' }, [
          (() => {
            const cb = el('input', {
              type: 'checkbox',
              id: 'ed-use-poly',
              onchange: (e) => this.store.update((st) => { st.audio.usePolygraphOnReveal = e.target.checked; }),
            });
            cb.checked = !!s.audio.usePolygraphOnReveal;
            return cb;
          })(),
          'Usar respuesta pre-cargada del polígrafo automáticamente (si no es "Manual")',
        ]),
        el('label', { style: 'display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:0.88rem;' }, [
          (() => {
            const cb = el('input', {
              type: 'checkbox',
              id: 'ed-announce-name',
              onchange: (e) => {
                this.store.update((st) => { st.audio.announceContestantTTS = e.target.checked; });
                this.sound.updateConfig({ announceContestantTTS: e.target.checked });
              },
            });
            cb.checked = s.audio.announceContestantTTS !== false;
            return cb;
          })(),
          'Anunciar el nombre del participante al iniciar (voz presentador)',
        ]),
        el('label', { style: 'display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:0.88rem;' }, [
          (() => {
            const cb = el('input', {
              type: 'checkbox',
              id: 'ed-tts',
              onchange: (e) => {
                this.store.update((st) => { st.audio.readQuestionsTTS = e.target.checked; });
                this.sound.updateConfig({ readQuestionsTTS: e.target.checked });
              },
            });
            cb.checked = s.audio.readQuestionsTTS !== false;
            return cb;
          })(),
          'Leer las preguntas en voz alta (voz presentador)',
        ]),
      ]),
    ]);

    // Saved profiles section
    const profiles = this.store.getProfiles();
    const profileList = el('div', { style: 'display:flex; flex-direction:column; gap:8px;' });
    if (profiles.length === 0) {
      profileList.appendChild(el('p', {
        text: 'Aún no hay perfiles guardados. Guarda tu cuestionario y premios con el nombre de cada amigo.',
        style: 'margin:0; font-size:0.84rem; color:var(--text-muted);',
      }));
    } else {
      profiles.forEach((p) => {
        profileList.appendChild(el('div', { class: 'profile-item' }, [
          el('div', {}, [
            el('strong', { text: p.name }),
            el('div', {
              text: `${p.config.questions?.length || 0} preguntas · ${p.config.levels?.length || 0} niveles`,
              style: 'font-size:0.76rem; color:var(--text-muted);',
            }),
          ]),
          el('div', { style: 'display:flex; gap:6px;' }, [
            el('button', {
              type: 'button',
              class: 'h-btn h-btn--blue',
              text: 'Cargar',
              onclick: () => {
                this.store.loadProfile(p.id);
                this.renderAll();
                this.onToast(`Perfil "${p.name}" cargado`);
              },
            }),
            el('button', {
              type: 'button',
              class: 'h-btn h-btn--red',
              text: 'Borrar',
              onclick: () => {
                this.store.deleteProfile(p.id);
                this.renderSetupTab();
              },
            }),
          ]),
        ]));
      });
    }

    const fsProfiles = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Perfiles de Amigos y Respaldo JSON' }),
      el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, [
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--gold',
          text: 'Guardar perfil actual',
          onclick: () => {
            this.store.saveProfile(this.store.state.contestant);
            this.renderSetupTab();
            this.onToast(`Perfil "${this.store.state.contestant}" guardado`);
          },
        }),
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--blue',
          text: 'Exportar JSON',
          onclick: () => {
            const blob = new Blob([this.store.exportConfig()], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const slug = (this.store.state.contestant || 'evdlv').toLowerCase().replace(/[^a-z0-9]+/g, '-');
            a.href = url;
            a.download = `evdlv-${slug}.json`;
            a.click();
            URL.revokeObjectURL(url);
            this.onToast('Configuración exportada a JSON');
          },
        }),
        el('label', { class: 'h-btn', style: 'cursor:pointer;' }, [
          'Importar JSON',
          el('input', {
            type: 'file',
            accept: 'application/json,.json',
            class: 'visually-hidden',
            onchange: async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const txt = await file.text();
                this.store.importConfig(txt);
                this.renderAll();
                this.onToast('Configuración importada correctamente');
              } catch (err) {
                this.onToast(`Error al importar: ${err.message}`);
              }
              e.target.value = '';
            },
          }),
        ]),
      ]),
      profileList,
    ]);

    host.append(fsPlayer, fsProfiles);
  }

  // ---- TAB 2: ESCALERA DE NIVELES Y PREMIOS ----
  renderLevelsTab() {
    const host = document.getElementById('tab-levels');
    const s = this.store.state;
    host.replaceChildren();

    const presetRow = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Presets rápidos' }),
      el('div', { style: 'display:flex; gap:10px; flex-wrap:wrap;' },
        Object.values(PRESETS).map((p) =>
          el('button', {
            type: 'button',
            class: `h-btn ${s.presetId === p.id ? 'h-btn--blue' : ''}`,
            text: p.label,
            onclick: () => {
              this.store.applyPreset(p.id);
              this.renderAll();
              this.onToast(`Preset cargado: ${p.label}`);
            },
          })
        )
      ),
    ]);

    const levelsList = el('div', { style: 'display:flex; flex-direction:column; gap:10px;' });
    s.levels.forEach((lvl, idx) => {
      levelsList.appendChild(el('div', { class: 'level-edit-row' }, [
        el('div', { class: 'field' }, [
          el('label', { for: `lvl-name-${idx}`, text: 'Nivel' }),
          el('input', {
            type: 'text',
            id: `lvl-name-${idx}`,
            value: lvl.name,
            oninput: (e) => this.store.update((st) => { st.levels[idx].name = e.target.value; }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: `lvl-cnt-${idx}`, text: 'Preg.' }),
          el('input', {
            type: 'number',
            id: `lvl-cnt-${idx}`,
            min: '1',
            max: '15',
            value: String(lvl.count),
            onchange: (e) => this.store.update((st) => {
              st.levels[idx].count = Math.max(1, Math.min(15, Number(e.target.value) || 1));
            }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: `lvl-money-${idx}`, text: 'Premio Dinero' }),
          el('input', {
            type: 'text',
            id: `lvl-money-${idx}`,
            value: lvl.moneyPrize || '',
            placeholder: 'Ej: S/. 5,000',
            oninput: (e) => this.store.update((st) => { st.levels[idx].moneyPrize = e.target.value; }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: `lvl-extra-${idx}`, text: 'Shots / Reto / Extra' }),
          el('input', {
            type: 'text',
            id: `lvl-extra-${idx}`,
            value: lvl.extraPrize || '',
            placeholder: 'Ej: Regalas 2 shots',
            oninput: (e) => this.store.update((st) => { st.levels[idx].extraPrize = e.target.value; }),
          }),
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: `lvl-pen-${idx}`, text: 'Castigo si Falsa' }),
          el('input', {
            type: 'text',
            id: `lvl-pen-${idx}`,
            value: lvl.penalty || '',
            placeholder: 'Ej: Tomas 2 shots',
            oninput: (e) => this.store.update((st) => { st.levels[idx].penalty = e.target.value; }),
          }),
        ]),
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--red',
          title: 'Eliminar nivel',
          text: 'Quitar',
          disabled: s.levels.length <= 1,
          onclick: () => {
            this.store.update((st) => {
              if (st.levels.length > 1) st.levels.splice(idx, 1);
            });
            this.renderLevelsTab();
            this.renderQuestionsTab();
          },
        }),
      ]));
    });

    const fsLevels = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Escalera de Premios y Castigos (100% Editable)' }),
      levelsList,
      el('div', { style: 'display:flex; justify-content:flex-start;' }, [
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--green',
          text: '+ Agregar nivel',
          onclick: () => {
            this.store.update((st) => {
              const n = st.levels.length + 1;
              st.levels.push({
                id: n,
                name: `Nivel ${n}`,
                count: 2,
                moneyPrize: '',
                extraPrize: '1 shot o reto',
                penalty: '2 shots',
                bedTier: Math.min(3, Math.ceil(n / 2)),
              });
            });
            this.renderLevelsTab();
            this.renderQuestionsTab();
          },
        }),
      ]),
    ]);

    host.append(presetRow, fsLevels);
  }

  // ---- TAB 3: PREGUNTAS Y REPUESTOS ----
  renderQuestionsTab() {
    const host = document.getElementById('tab-questions');
    const s = this.store.state;
    host.replaceChildren();

    const map = getLevelMap(s);
    const bulkTextarea = el('textarea', {
      id: 'ed-bulk',
      placeholder: 'Ejemplo (una por línea, usa | SI o | NO opcional para el polígrafo):\n¿Le revisaste el celular a tu ex? | SI\n¿Has mentido hoy? | NO',
    });

    const fsBulk = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Pegado Rápido Masivo' }),
      el('div', { class: 'field' }, [
        el('label', { for: 'ed-bulk', text: 'Pega varias preguntas de golpe' }),
        bulkTextarea,
      ]),
      el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, [
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--blue',
          text: 'Reemplazar preguntas principales',
          onclick: () => {
            const parsed = this.parseBulkQuestions(bulkTextarea.value);
            if (!parsed.length) return this.onToast('Escribe al menos una pregunta');
            this.store.update((st) => { st.questions = parsed; st.currentQuestionIndex = 0; });
            this.renderQuestionsTab();
            this.onToast(`${parsed.length} preguntas cargadas`);
          },
        }),
        el('button', {
          type: 'button',
          class: 'h-btn',
          text: 'Agregar al final',
          onclick: () => {
            const parsed = this.parseBulkQuestions(bulkTextarea.value);
            if (!parsed.length) return this.onToast('Escribe al menos una pregunta');
            this.store.update((st) => { st.questions.push(...parsed); });
            bulkTextarea.value = '';
            this.renderQuestionsTab();
            this.onToast(`${parsed.length} preguntas añadidas`);
          },
        }),
      ]),
    ]);

    const mainList = el('div', { style: 'display:flex; flex-direction:column; gap:8px;' });
    const totalExpected = map.length ? map[map.length - 1].end + 1 : s.questions.length;
    const renderCount = Math.max(s.questions.length, totalExpected);

    for (let i = 0; i < renderCount; i++) {
      const q = s.questions[i];
      if (!q && i >= s.questions.length) continue;
      const lvlEntry = map.find((m) => i >= m.start && i <= m.end);
      mainList.appendChild(el('div', { class: 'question-edit-row' }, [
        el('div', {
          class: 'q-idx-badge',
          text: String(i + 1),
          title: lvlEntry ? lvlEntry.level.name : 'Extra',
        }),
        el('input', {
          type: 'text',
          value: q.text,
          'aria-label': `Pregunta ${i + 1}`,
          oninput: (e) => this.store.update((st) => { st.questions[i].text = e.target.value; }),
        }),
        this.buildTruthSelect(q.truth, (val) => {
          this.store.update((st) => { st.questions[i].truth = val; });
        }),
        el('div', { style: 'display:flex; gap:4px;' }, [
          el('button', {
            type: 'button',
            class: 'h-btn',
            text: '↑',
            title: 'Subir',
            disabled: i === 0,
            onclick: () => {
              this.store.update((st) => {
                [st.questions[i - 1], st.questions[i]] = [st.questions[i], st.questions[i - 1]];
              });
              this.renderQuestionsTab();
            },
          }),
          el('button', {
            type: 'button',
            class: 'h-btn h-btn--red',
            text: '✕',
            title: 'Eliminar',
            onclick: () => {
              this.store.update((st) => { st.questions.splice(i, 1); });
              this.renderQuestionsTab();
            },
          }),
        ]),
      ]));
    }

    const fsMain = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: `Preguntas Principales (${s.questions.length} cargadas / ${totalExpected} requeridas por niveles)` }),
      mainList,
      el('button', {
        type: 'button',
        class: 'h-btn h-btn--green',
        style: 'align-self:flex-start;',
        text: '+ Agregar pregunta',
        onclick: () => {
          this.store.update((st) => {
            st.questions.push({ id: uid('q'), text: '¿Nueva pregunta para el sillón rojo?', truth: 'VERDAD' });
          });
          this.renderQuestionsTab();
        },
      }),
    ]);

    const spareList = el('div', { style: 'display:flex; flex-direction:column; gap:8px;' });
    s.spareQuestions.forEach((sp, i) => {
      spareList.appendChild(el('div', { class: 'question-edit-row' }, [
        el('div', { class: 'q-idx-badge', style: 'border-color:var(--ev-red-bright); background:rgba(229,9,20,0.2);', text: `R${i + 1}` }),
        el('input', {
          type: 'text',
          value: sp.text,
          'aria-label': `Pregunta de repuesto ${i + 1}`,
          oninput: (e) => this.store.update((st) => { st.spareQuestions[i].text = e.target.value; }),
        }),
        this.buildTruthSelect(sp.truth, (val) => {
          this.store.update((st) => { st.spareQuestions[i].truth = val; });
        }),
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--red',
          text: '✕',
          title: 'Eliminar repuesto',
          onclick: () => {
            this.store.update((st) => { st.spareQuestions.splice(i, 1); });
            this.renderQuestionsTab();
          },
        }),
      ]));
    });

    const fsSpares = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Preguntas de Repuesto (Botón Rojo)' }),
      spareList,
      el('button', {
        type: 'button',
        class: 'h-btn h-btn--gold',
        style: 'align-self:flex-start;',
        text: '+ Agregar pregunta de repuesto',
        onclick: () => {
          this.store.update((st) => {
            st.spareQuestions.push({ id: uid('sp'), text: '¿Pregunta de repuesto para el Botón Rojo?', truth: 'VERDAD' });
          });
          this.renderQuestionsTab();
        },
      }),
    ]);

    host.append(fsBulk, fsMain, fsSpares);
  }

  buildTruthSelect(current, onChange) {
    const sel = el('select', {
      'aria-label': 'Veredicto del polígrafo',
      onchange: (e) => onChange(e.target.value),
    }, [
      el('option', { value: 'VERDAD', text: 'VERDAD (auto)' }),
      el('option', { value: 'FALSA', text: 'FALSA (auto)' }),
      el('option', { value: 'manual', text: 'Manual (V / F)' }),
    ]);
    sel.value = ['VERDAD', 'FALSA', 'manual'].includes(current) ? current : 'VERDAD';
    return sel;
  }

  parseBulkQuestions(raw) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split('|');
        const text = parts[0].trim();
        let truth = 'VERDAD';
        if (parts[1]) {
          const flag = parts[1].trim().toUpperCase().replace('Í', 'I');
          if (flag === 'FALSA' || flag === 'FALSO' || flag === 'F' || flag === 'FALSE') truth = 'FALSA';
          else if (flag === 'MANUAL' || flag === 'M') truth = 'manual';
          else truth = 'VERDAD';
        }
        return { id: uid('q'), text, truth };
      })
      .filter((q) => q.text.length > 0);
  }

  // ---- TAB 4: AUDIO, VOLÚMENES Y VOCES ----
  renderAudioTab() {
    const host = document.getElementById('tab-audio');
    const s = this.store.state;
    const status = this.sound.getStatusSnapshot();
    host.replaceChildren();

    const makeRange = (id, label, key) => {
      const valSpan = el('span', { text: `${Math.round(s.audio[key] * 100)}%`, style: 'text-align:right; font-variant-numeric:tabular-nums;' });
      const input = el('input', {
        type: 'range',
        id,
        min: '0',
        max: '1',
        step: '0.05',
        value: String(s.audio[key]),
        oninput: (e) => {
          const v = Number(e.target.value);
          valSpan.textContent = `${Math.round(v * 100)}%`;
          this.store.update((st) => { st.audio[key] = v; });
          this.sound.updateConfig({ [key]: v });
        },
      });
      return el('div', { class: 'range-row' }, [
        el('label', { for: id, text: label }),
        input,
        valSpan,
      ]);
    };

    const fsVol = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Mezclador de Estudio' }),
      makeRange('vol-music', 'Música / Tensión', 'musicVolume'),
      makeRange('vol-sfx', 'Efectos SFX', 'sfxVolume'),
      makeRange('vol-voice', 'Voces (Fish Audio)', 'voiceVolume'),
    ]);

    const voiceRows = el('div', { style: 'display:flex; flex-direction:column; gap:8px;' });
    Object.entries(VOICE_LABELS).forEach(([key, label]) => {
      const st = status[key]?.status || 'pending';
      const badgeClass = st === 'custom' ? 'status-dot--custom' : (st === 'ok' ? 'status-dot--ok' : 'status-dot--missing');
      const badgeText = st === 'custom' ? 'Custom' : (st === 'ok' ? 'Studio MP3' : 'Fallback');
      voiceRows.appendChild(el('div', { class: 'audio-cue-row' }, [
        el('span', { text: label, style: 'font-size:0.88rem; font-weight:600;' }),
        el('span', { class: `status-dot ${badgeClass}`, text: badgeText }),
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--blue',
          text: 'Probar',
          onclick: () => this.sound.playOneShot(key),
        }),
        el('label', { class: 'h-btn', style: 'cursor:pointer;' }, [
          'Subir MP3',
          el('input', {
            type: 'file',
            accept: 'audio/*',
            class: 'visually-hidden',
            onchange: async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                await this.sound.setCustomAudioFile(key, f);
                this.renderAudioTab();
                this.onToast(`Audio personalizado cargado para ${label}`);
              } catch {
                this.onToast('No se pudo leer el archivo de audio');
              }
            },
          }),
        ]),
      ]));
    });

    const fsVoices = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Audios Originales del Programa y Reemplazo Local' }),
      voiceRows,
    ]);

    const sfxButtons = [
      ['Intro TV', 'INTRO'],
      ['Pregunta Nivel 1', 'questionHit'],
      ['Suspenso', 'SUSPENSE'],
      ['VERDAD', 'VERDAD'],
      ['Pregunta Final VERDAD', 'verdadFinal'],
      ['FALSA', 'FALSA'],
      ['Botón Rojo', 'BOTON_ROJO'],
      ['Nivel Superado', 'LEVEL_COMPLETE'],
      ['Aplausos', 'APPLAUSE'],
      ['Silenciar Todo', 'STOP_ALL'],
    ];

    const fsSfx = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Prueba de Efectos y Cues Originales' }),
      el('div', { style: 'display:flex; flex-wrap:wrap; gap:8px;' },
        sfxButtons.map(([label, cue]) =>
          el('button', {
            type: 'button',
            class: 'h-btn',
            text: label,
            onclick: () => this.sound.playCue(cue),
          })
        )
      ),
    ]);

    const voices = this.sound.getSpanishVoices();
    const voiceSelect = el('select', {
      id: 'ed-presenter-voice',
      onchange: (e) => {
        this.store.update((st) => { st.audio.presenterVoiceName = e.target.value; });
        this.sound.updateConfig({ presenterVoiceName: e.target.value });
      },
    }, [
      el('option', { value: '', text: 'Auto (voz masculina en español recomendada)' }),
      ...voices.map((v) => el('option', { value: v.name, text: `${v.name} (${v.lang})` })),
    ]);
    voiceSelect.value = s.audio.presenterVoiceName || '';

    const fsPresenter = el('fieldset', { class: 'editor-fieldset' }, [
      el('legend', { text: 'Voz del Presentador (Lee nombre y preguntas)' }),
      el('div', { class: 'field' }, [
        el('label', { for: 'ed-presenter-voice', text: 'Voz instalada en este dispositivo' }),
        voiceSelect,
      ]),
      el('div', { class: 'field-row' }, [
        el('div', { class: 'range-row', style: 'grid-template-columns:100px 1fr 48px;' }, [
          el('label', { for: 'ed-pitch', text: 'Tono grave' }),
          el('input', {
            type: 'range',
            id: 'ed-pitch',
            min: '0.55',
            max: '1.15',
            step: '0.02',
            value: String(s.audio.presenterPitch ?? 0.82),
            oninput: (e) => {
              const v = Number(e.target.value);
              e.target.nextSibling.textContent = v.toFixed(2);
              this.store.update((st) => { st.audio.presenterPitch = v; });
              this.sound.updateConfig({ presenterPitch: v });
            },
          }),
          el('span', { text: Number(s.audio.presenterPitch ?? 0.82).toFixed(2) }),
        ]),
        el('div', { class: 'range-row', style: 'grid-template-columns:100px 1fr 48px;' }, [
          el('label', { for: 'ed-rate', text: 'Velocidad' }),
          el('input', {
            type: 'range',
            id: 'ed-rate',
            min: '0.7',
            max: '1.15',
            step: '0.02',
            value: String(s.audio.presenterRate ?? 0.9),
            oninput: (e) => {
              const v = Number(e.target.value);
              e.target.nextSibling.textContent = v.toFixed(2);
              this.store.update((st) => { st.audio.presenterRate = v; });
              this.sound.updateConfig({ presenterRate: v });
            },
          }),
          el('span', { text: Number(s.audio.presenterRate ?? 0.9).toFixed(2) }),
        ]),
      ]),
      el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, [
        el('button', {
          type: 'button',
          class: 'h-btn h-btn--blue',
          text: '🎤 Probar nombre y pregunta',
          onclick: () => {
            const name = (this.store.state.contestant || 'Invitado Estrella').trim();
            const q = this.store.state.questions[0]?.text || '¿Has dicho toda la verdad?';
            this.sound.speakPresenter(`Esta noche, en el sillón rojo... ${name}. Pregunta número 1. ${q}`);
          },
        }),
      ]),
      el('details', { style: 'margin-top:4px; font-size:0.84rem; color:var(--text-secondary);' }, [
        el('summary', { style: 'cursor:pointer; font-weight:700;', text: 'Opcional: Conectar tu Fish Audio API Key (para voz de estudio clonada en vivo)' }),
        el('div', { class: 'field-row', style: 'margin-top:10px;' }, [
          el('div', { class: 'field' }, [
            el('label', { for: 'ed-fish-key', text: 'Fish Audio API Key (solo local)' }),
            el('input', {
              type: 'text',
              id: 'ed-fish-key',
              value: s.audio.fishApiKey || '',
              placeholder: 'sk-...',
              autocomplete: 'off',
              oninput: (e) => {
                this.store.update((st) => { st.audio.fishApiKey = e.target.value; });
                this.sound.updateConfig({ fishApiKey: e.target.value });
              },
            }),
          ]),
          el('div', { class: 'field' }, [
            el('label', { for: 'ed-fish-vid', text: 'Voice ID (referencia)' }),
            el('input', {
              type: 'text',
              id: 'ed-fish-vid',
              value: s.audio.fishVoiceId || '',
              placeholder: 'ID de voz en Fish Audio',
              autocomplete: 'off',
              oninput: (e) => {
                this.store.update((st) => { st.audio.fishVoiceId = e.target.value; });
                this.sound.updateConfig({ fishVoiceId: e.target.value });
              },
            }),
          ]),
        ]),
      ]),
    ]);

    host.append(fsVol, fsPresenter, fsVoices, fsSfx);
  }
}
