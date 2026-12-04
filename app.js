/* Logemys · prototipo 0.0.5 · © 2026 Arlington Fernando Martínez Quintero. Todos los derechos reservados. */
'use strict';
(function () {
  const KEY = 'logemys.v1';
  const app = document.getElementById('app');
  let C = null;          // catálogo
  let D = null;          // datos del usuario
  let IDX = {};          // id de carta → { card, mazo, tipo }
  let tmp = null;        // estado temporal de un flujo (registro, revisión, configuración)

  /* ---------- utilidades ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const hoy = () => fmt(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const hora = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  const seg = h => { const [a, b, c] = h.split(':').map(Number); return a * 3600 + b * 60 + c; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const fechaLarga = s => parse(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
  function isoWeek(s) {
    const t = parse(s); const day = (t.getDay() + 6) % 7; t.setDate(t.getDate() - day + 3);
    const y = t.getFullYear(); const jan4 = new Date(y, 0, 4);
    const w = 1 + Math.round(((t - jan4) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
    return y + '-W' + pad(w);
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  /* ---------- almacenamiento ---------- */
  function nuevo() {
    return { version: 1, perfil: null, registros: [], revisiones: [], semanas: [],
      racha: { dias: 0, escudos: 0, ultimo: null, pausa: false, protegidos: [], hitos7: 0 }, retos: [], exportado: null,
      checkins: [], checkin_omitido: [], misiones: [], principales: [], libres: [], gemas: { fragmentos: 0, adornos: [], equipado: null }, visto: {}, datos_personales: null, descubiertas: [], rutas: {}, rutinas: [] };
  }
  // Completa campos de versiones anteriores sin perder datos.
  function migrar(x) { const b = nuevo(); Object.keys(b).forEach(k => { if (x[k] === undefined) x[k] = b[k]; });
    (x.principales || []).forEach(m => { if (m.id === 'MP-INI' && m.meta !== 7) { m.meta = 7; if (m.completada) { m.premio_dado = true; m.completada = false; } } }); x.gemas = Object.assign(b.gemas, x.gemas); x.racha = Object.assign(b.racha, x.racha); return x; }
  function load() { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(D)); return true; }
    catch (e) { toast('No se pudo guardar en este celular. Exporta una copia.'); return false; }
  }

  /* ---------- catálogo ---------- */
  function indexar() {
    IDX = {};
    C.mazos.forEach(m => {
      m.principal.forEach(c => IDX[c.id] = { card: c, mazo: m, tipo: 'P' });
      m.situacion.forEach(c => IDX[c.id] = { card: c, mazo: m, tipo: 'S' });
    });
    C.revision.estabilidad.concat(C.revision.opcionales).forEach(m =>
      m.opciones.forEach(c => IDX[c.id] = { card: c, mazo: m, tipo: 'R' }));
  }
  const sufijo = id => id.split('-').pop();                 // "SAL-SUE-P2" → "P2"
  const mazoDim = m => m.dimension || m.id.split('-')[0];

  /* ---------- identificador de probador ---------- */
  const ALFA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';           // sin O/0, I/1/L
  function generarId(apodo) {
    const base = apodo.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PROB';
    let r = ''; const buf = new Uint32Array(4);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(buf) : buf.forEach((_, i) => buf[i] = Math.random() * 1e9);
    buf.forEach(n => r += ALFA[n % ALFA.length]);
    return base + '-' + r;
  }

  /* ---------- consultas sobre registros ---------- */
  const regDe = f => D.registros.find(r => r.fecha === f);
  const tiene = (r, id) => r.cartas.some(c => c.carta === id);
  function principal(r, mazoId) {
    const c = r.cartas.find(c => c.mazo === mazoId && IDX[c.carta] && IDX[c.carta].tipo === 'P');
    return c ? IDX[c.carta].card : null;
  }
  const ventana = (fin, dias) => { const ini = addDays(fin, -(dias - 1)); return D.registros.filter(r => r.fecha >= ini && r.fecha <= fin); };
  const ultimaRevision = () => D.revisiones.length ? D.revisiones[D.revisiones.length - 1] : null;
  function respuestaRev(mazoId) {
    for (let i = D.revisiones.length - 1; i >= 0; i--) {
      const c = D.revisiones[i].cartas.find(x => x.mazo === mazoId);
      if (c) return IDX[c.carta] ? IDX[c.carta].card : null;
    }
    return null;
  }
  // Estado más frecuente; en empate, el de menor valor (el peor).
  function modal(regs, mazoId, filtro) {
    const cnt = {};
    regs.forEach(r => { if (filtro && !filtro(r)) return; const p = principal(r, mazoId); if (p) cnt[p.id] = (cnt[p.id] || 0) + 1; });
    const ids = Object.keys(cnt); if (!ids.length) return null;
    ids.sort((a, b) => cnt[b] - cnt[a] || IDX[a].card.valor - IDX[b].card.valor);
    return IDX[ids[0]].card.estado;
  }

  /* ---------- motor de cálculo (sección 8 de la especificación) ---------- */
  function calcular(fin) {
    const P = C.parametros, regs = ventana(fin, 7), n = regs.length;
    if (!n) return null;
    const edad = diffDays(D.perfil.creado, fin) + 1;
    const escala = edad < 7 ? n / 7 : 1;                    // primera semana: se escala por días registrados
    const vals = id => regs.map(r => principal(r, id)).filter(Boolean).map(c => c.valor);
    const sum = a => a.reduce((x, y) => x + y, 0);
    const hs = P.salud;

    // Salud
    const sueno = clamp(sum(vals('SAL-SUE')) / (hs.horas_sueno_semana * escala), 0, 1);
    const alim = clamp(avg(vals('SAL-COM')) || 0, 0, 1);
    const act = clamp(sum(vals('SAL-ACT')) / (hs.horas_actividad_semana * escala), 0, 1);
    const eS = modal(regs, 'SAL-SUE'), eC = modal(regs, 'SAL-COM'), eE = modal(regs, 'SAL-ANI');
    const eA = modal(regs, 'SAL-ACT', r => !(tiene(r, 'SAL-ACT-P1') && tiene(r, 'SAL-ACT-S3')));
    const combo = (a, b, c) => eS === a && eC === b && eA === c;
    let S = hs.peso_sueno * sueno + hs.peso_alimentacion * alim + hs.peso_actividad * act;
    const S_comb = [];
    if (combo('suficiente', 'saludable', 'regular')) { S += hs.en_plena_forma; S_comb.push('En plena forma'); }
    if (combo('poco', 'mala', 'nula')) { S += hs.colapso; S_comb.push('Colapso'); }
    if (combo('poco', 'saludable', 'regular')) { S += hs.motor_sin_descanso; S_comb.push('Motor sin descanso'); }
    if (combo('suficiente', 'mala', 'nula')) { S += hs.descanso_sedentario; S_comb.push('Descanso sedentario'); }
    S += avg(vals('SAL-ANI')) || 0;
    const cons = (D.perfil.consentimientos || {}).sensibles;
    const sus = cons ? respuestaRev('SAL-SUS') : null, che = cons ? respuestaRev('SAL-CHE') : null;
    if (sus) S += hs.sustancias[sus.estado] || 0;
    if (che && che.estado === 'al_dia') S += hs.chequeos_al_dia;
    if (eE === 'alto' && eS === 'poco') { S += hs.olla_a_presion; S_comb.push('Olla a presión'); }
    if (eE === 'alto' && sus && sus.estado === 'frecuente') { S += hs.valvula_de_escape; S_comb.push('Válvula de escape'); }
    if (eE === 'alto' && eA === 'regular') { S += hs.escudo; S_comb.push('Escudo'); }

    // Vínculos
    const pv = P.vinculos;
    const estadoCarta = (rs, id) => {
      const marc = rs.filter(r => tiene(r, id));
      if (marc.filter(r => tiene(r, 'VIN-CON-P3')).length >= pv.dias_cercano) return 'cercano';
      return marc.length ? 'presente' : 'distante';
    };
    const r28 = ventana(fin, 28);
    let activas = pv.cartas.filter(id => r28.some(r => tiene(r, id)));
    pv.cartas_por_defecto.forEach(id => { if (activas.length < 2 && !activas.includes(id)) activas.push(id); });
    const estV = activas.map(id => estadoCarta(regs, id));
    let V = avg(estV.map(e => pv.valores[e]));
    const V_comb = [];
    if (estV.filter(e => e === 'cercano').length >= 2) { V += pv.red_de_apoyo; V_comb.push('Red de apoyo'); }
    if (estV.every(e => e === 'distante') && regs.some(r => tiene(r, 'VIN-CON-P1') && !tiene(r, 'VIN-CON-S1'))) { V += pv.isla; V_comb.push('Isla'); }
    const prev = ventana(addDays(fin, -7), 7);
    if (prev.length && activas.some((id, i) => estadoCarta(prev, id) === 'distante' && estV[i] !== 'distante')) { V += pv.puente; V_comb.push('Puente'); }

    // Estabilidad
    const pe = P.estabilidad;
    const rv = {}; C.revision.estabilidad.forEach(m => rv[m.id] = respuestaRev(m.id));
    const sinE = Object.values(rv).every(x => !x);
    let E = avg(C.revision.estabilidad.map(m => rv[m.id] ? rv[m.id].valor : pe.valor_sin_respuesta));
    const E_comb = [], suf = id => rv[id] ? sufijo(rv[id].id) : null;
    if (suf('ESB-GAS') === 'P1' && suf('ESB-DEU') === 'P1') { E += pe.bola_de_nieve; E_comb.push('Bola de nieve'); }
    if (['P1', 'P2'].includes(suf('ESB-ING')) && suf('ESB-AHO') === 'P1') { E += pe.cuerda_floja; E_comb.push('Cuerda floja'); }
    if (suf('ESB-AHO') === 'P3') { E += pe.colchon; E_comb.push('Colchón'); }
    if (suf('ESB-GAS') === 'P3' && suf('ESB-ING') === 'P3') { E += pe.viento_a_favor; E_comb.push('Viento a favor'); }

    // Propósito
    const pp = P.proposito;
    const porDias = d => { let v = pp.dias_carta[0][1]; pp.dias_carta.forEach(([min, val]) => { if (d >= min) v = val; }); return v; };
    const meta = D.perfil.ruta_proposito === 'explorar' ? pp.meta_explorando : pp.meta_con_destino;
    const aprend = porDias(regs.filter(r => tiene(r, 'PRO-MET-S7')).length);
    const avance = avg(vals('PRO-MET')) || pp.dias_carta[0][1];
    const disf = porDias(regs.filter(r => tiene(r, 'PRO-MET-S9')).length);
    let Pr = avg([meta, aprend, avance, disf]);
    const P_comb = [];
    if (regs.some(r => tiene(r, 'PRO-MET-S12'))) { Pr += pp.rumbo_fijo; P_comb.push('Rumbo fijo'); }
    if (regs.filter(r => tiene(r, 'PRO-MET-P1') && !tiene(r, 'PRO-MET-S4')).length >= pp.dias_piloto) { Pr += pp.piloto_automatico; P_comb.push('Piloto automático'); }
    const r14 = ventana(fin, pp.dias_pausa);
    if (edad >= pp.dias_pausa && r14.length >= 7 && !r14.some(r => tiene(r, 'PRO-MET-P2') || tiene(r, 'PRO-MET-P3'))) { Pr += pp.sueno_en_pausa; P_comb.push('Sueño en pausa'); }

    const [lo, hi] = P.rango_necesidad;
    const N = { S: clamp(S, lo, hi), V: clamp(V, lo, hi), E: clamp(E, lo, hi), P: clamp(Pr, lo, hi) };
    const Mobj = 100 * Math.pow(N.S * N.V * N.E * N.P, 0.25);
    const semana = isoWeek(fin);
    const ant = D.semanas.filter(s => s.semana < semana).pop();
    const M = ant ? ant.M + P.suavizado_moral * (Mobj - ant.M) : Mobj;
    const puntaje = Math.round((0.5 + M / 100) * P.patrimonio);
    const calma = clamp(1 + (avg(vals('SAL-ANI')) || 0) / 0.06, 0, 1);
    return { semana, fecha: fin, S: N.S, V: N.V, E: N.E, P: N.P, Mobj, M, puntaje, sinE, dias: n, comp: { sueno, alimentacion: alim, actividad: act, calma },
      combinaciones: S_comb.concat(V_comb, E_comb, P_comb), anterior: ant || null };
  }
  function actualizarSemana() {
    const res = calcular(hoy()); if (!res) return null;
    const fila = { semana: res.semana, fecha: res.fecha, S: +res.S.toFixed(3), V: +res.V.toFixed(3), E: +res.E.toFixed(3), P: +res.P.toFixed(3),
      M: +res.M.toFixed(2), puntaje: res.puntaje, dias: res.dias, combinaciones: res.combinaciones, version_catalogo: C.version };
    const i = D.semanas.findIndex(s => s.semana === res.semana);
    if (i >= 0) D.semanas[i] = fila; else D.semanas.push(fila);
    D.semanas.sort((a, b) => a.semana < b.semana ? -1 : 1);
    return res;
  }

  /* ---------- racha ---------- */
  function rachaVigente() {
    const R = D.racha; if (!R.ultimo) return { dias: 0, rota: false };
    const gap = diffDays(R.ultimo, hoy()) - 1;
    if (gap <= 0 || R.pausa || gap <= R.escudos) return { dias: R.dias, rota: false };
    return { dias: 0, rota: true };
  }
  function avanzarRacha(f) {
    const R = D.racha, PR = C.parametros.racha, out = { escudoGanado: false, escudosUsados: 0 };
    if (R.ultimo === f) return out;
    if (!R.ultimo) R.dias = 1;
    else {
      const gap = diffDays(R.ultimo, f) - 1;
      if (gap <= 0 || R.pausa) R.dias += 1;
      else if (gap <= R.escudos) { R.escudos -= gap; R.dias += 1; out.escudosUsados = gap; for (let k = 1; k <= gap; k++) R.protegidos.push(addDays(R.ultimo, k)); }
      else R.dias = 1;
    }
    R.ultimo = f;
    if (R.dias % PR.dias_por_escudo === 0) R.hitos7 = (R.hitos7 || 0) + 1;
    if (R.dias % PR.dias_por_escudo === 0 && R.escudos < PR.max_escudos) { R.escudos += 1; out.escudoGanado = true; }
    return out;
  }

  /* ---------- patrones, retos y mensajes ---------- */
  function patronesActivos(fin) {
    const u = C.parametros.umbral_patron, dias = [];
    for (let i = 0; i < u; i++) { const r = regDe(addDays(fin, -i)); if (!r) return []; dias.push(r); }
    const out = [];
    C.mazos.forEach(m => m.situacion.forEach(s => {
      if (s.efecto === 'patron' && dias.every(r => tiene(r, s.id)) && C.mensajes_patron[s.id]) out.push(s.id);
    }));
    return out;
  }
  function hash(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }

  /* ---------- misiones: franjas, check-in, secundarias y principal ---------- */
  const horaActual = () => (typeof window.LOGEMYS_HORA === 'number' ? window.LOGEMYS_HORA : new Date().getHours());
  function franjaDe(h) { const x = h < 5 ? h + 24 : h; return C.franjas.find(f => x >= f.desde && x < f.hasta) || C.franjas[C.franjas.length - 1]; }
  const franjaActual = () => franjaDe(horaActual());
  const idxFranja = id => C.franjas.findIndex(f => f.id === id);
  const checkinDe = f => D.checkins.find(c => c.fecha === f);
  function ultimoRegistro(f) { for (let i = D.registros.length - 1; i >= 0; i--) { const r = D.registros[i]; if (r.fecha <= f) return diffDays(r.fecha, f) <= 1 ? r : null; } return null; }
  const PM = () => C.parametros.misiones;
  const destinoTxt = () => D.perfil.destino && D.perfil.ruta_proposito !== 'explorar' ? D.perfil.destino.charAt(0).toLowerCase() + D.perfil.destino.slice(1) : PM().destino_por_defecto;
  const conDestino = t => String(t || '').replace('{destino}', destinoTxt());
  const misionPorId = id => C.misiones_secundarias.find(m => m.id === id) || {};

  // Evalúa el disparador de una misión. Devuelve el bono (0 = no aplica; null = misión general).
  function evaluarSi(si, ctx) {
    if (!si) return null;
    if (si.o) { let mejor = 0; si.o.forEach(x => { const v = evaluarSi(x, ctx); if (v && v > mejor) mejor = v; }); return mejor; }
    const P = PM();
    if (si.checkin) return ctx.checkin && ctx.checkin.estado === si.checkin ? P.bono_checkin : 0;
    if (si.carta && si.ultimo) return ctx.ultimo && tiene(ctx.ultimo, si.carta) ? P.bono_condicion : 0;
    if (si.carta) return ctx.regs.filter(r => tiene(r, si.carta)).length >= si.dias ? P.bono_condicion : 0;
    if (si.dim_baja) return ctx.frena === si.dim_baja ? P.bono_condicion : 0;
    if (si.aprende) return aprendizajesComida().some(a => a.id === si.aprende) ? P.bono_condicion + 1 : 0;
    if (si.revision) { const x = IDX[si.revision]; const r = x ? respuestaRev(x.mazo.id) : null; return r && r.id === si.revision ? P.bono_condicion : 0; }
    if (si.sin_revision) return !ultimaRevision() ? P.bono_condicion : 0;
    if (si.ruta) return D.perfil.ruta_proposito === si.ruta ? P.bono_condicion : 0;
    return 0;
  }
  // Aprendizaje: más misiones del tipo que el usuario cumple; menos de las que ignora.
  function aprendizaje(m, fecha) {
    const P = PM(), desde = addDays(fecha, -14), hist = D.misiones.filter(x => x.fecha >= desde && x.fecha < fecha);
    const hechas = hist.filter(x => x.hecha && misionPorId(x.id).tag === m.tag).length;
    const ignoradas = hist.filter(x => x.id === m.id && !x.hecha).length;
    return Math.min(P.max_aprendizaje, hechas) - Math.min(P.max_aprendizaje, ignoradas);
  }

  // Puerta única para elegir misiones (v1: motor de reglas; v2: Gemys con IA, mismo contrato).
  function generarMision(ctx) { return motorReglas(ctx); }
  function motorReglas(ctx) {
    const P = PM(), orden = ctx.resultado ? ['S', 'V', 'E', 'P'].sort((a, b) => ctx.resultado[a] - ctx.resultado[b]) : ['S', 'V', 'E', 'P'];
    const ayer = D.misiones.filter(x => x.fecha === addDays(ctx.fecha, -1)).map(x => x.id);
    const hoyYa = D.misiones.filter(x => x.fecha === ctx.fecha && x.franja !== ctx.franja).map(x => x.id);
    const cand = [];
    C.misiones_secundarias.filter(m => m.franja === ctx.franja && !ayer.includes(m.id) && !hoyYa.includes(m.id) && (!m.ruta || rutaActiva(m.ruta))).forEach(m => {
      const b = evaluarSi(m.si, ctx); if (b === 0) return;
      const bonoRuta = m.ruta ? rutaDef(m.ruta).bono_eleccion : 0;
      cand.push({ id: m.id, puntos: P.bono_dimension[orden.indexOf(m.dimension)] + (b || 0) + bonoRuta + aprendizaje(m, ctx.fecha), azar: hash(ctx.fecha + m.id) });
    });
    cand.sort((x, y) => y.puntos - x.puntos || x.azar - y.azar);
    const opciones = cand.slice(0, P.opciones).map(c => c.id);
    return { id: opciones[0] || null, opciones };
  }
  function contextoMision(f, franja) {
    const res = D.registros.length ? (calcular(f) || calcular(addDays(f, -1))) : null;
    const frena = res ? ['S', 'V', 'E', 'P'].filter(k => !(k === 'E' && res.sinE)).sort((a, b) => res[a] - res[b])[0] : null;
    return { fecha: f, franja, resultado: res, frena, checkin: checkinDe(f), ultimo: ultimoRegistro(f), regs: ventana(f, 7) };
  }
  // Crea las misiones de las franjas ya abiertas; rehace la de la mañana si el check-in llegó después.
  function asegurarMisiones() {
    const f = hoy(), act = idxFranja(franjaActual().id), chk = checkinDe(f);
    let cambio = false;
    C.franjas.forEach((fr, i) => {
      if (i !== act) return;
      let m = D.misiones.find(x => x.fecha === f && x.franja === fr.id);
      if (m && !m.hecha && chk && !m.con_checkin && fr.id === 'manana') { D.misiones.splice(D.misiones.indexOf(m), 1); m = null; }
      if (m) return;
      const g = generarMision(contextoMision(f, fr.id));
      if (!g.id) return;
      D.misiones.push({ fecha: f, franja: fr.id, id: g.id, opciones: g.opciones, hecha: false, con_checkin: !!chk, cambios: 0 });
      cambio = true;
    });
    if (cambio) save();
  }
  // Misiones dinámicas: solo se ve la de la franja actual; las anteriores sin marcar vencen y quedan registradas.
  function misionesVisibles() {
    const f = hoy(), fr = franjaActual().id, todas = D.misiones.filter(x => x.fecha === f);
    const vis = todas.filter(x => x.franja === fr && !x.hecha);
    return { vis, hechas: todas.filter(x => x.hecha).length + D.rutinas.filter(r => r.fecha === f && r.hecha).length };
  }
  const vencida = x => !x.hecha && (x.fecha < hoy() || idxFranja(x.franja) < idxFranja(franjaActual().id));
  const rutinaDef = id => (C.rutinas || []).find(r => r.id === id) || {};
  // Gemys aprende de las comidas: cuenta situaciones repetidas en las últimas semanas.
  function aprendizajesComida() {
    const CR = C.comida_rapida; if (!CR) return [];
    const desde = addDays(hoy(), -(CR.ventana_aprendizaje - 1)), cnt = {};
    D.rutinas.filter(r => r.fecha >= desde && r.detalle).forEach(r => r.detalle.sits.forEach(id => {
      const x = CR.situaciones.find(z => z.id === id); if (x && x.aprende) cnt[x.aprende] = (cnt[x.aprende] || 0) + 1;
    }));
    return Object.keys(cnt).filter(k => cnt[k] >= CR.umbral).map(k => Object.assign({ id: k, n: cnt[k] }, CR.aprendizajes[k])).sort((a, b) => b.n - a.n);
  }
  function comidasHoy() { return D.rutinas.filter(r => r.fecha === hoy() && r.detalle && r.detalle.tipo).map(r => C.comida_rapida.tipos.find(t => t.id === r.detalle.tipo)).filter(Boolean); }
  function asegurarRutina() {
    const f = hoy(), fr = franjaActual().id, def = (C.rutinas || []).find(r => r.franja === fr);
    if (!def) return null;
    let r = D.rutinas.find(x => x.fecha === f && x.id === def.id);
    if (!r) { r = { fecha: f, franja: fr, id: def.id, hecha: false }; D.rutinas.push(r); save(); }
    return r;
  }
  // Pendientes del día para el sondeo final: misiones y rutinas sin marcar (incluidas las vencidas).
  const pendientesHoy = () => D.misiones.filter(m => m.fecha === hoy() && !m.hecha).map(m => ({ tipo: 'm', ref: m, emoji: misionPorId(m.id).emoji, texto: conDestino(misionPorId(m.id).texto) }))
    .concat(D.rutinas.filter(r => r.fecha === hoy() && !r.hecha).map(r => ({ tipo: 'r', ref: r, emoji: rutinaDef(r.id).emoji, texto: rutinaDef(r.id).confirmar || rutinaDef(r.id).texto })));
  const horaTxt = h => h === 12 ? '12 m.' : h > 12 ? (h - 12) + ' p. m.' : h + ' a. m.';
  function marcarMision(m) {
    const g = D.gemas, P = PM();
    m.hecha = !m.hecha;
    g.fragmentos = Math.max(0, g.fragmentos + (m.hecha ? P.fragmentos_por_mision : -P.fragmentos_por_mision));
    save(); revisarPrincipal();
  }
  function cambiarMision(m) {
    const ops = m.opciones || [m.id]; if (ops.length < 2 || m.hecha) return;
    m.id = ops[(ops.indexOf(m.id) + 1) % ops.length]; m.cambios = (m.cambios || 0) + 1; save();
  }

  // Misión principal: una por semana, según la dimensión (o el componente de Salud) que más frena.
  function asegurarPrincipal() {
    const f = hoy(), sem = isoWeek(f);
    let mp = D.principales.find(x => x.semana === sem);
    if (mp) return mp;
    let def;
    const res = D.registros.length >= 3 ? (calcular(f) || calcular(addDays(f, -1))) : null;
    const tutorialHecho = D.principales.some(x => x.id === 'MP-INI' && x.completada);
    const rutaOn = (C.rutas || []).find(r => rutaActiva(r.id));
    if (!tutorialHecho && D.principales.filter(x => x.id === 'MP-INI').length < 2) def = C.misiones_principales.find(x => x.id === 'MP-INI');
    else if (rutaOn) {
      const arbol = C.misiones_principales.filter(x => x.ruta === rutaOn.id);
      def = arbol[D.principales.filter(x => principalDef(x).ruta === rutaOn.id).length % arbol.length];
    }
    else if (!res) def = C.misiones_principales.find(x => x.id === 'MP-ACT');
    else {
      const frena = ['S', 'V', 'E', 'P'].filter(k => !(k === 'E' && res.sinE)).sort((a, b) => res[a] - res[b])[0];
      if (frena === 'S') {
        const comp = Object.keys(res.comp).sort((a, b) => res.comp[a] - res.comp[b])[0];
        def = C.misiones_principales.find(x => x.componente === comp);
      } else def = C.misiones_principales.find(x => x.dimension === frena);
      def = def || C.misiones_principales.find(x => x.id === 'MP-VIN');
    }
    const lunes = addDays(f, -((parse(f).getDay() + 6) % 7)), restantes = diffDays(f, addDays(lunes, 6)) + 1;
    const n = def.meta.tipo === 'registros' ? Math.min(def.meta.n, restantes) : def.meta.n;
    mp = { semana: sem, id: def.id, meta: n, inicio: f, completada: false };
    D.principales.push(mp); save();
    return mp;
  }
  const principalDef = mp => C.misiones_principales.find(x => x.id === mp.id) || {};
  function progresoPrincipal(mp) {
    const def = principalDef(mp), met = def.meta || {};
    const enSemana = x => isoWeek(x.fecha) === mp.semana;
    if (met.tipo === 'registros') return D.registros.filter(enSemana).length;
    if (met.tipo === 'tutorial') return pasosTutorial().filter(p => p.hecho).length;
    const libreDia = f => def.tag && D.libres.some(l => l.fecha === f && l.tags.includes(def.tag));
    if (met.tipo === 'cartas') {
      const dias = new Set(D.registros.filter(r => enSemana(r) && met.cartas.some(c => tiene(r, c))).map(r => r.fecha));
      D.libres.filter(l => enSemana(l) && libreDia(l.fecha)).forEach(l => dias.add(l.fecha));
      return dias.size;
    }
    if (met.tipo === 'misiones') return D.misiones.filter(x => enSemana(x) && x.hecha && misionPorId(x.id).tag === met.tag).length +
      D.libres.filter(l => enSemana(l) && l.tags.includes(met.tag) && !l.cumplio).length;
    return 0;
  }
  function siguientePaso() {
    const pend = pasosTutorial().filter(p => !p.hecho), manana = horaActual() >= 5 && horaActual() < C.checkin.hasta;
    return pend.find(p => p.id !== 'checkin' || manana) || pend[0];
  }
  function pasosTutorial() {
    const def = C.misiones_principales.find(x => x.id === 'MP-INI'), v = D.visto || {};
    const hecho = { registro: D.registros.length > 0, checkin: D.checkins.length > 0, mision: D.misiones.some(m => m.hecha), extra: D.libres.length > 0,
      revision: D.revisiones.length > 0, perfil: !!v.perfil, resumen: !!v.resumen };
    return (def.pasos || []).map(p => Object.assign({}, p, { hecho: !!hecho[p.id] }));
  }
  const textoPrincipal = mp => conDestino(principalDef(mp).descripcion).replace('{n}', mp.meta);
  // Si se cumplió: fragmentos + el siguiente adorno, una sola vez.
  function revisarPrincipal() {
    const mp = D.principales.find(x => x.semana === isoWeek(hoy()));
    if (!mp || mp.completada || progresoPrincipal(mp) < mp.meta) return null;
    mp.completada = hoy();
    if (mp.premio_dado) { save(); toast('💎 ¡Misión cumplida!'); return mp; }
    D.gemas.fragmentos += PM().fragmentos_por_principal;
    const ad = C.adornos.find(a => !D.gemas.adornos.includes(a.id));
    if (ad) { D.gemas.adornos.push(ad.id); if (!D.gemas.equipado) D.gemas.equipado = ad.id; mp.premio = ad.id; }
    save();
    toast('💎 ¡Misión cumplida! ' + (ad ? 'Gemys ganó: ' + ad.nombre : '+' + PM().fragmentos_por_principal + ' 💠'));
    return mp;
  }

  /* ---------- rutas especiales (p. ej., Cuerpo en equilibrio) e IMC de referencia ---------- */
  function imcInfo() {
    const dp = D.datos_personales, I = C.perfil.imc;
    if (!dp || !dp.peso || !dp.altura) return null;
    const imc = dp.peso / Math.pow(dp.altura / 100, 2);
    const adulto = dp.edad >= I.edad_min;
    return { imc, adulto, rango: adulto ? I.rangos.find(r => imc < r.max) : null };
  }
  const rutaDef = id => (C.rutas || []).find(r => r.id === id);
  // Señales de alimentación que piden cautela: si aparecen, la ruta no se ofrece y se sugiere un profesional.
  function bloqueoRuta(r) {
    const b = r.bloqueo; if (!b) return false;
    return ventana(hoy(), b.ventana).filter(x => b.cartas.some(c => tiene(x, c))).length >= b.dias;
  }
  function elegibleRuta(r) {
    const info = imcInfo();
    if (!info) return { ok: false, motivo: 'sin_datos' };
    if (!info.adulto) return { ok: false, motivo: 'edad' };
    if (bloqueoRuta(r)) return { ok: false, motivo: 'cautela' };
    if (info.rango.id === 'bajo') return { ok: false, motivo: 'bajo' };
    if (!r.requiere.imc_rangos.includes(info.rango.id)) return { ok: false, motivo: 'no_aplica' };
    return { ok: true };
  }
  const rutaActiva = id => { const r = rutaDef(id); return !!(r && D.rutas && D.rutas[id] && D.rutas[id].activa && !bloqueoRuta(r)); };
  const xpMision = m => C.progreso.xp.mision + (m && m.ruta && rutaDef(m.ruta) ? rutaDef(m.ruta).bono_xp : 0);

  /* ---------- progreso: XP, niveles y desbloqueos ---------- */
  function xpTotal() {
    const X = C.progreso.xp;
    return D.registros.length * X.registro + D.checkins.length * X.checkin + D.misiones.filter(m => m.hecha).reduce((a, m) => a + xpMision(misionPorId(m.id)), 0) +
      D.libres.filter(l => l.premiada).length * X.libre + D.principales.filter(m => m.completada).length * X.principal +
      D.revisiones.length * X.revision + (D.racha.hitos7 || 0) * X.racha7 + D.rutinas.filter(r => r.hecha).reduce((a, r) => a + (rutinaDef(r.id).xp || 0), 0);
  }
  const umbralNivel = n => C.progreso.base_nivel / 2 * n * (n - 1);      // XP para llegar al nivel n (1→0, 2→50, 3→150…)
  function nivelXP(xp) {
    const max = C.progreso.nivel_max || 99;
    let n = 1; while (n < max && xp >= umbralNivel(n + 1)) n++;
    return { n, xp, desde: umbralNivel(n), hasta: n >= max ? Math.max(xp, umbralNivel(n)) + 1 : umbralNivel(n + 1), max: n >= max };
  }
  // Habilidades: cada dimensión tiene habilidades base y otras que se habilitan con datos del perfil.
  // Suben con misiones, misiones extra, rutinas y cartas del registro diario.
  const habilitada = h => !h.desbloqueo || (h.desbloqueo.valores || []).includes((D.perfil || {})[h.desbloqueo.perfil]);
  function habilidades() {
    const H = C.progreso.habilidad;
    return C.habilidades.map(h => {
      const F = h.fuentes || {}, tags = F.tags || [], mis = F.misiones || [], lib = F.libres || [], car = F.cartas || [];
      let xp = 0;
      D.misiones.filter(m => m.hecha && !m.por_libre).forEach(m => { if (mis.includes(m.id) || tags.includes(misionPorId(m.id).tag)) xp += H.xp_por_mision; });
      D.libres.forEach(l => { if (l.cats.some(c2 => lib.includes(c2)) || l.tags.some(t => tags.includes(t))) xp += H.xp_por_mision; });
      D.rutinas.filter(r => r.hecha).forEach(r => { if (tags.includes(rutinaDef(r.id).tag)) xp += rutinaDef(r.id).xp || 0; });
      D.registros.forEach(r => car.forEach(c2 => { if (tiene(r, c2)) xp += H.xp_por_carta; }));
      let n = 1; while (n < H.max && xp >= H.base / 2 * (n + 1) * n) n++;
      const desde = H.base / 2 * n * (n - 1), hasta = H.base / 2 * (n + 1) * n;
      return Object.assign({}, h, { xp, n, abierta: habilitada(h), pct: n >= H.max ? 100 : Math.round(100 * (xp - desde) / (hasta - desde)) });
    });
  }
  // Habilidad que sube una misión (para mostrar su emoji junto a la misión).
  const habilidadDeMision = d => C.habilidades.find(h => habilitada(h) && h.fuentes && ((h.fuentes.misiones || []).includes(d.id) || (h.fuentes.tags || []).includes(d.tag)));
  const desbloqueado = id => { const d = C.progreso.desbloqueos.find(x => x.id === id); return !!d && d.activo && nivelXP(xpTotal()).n >= d.nivel; };
  // Si el nivel subió desde la última vez, avisa una sola vez.
  function revisarNivel() {
    const n = nivelXP(xpTotal()).n;
    if (!D.nivel_visto) D.nivel_visto = n;
    if (n > D.nivel_visto) {
      D.nivel_visto = n; save();
      const nuevos = C.progreso.desbloqueos.filter(d => d.nivel === n && d.activo).map(d => d.nombre);
      toast('⬆️ ¡Nivel ' + n + '!' + (nuevos.length ? ' Desbloqueaste: ' + nuevos.join(', ') : ''));
    }
  }

  /* ---------- bloques de interfaz de misiones ---------- */
  function bloqueMisiones() {
    const f = hoy(), mp = asegurarPrincipal();
    asegurarMisiones();
    const rut = asegurarRutina();
    const prog = Math.min(progresoPrincipal(mp), mp.meta), pct = Math.round(100 * prog / mp.meta);
    const chk = checkinDe(f), pedirChk = !chk && horaActual() >= 5 && horaActual() < C.checkin.hasta && !D.checkin_omitido.includes(f);
    let html = '<button class="panel mpcard" id="mp"><span class="row between"><span class="small gold-t">💎 Misión de la semana</span><span class="tiny">' + (mp.completada ? '✓ Cumplida' : prog + '/' + mp.meta) + '</span></span>' +
      '<b>' + esc(principalDef(mp).titulo) + '</b><span class="barra-p"><i style="width:' + pct + '%"></i></span>' +
      '<small>' + esc(principalDef(mp).meta.tipo === 'tutorial' && !mp.completada ? 'Siguiente: ' + (siguientePaso() || {}).texto : textoPrincipal(mp)) + '</small></button>';
    if (pedirChk) {
      html += '<div class="panel chk"><p class="small"><b>' + esc(C.checkin.titulo) + '</b> <span class="tiny">· opcional</span></p><div class="chk-ops">' +
        C.checkin.opciones.map(o => '<button class="pill sm2" data-chk="' + o.estado + '">' + o.emoji + ' ' + esc(o.texto) + '</button>').join('') +
        '</div><button class="link tiny" id="chkno">Omitir</button></div>';
    } else {
      const mv = misionesVisibles();
      mv.vis.forEach(m => {
        const d = misionPorId(m.id), puede = !m.hecha && (m.opciones || []).length > 1;
        html += '<div class="panel sec-card' + (m.hecha ? ' ok' : '') + '"><div class="sec"><span class="e" aria-hidden="true">' + esc(d.emoji || '💠') + '</span>' +
          '<span class="t">' + esc(conDestino(d.texto)) + '<small><b class="xp">+' + xpMision(d) + ' XP</b>' + (d.ruta ? ' ' + esc(rutaDef(d.ruta).emoji) : '') + ' · +' + PM().fragmentos_por_mision + ' 💠' +
          (habilidadDeMision(d) ? ' <span title="' + esc(habilidadDeMision(d).nombre) + '">' + habilidadDeMision(d).emoji + '↑</span>' : '') +
          (puede ? ' · <button class="link-in" data-swap="' + m.franja + '">Otra</button>' : '') + '</small></span>' +
          '<button class="pill sm' + (m.hecha ? ' hecho' : '') + '" data-m="' + m.franja + '">' + (m.hecha ? '✓' : 'Hecha') + '</button></div></div>';
      });
      if (rut && !rut.hecha) {
        const rd = rutinaDef(rut.id);
        html += '<div class="panel sec-card rut' + (rut.hecha ? ' ok' : '') + '"><div class="sec"><span class="e" aria-hidden="true">' + esc(rd.emoji) + '</span>' +
          '<span class="t">' + esc(rd.texto) + '<small><b class="xp">+' + rd.xp + ' XP</b> · rutina</small></span>' +
          '<button class="pill sm' + (rut.hecha ? ' hecho' : '') + '" data-rut="' + rut.id + '">' + (rut.hecha ? '✓' : 'Sí') + '</button></div></div>';
      }
      if (!mv.vis.length && (!rut || rut.hecha)) html += '<div class="panel sec-card al-dia"><div class="sec"><span class="e">✨</span><span class="t">Por ahora estás al día.<small>Si hiciste algo más, cuéntalo con «Hice algo extra».</small></span></div></div>';
      const extras = D.libres.filter(l => l.fecha === f).length;
      html += '<div class="row between prox"><span class="tiny">' + (mv.hechas ? '✓ ' + mv.hechas + (mv.hechas === 1 ? ' hecha' : ' hechas') + ' hoy' : '') +
        (extras ? (mv.hechas ? ' · ' : '') + '⭐ ' + extras + (extras === 1 ? ' extra' : ' extras') : '') + '</span>' +
        '<button class="link-in" id="extra">＋ Hice algo extra</button></div>';
    }
    return '<div class="misiones-col">' + html + '</div>';
  }
  function enlazarMisiones(rehacer) {
    const f = hoy();
    app.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
      const m = D.misiones.find(x => x.fecha === f && x.franja === b.dataset.m); if (!m || m.hecha) return;
      marcarMision(m); if (m.hecha) { const h = habilidadDeMision(misionPorId(m.id)); toast('+' + xpMision(misionPorId(m.id)) + ' XP · +' + PM().fragmentos_por_mision + ' 💠' + (h ? ' · ' + h.nombre : '')); } rehacer(); revisarNivel();
    }));
    app.querySelectorAll('[data-rut]').forEach(b => b.addEventListener('click', () => {
      const r = D.rutinas.find(x => x.fecha === f && x.id === b.dataset.rut); if (!r) return;
      if (r.hecha) return;
      if (rutinaDef(r.id).tag === 'comida' && C.comida_rapida) return comidaRapida(r, rehacer);
      r.hecha = true; save(); toast('✓ Listo · +' + rutinaDef(r.id).xp + ' XP'); rehacer(); revisarNivel();
    }));
    app.querySelectorAll('[data-swap]').forEach(b => b.addEventListener('click', () => {
      const m = D.misiones.find(x => x.fecha === f && x.franja === b.dataset.swap); if (m) { cambiarMision(m); rehacer(); }
    }));
    app.querySelectorAll('[data-chk]').forEach(b => b.addEventListener('click', () => {
      const c = C.checkin.opciones.find(o => o.estado === b.dataset.chk);
      D.checkins = D.checkins.filter(x => x.fecha !== f); D.checkins.push({ fecha: f, hora: hora(), estado: c.estado, carta: c.id }); save();
      toast(c.estado === 'agotado' ? 'Gemys te preparó misiones para resistir mejor hoy' : 'Listo, misiones del día'); rehacer();
    }));
    const no = app.querySelector('#chkno');
    if (no) no.addEventListener('click', () => { D.checkin_omitido.push(f); save(); rehacer(); });
    const mpb = app.querySelector('#mp'); if (mpb) mpb.addEventListener('click', resumen);
    const ex = app.querySelector('#extra'); if (ex) ex.addEventListener('click', () => libre(rehacer));
  }

  /* ---------- niveles de gema y avatar ---------- */
  function nivelDe(M) { let n = C.niveles[0]; C.niveles.forEach(x => { if (M >= x.min) n = x; }); return n; }
  function siguienteNivel(M) { return C.niveles.find(x => x.min > M) || null; }
  const puntajeDeM = M => Math.round((0.5 + M / 100) * C.parametros.patrimonio);
  const DIMN = { S: 'Salud', V: 'Vínculos', E: 'Estabilidad', P: 'Propósito' };
  // Gemas escondidas (p. ej., Rubí): aparecen por condiciones especiales del usuario y quedan en su colección.
  function gemaEspecial() {
    const regs = ventana(hoy(), 7);
    const g = (C.gemas_especiales || []).find(x => regs.filter(r => tiene(r, x.condicion.carta) && (!x.condicion.con || tiene(r, x.condicion.con))).length >= x.condicion.dias);
    if (g && D.descubiertas && !D.descubiertas.some(d => d.id === g.id)) { D.descubiertas.push({ id: g.id, fecha: hoy() }); save(); toast('💎 ¡Descubriste una gema escondida: ' + g.nombre + '!'); }
    return g || null;
  }
  function estadoAvatar(sem, reg) {
    const A = C.avatar, hi = A.umbral_alto, lo = A.umbral_bajo;
    const base = nivelDe(sem.M), esp = gemaEspecial(), rubi = !!esp;
    const ultimo = D.registros[D.registros.length - 1];
    // Con sueño solo si durmió poco y aún no se ha activado hoy: se despierta al mediodía, con un check-in con energía,
    // o al cumplir una misión o una misión extra de movimiento o descanso.
    const f0 = hoy(), chk0 = (D.checkins || []).find(c => c.fecha === f0);
    const activo = (D.misiones || []).some(m => m.fecha === f0 && m.hecha && ['movimiento', 'descanso'].includes((misionPorId(m.id) || {}).tag)) ||
      (D.libres || []).some(l => l.fecha === f0 && l.tags.some(t => ['movimiento', 'descanso'].includes(t)));
    const durmioPoco = ultimo && tiene(ultimo, 'SAL-SUE-P1') && (ultimo.fecha === addDays(f0, -1) || (ultimo.fecha === f0 && horaActual() >= 18));
    const dormido = durmioPoco && !activo && !(chk0 && chk0.estado !== 'agotado') && (horaActual() < 12 || horaActual() >= 21);
    const frena = ['S', 'V', 'E', 'P'].filter(k => !(k === 'E' && sem.sinE)).sort((a, b) => sem[a] - sem[b])[0];
    let frase;
    if (!reg) frase = A.frases.sin_registro;
    else if (D.registros.length < 3) frase = A.frases.inicio;
    else if (rubi) frase = esp.frase;
    else if (sem.M >= 60) frase = A.frases.brillando;
    else if (dormido) frase = A.frases.sueno;
    else frase = A.frases[frena];
    return {
      nivel: rubi ? Object.assign({}, esp, { min: base.min }) : base, gemaBase: base, rubi, M: sem.M, frena, frase,
      animo: sem.M >= 60 ? 'feliz' : sem.M >= 45 ? 'bien' : sem.M >= 30 ? 'tranquila' : 'baja',
      dormida: !!dormido, compania: sem.V >= hi, sola: sem.V < lo, rumbo: sem.P >= hi, base: sem.E >= hi ? 'firme' : sem.E < lo ? 'floja' : 'normal',
      brillos: sem.M >= 75 ? 4 : sem.M >= 60 ? 3 : sem.M >= 45 ? 2 : sem.M >= 30 ? 1 : 0,
      adorno: D.gemas ? D.gemas.equipado : null
    };
  }
  function avatarSVG(st, size) {
    const col = st.nivel.color, ink = '#13272A';
    const gem = (fill, extra) => '<g' + (extra || '') + '><polygon points="-42,-14 -24,-40 24,-40 42,-14 0,46" fill="' + fill + '" stroke="rgba(19,39,42,.35)" stroke-width="2" stroke-linejoin="round"/>' +
      '<polygon points="-24,-40 -8,-14 -42,-14" fill="#fff" opacity=".45"/><polygon points="-24,-40 24,-40 8,-14 -8,-14" fill="#fff" opacity=".28"/>' +
      '<polygon points="8,-14 42,-14 0,46" fill="#000" opacity=".12"/><polygon points="-8,-14 8,-14 0,46" fill="#fff" opacity=".12"/></g>';
    let ojos, boca;
    if (st.dormida) { ojos = '<path d="M-17 -2 h9 M8 -2 h9" stroke="' + ink + '" stroke-width="3.2" stroke-linecap="round"/>'; boca = '<ellipse cx="0" cy="14" rx="4" ry="3" fill="' + ink + '"/>'; }
    else if (st.animo === 'feliz') { ojos = '<path d="M-18 -1 q5 -7 10 0 M8 -1 q5 -7 10 0" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; boca = '<path d="M-11 9 Q0 22 11 9" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; }
    else if (st.animo === 'bien') { ojos = '<circle cx="-12" cy="-3" r="4" fill="' + ink + '"/><circle cx="12" cy="-3" r="4" fill="' + ink + '"/>'; boca = '<path d="M-9 10 Q0 18 9 10" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; }
    else if (st.animo === 'tranquila') { ojos = '<circle cx="-12" cy="-3" r="4" fill="' + ink + '"/><circle cx="12" cy="-3" r="4" fill="' + ink + '"/>'; boca = '<path d="M-8 12 Q0 15 8 12" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; }
    else { ojos = '<circle cx="-12" cy="-2" r="3.5" fill="' + ink + '"/><circle cx="12" cy="-2" r="3.5" fill="' + ink + '"/><path d="M-18 -8 l7 -3 M18 -8 l-7 -3" stroke="' + ink + '" stroke-width="2.5" stroke-linecap="round"/>'; boca = '<path d="M-7 14 Q0 10 7 14" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; }
    const estrella = (x, y, r) => '<path d="M' + x + ' ' + (y - r) + ' Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y + r) + ' Q' + x + ' ' + y + ' ' + (x - r) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y - r) + 'Z" fill="#E3C276"/>';
    const pos = [[-56, -44, 7], [54, -52, 6], [62, -18, 5], [-62, -8, 5]];
    const brillos = pos.slice(0, st.brillos).map(p => estrella(p[0], p[1], p[2])).join('');
    const base = st.base === 'firme' ? '<ellipse cx="0" cy="60" rx="40" ry="7" fill="rgba(19,39,42,.18)"/><rect x="-30" y="54" width="60" height="6" rx="3" fill="#C9A24A"/>'
      : st.base === 'floja' ? '<g transform="rotate(-7 0 60)"><ellipse cx="0" cy="62" rx="34" ry="5" fill="none" stroke="rgba(19,39,42,.3)" stroke-width="2" stroke-dasharray="4 4"/></g>'
      : '<ellipse cx="0" cy="60" rx="36" ry="6" fill="rgba(19,39,42,.15)"/>';
    const compania = st.compania ? '<g transform="translate(60 34) scale(.36)">' + gem('#E3C276') + '</g>' : st.sola ? '<circle cx="-62" cy="30" r="10" fill="none" stroke="rgba(19,39,42,.35)" stroke-width="2" stroke-dasharray="3 3"/>' : '';
    const fx = st.adorno === 'corona' ? 30 : 0;
    const rumbo = st.rumbo ? '<path d="M' + fx + ' -40 V-70" stroke="#C9A24A" stroke-width="3" stroke-linecap="round"/><path d="M' + (fx + 1) + ' -70 L' + (fx + 20) + ' -63 L' + (fx + 1) + ' -56Z" fill="#C9A24A"/>' : '';
    const ad = st.adorno;
    const aura = ad === 'aura' ? '<circle cx="0" cy="2" r="58" fill="none" stroke="#E3C276" stroke-width="5" opacity=".55"/><circle cx="0" cy="2" r="66" fill="none" stroke="#E3C276" stroke-width="2" opacity=".35"/>' : '';
    const adorno = ad === 'corona' ? '<path d="M-20 -40 L-22 -60 L-10 -50 L0 -64 L10 -50 L22 -60 L20 -40Z" fill="#E3C276" stroke="#A57A1C" stroke-width="2" stroke-linejoin="round"/><circle cx="0" cy="-48" r="3" fill="#4FB8B5"/>'
      : ad === 'gafas' ? '<circle cx="-12" cy="-3" r="9" fill="rgba(255,255,255,.15)" stroke="' + ink + '" stroke-width="2.5"/><circle cx="12" cy="-3" r="9" fill="rgba(255,255,255,.15)" stroke="' + ink + '" stroke-width="2.5"/><path d="M-3 -4 h6" stroke="' + ink + '" stroke-width="2.5"/>'
      : ad === 'mono' ? '<g transform="translate(-30 -38) rotate(-18)"><path d="M0 0 L-14 -9 L-14 9Z M0 0 L14 -9 L14 9Z" fill="#E36F8F"/><circle r="4" fill="#C44B6E"/></g>' : '';
    const zz = st.dormida ? '<text x="34" y="-46" font-size="16" font-weight="700" fill="#7F8F90">z</text><text x="46" y="-60" font-size="12" font-weight="700" fill="#7F8F90">z</text>' : '';
    return '<svg viewBox="-80 -82 160 152" width="' + size + '" height="' + Math.round(size * 0.95) + '" role="img" aria-label="Tu gema ' + esc(st.nivel.nombre) + '">' +
      aura + base + rumbo + '<g class="cuerpo"' + (st.animo === 'baja' ? ' opacity=".82"' : '') + '>' + gem(col) + ojos + boca + adorno + '</g>' + compania + brillos + zz + '</svg>';
  }
  function botonNivel() {
    const nv = nivelXP(xpTotal()), pct = Math.round(100 * (nv.xp - nv.desde) / (nv.hasta - nv.desde));
    return '<button class="nivbtn" id="nivel" aria-label="Nivel ' + nv.n + ', ver tu progreso"><b>Nivel ' + nv.n + '</b><span class="barra-p"><i style="width:' + (nv.max ? 100 : pct) + '%"></i></span><small>' + (nv.max ? 'Máximo' : (nv.xp - nv.desde) + '/' + (nv.hasta - nv.desde) + ' XP') + ' ›</small></button>';
  }
  function bloqueAvatar(sem, reg, res, frase) {
    const st = estadoAvatar(sem, reg), sig = siguienteNivel(st.M);
    const falta = sig ? Math.max(1, puntajeDeM(sig.min) - sem.puntaje) : 0;
    const d = C.dimensiones.find(x => x.id === st.frena);
    const delta = res && res.anterior ? res.puntaje - res.anterior.puntaje : null;
    return '<div class="panel gemabox">' +
      '<button class="avatar" id="avatar" aria-label="Gemys, tu gema">' + avatarSVG(st, 168) + '</button>' +
      '<p class="burbuja"><span class="quien">Gemys</span>' + esc(frase || st.frase) + '</p>' +
      '<p class="nivel">' + esc(st.nivel.nombre) + (st.rubi ? ' <span class="tiny">· especial</span>' : '') + (delta != null ? ' <span class="delta ' + (delta >= 0 ? 'up' : 'down') + '">' + (delta >= 0 ? '+' : '') + delta + '</span>' : '') + '</p>' +
      '<p class="small muted">' + (sig ? 'Faltan <b>' + falta + '</b> para ' + esc(sig.nombre) : 'Nivel máximo') + ' · ' + sem.puntaje + ' pts' +
        (d && sig ? ' · Frena: <b>' + esc(d.nombre) + '</b>' : '') + '</p></div>';
  }

  /* ---------- exportación ---------- */
  const num = v => v == null || v === '' ? '' : String(v).replace('.', ',');
  const cel = v => { const s = String(v == null ? '' : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = filas => '﻿' + filas.map(f => f.map(cel).join(';')).join('\r\n');
  function csvDiario() {
    const p = D.perfil, h = ['id_probador', 'apodo', 'version_catalogo', 'fecha', 'inicio', 'fin', 'segundos', 'dimension', 'mazo', 'carta', 'tipo', 'valor', 'detalle'];
    const filas = [h];
    D.registros.forEach(r => r.cartas.forEach(c => {
      const x = IDX[c.carta]; const v = x && x.tipo === 'P' ? x.card.valor : '';
      filas.push([p.id_probador, p.apodo, r.version_catalogo, r.fecha, r.inicio, r.fin, r.segundos, x ? mazoDim(x.mazo) : '', c.mazo, c.carta, x ? x.tipo : '', num(v)]);
    }));
    D.revisiones.forEach(r => r.cartas.forEach(c => {
      const x = IDX[c.carta]; const v = x && x.card.valor != null ? x.card.valor : '';
      filas.push([p.id_probador, p.apodo, r.version_catalogo, r.fecha, '', '', '', c.mazo.split('-')[0] === 'ESB' ? 'E' : 'S', c.mazo, c.carta, 'R', num(v)]);
    }));
    D.retos.forEach(t => filas.push([p.id_probador, p.apodo, C.version, t.fecha, '', '', '', '', 'RETO', t.id, 'T', t.cumplido ? 1 : 0, 'v1.1']));
    D.checkins.forEach(c => filas.push([p.id_probador, p.apodo, C.version, c.fecha, c.hora || '', '', '', 'S', 'CHECKIN', c.carta, 'C', '', c.estado]));
    D.misiones.forEach(m => filas.push([p.id_probador, p.apodo, C.version, m.fecha, '', '', '', misionPorId(m.id).dimension || '', 'MISION', m.id, 'M', m.hecha ? 1 : 0, m.franja + (m.cambios ? ' · cambios ' + m.cambios : '') + (m.por_sondeo ? ' · sondeo' : '') + (vencida(m) ? ' · vencida' : '')]));
    D.rutinas.forEach(r => filas.push([p.id_probador, p.apodo, C.version, r.fecha, '', '', '', 'S', 'RUTINA', r.id, 'RT', r.hecha ? 1 : 0, r.franja + (r.por_sondeo ? ' · sondeo' : '') + (vencida(r) ? ' · vencida' : '') + (r.detalle ? ' · ' + r.detalle.tipo + (r.detalle.sits.length ? '+' + r.detalle.sits.join('+') : '') : '')]));
    D.libres.forEach(l => filas.push([p.id_probador, p.apodo, C.version, l.fecha, l.hora, '', '', '', 'LIBRE', l.cats.join('+'), 'L', l.premiada ? 1 : 0, (l.cumplio ? 'cumplió ' + l.cumplio + ' · ' : '') + l.nota]));
    D.principales.forEach(m => filas.push([p.id_probador, p.apodo, C.version, m.inicio, '', '', '', principalDef(m).dimension || '', 'PRINCIPAL', m.id, 'MP', m.completada ? 1 : 0, m.semana + ' · ' + Math.min(progresoPrincipal(m), m.meta) + '/' + m.meta]));
    return csv(filas);
  }
  function csvSemanal() {
    const p = D.perfil, filas = [['id_probador', 'apodo', 'semana', 'fecha_calculo', 'dias_registrados', 'S', 'V', 'E', 'P', 'M', 'nivel', 'puntaje', 'combinaciones', 'version_catalogo']];
    D.semanas.forEach(s => filas.push([p.id_probador, p.apodo, s.semana, s.fecha, s.dias, num(s.S), num(s.V), num(s.E), num(s.P), num(s.M), nivelDe(s.M).nombre, s.puntaje, (s.combinaciones || []).join(' | '), s.version_catalogo]));
    return csv(filas);
  }
  async function compartir(nombre, contenido, tipo) {
    const blob = new Blob([contenido], { type: tipo });
    try {
      const file = new File([blob], nombre, { type: tipo });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Logemys', text: 'Mis datos de Logemys (' + D.perfil.id_probador + ')' });
        D.exportado = hoy(); save(); return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    D.exportado = hoy(); save(); toast('Archivo descargado');
  }
  const nombreArchivo = (suf, ext) => 'logemys_' + D.perfil.id_probador + '_' + hoy() + suf + '.' + ext;

  /* ---------- componentes de interfaz ---------- */
  const carta = (c, on, extra) => '<button type="button" class="carta' + (extra || '') + '" data-id="' + esc(c.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
    '<span class="e" aria-hidden="true">' + esc(c.emoji) + '</span><span class="t">' + esc(c.texto) + '</span></button>';
  const brand = () => '<span class="brand"><i aria-hidden="true"></i>Logemys</span>';
  const prog = (i, n) => '<div class="prog" aria-label="Paso ' + (i + 1) + ' de ' + n + '">' + Array.from({ length: n }, (_, k) => '<span class="' + (k <= i ? 'on' : '') + '"></span>').join('') + '</div>';
  const cara = v => v == null ? '·' : v >= 0.8 ? '😄' : v >= 0.6 ? '🙂' : v >= 0.4 ? '😐' : '😟';
  function render(html) { atras = null; app.innerHTML = '<div class="stack fade" style="flex:1">' + html + '</div>'; window.scrollTo(0, 0); }
  let atras = null;
  function on(sel, ev, fn) {
    app.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn));
    if (sel === '#back' && ev === 'click') { atras = fn; if (!(history.state && history.state.logemys)) history.pushState({ logemys: 1 }, ''); }
  }

  /* ---------- barras globales: superior (contadores) e inferior (menú) ---------- */
  function setAtras(fn) { atras = fn; if (!(history.state && history.state.logemys)) history.pushState({ logemys: 1 }, ''); }
  function barraSuperior() {
    const f = hoy(), res = D.registros.length ? calcular(f) : null, sem = res || (D.semanas.length ? D.semanas[D.semanas.length - 1] : null);
    const gema = sem ? estadoAvatar(sem, regDe(f)).nivel : C.niveles[0], nv = nivelXP(xpTotal()), ra = rachaVigente();
    const mini = '<svg width="24" height="24" viewBox="-50 -50 100 100" aria-hidden="true"><polygon points="-42,-14 -24,-40 24,-40 42,-14 0,46" fill="' + gema.color + '" stroke="rgba(19,39,42,.45)" stroke-width="5" stroke-linejoin="round"/><polygon points="-24,-40 24,-40 8,-14 -8,-14" fill="#fff" opacity=".35"/></svg>';
    return '<div class="topbar">' +
      '<button class="stat-b nivelb" id="nivel" aria-label="Nivel ' + nv.n + ', ' + (nv.xp - nv.desde) + ' de ' + (nv.hasta - nv.desde) + ' XP. Ver tu progreso">' + mini +
        '<span class="nvt"><b>Nv ' + nv.n + '</b><span class="mini-xp"><i style="width:' + (nv.max ? 100 : Math.round(100 * (nv.xp - nv.desde) / (nv.hasta - nv.desde))) + '%"></i></span></span></button>' +
      '<button class="stat-b fuego" id="racha" aria-label="Racha: ' + ra.dias + ' días">🔥 <b>' + ra.dias + '</b>' + (D.racha.pausa ? ' ⏸️' : '') + '</button>' +
      '<button class="stat-b frag" id="gemas" aria-label="Fragmentos: ' + D.gemas.fragmentos + '">💠 <b>' + D.gemas.fragmentos + '</b></button>' +
      '<button class="yo" id="perfil" aria-label="Tu perfil">' + esc((D.perfil.apodo || '?').trim().charAt(0).toUpperCase()) + '</button></div>';
  }
  function navInferior(activo) {
    const f = hoy(), revPend = !ultimaRevision() || diffDays(ultimaRevision().fecha, f) >= 7 || (parse(f).getDay() === 0 && ultimaRevision().fecha !== f);
    const sinCopia = D.registros.length >= 3 && (!D.exportado || diffDays(D.exportado, f) >= 7);
    const it = [['inicio', '🏠', 'Inicio', false], ['revision', '🗓️', 'Revisión', revPend], ['tienda', '💎', 'Tienda', false], ['perfil', '👤', 'Perfil', sinCopia], ['ayuda', '🛟', 'Ayuda', false]];
    return '<nav class="nav-inf" aria-label="Menú principal">' + it.map(x => '<button class="nv' + (x[0] === activo ? ' on' : '') + '" data-nav="' + x[0] + '" aria-label="' + x[2] + '"' + (x[0] === activo ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + x[1] + '</span><small>' + x[2] + '</small>' + (x[3] ? '<i class="badge"></i>' : '') + '</button>').join('') + '</nav>';
  }
  function enlazarBarras(volverA) {
    const ir = { inicio: () => inicio(), revision: () => revision(), tienda: () => tienda(), perfil: () => perfil(), ayuda: () => ayuda(volverA || inicio) };
    on('[data-nav]', 'click', e => { const k = e.currentTarget.dataset.nav; if (ir[k]) ir[k](); });
    on('#nivel', 'click', resumen);
    on('#racha', 'click', () => calendario());
    on('#gemas', 'click', tienda);
    on('#perfil', 'click', () => perfil());
  }

  /* ---------- pantalla 0: bienvenida ---------- */
  function bienvenida() {
    render(
      '<div class="top">' + brand() + '<span class="tiny">Prototipo de prueba</span></div>' +
      '<div class="fan" aria-hidden="true">' +
        '<div class="carta c1"><span class="e">😴</span><span class="t">7 h o más</span></div>' +
        '<div class="carta c2"><span class="e">🧭</span><span class="t">Avancé algo</span></div>' +
        '<div class="carta c3"><span class="e">❤️</span><span class="t">De verdad</span></div></div>' +
      '<h1>Un juego de cartas para mirar tu semana</h1>' +
      '<div class="stack small muted" style="gap:6px">' +
        '<p>🃏 Seis mazos al día, unos 30 segundos.</p>' +
        '<p>📱 Tus respuestas se quedan en este celular.</p>' +
        '<p>🧭 Logemys orienta; no diagnostica ni reemplaza a un profesional.</p></div>' +
      '<div class="spacer"></div>' +
      '<label class="check"><input type="checkbox" id="ok"> <span>Acepto que Logemys guarde mis respuestas en este celular para calcular mi puntaje. Puedo exportarlas o borrarlas cuando quiera.</span></label>' +
      '<p class="err" id="err"></p>' +
      '<button class="btn" id="go">Empezar</button>' +
      '<button class="link small" id="rest">Ya tengo una copia: restaurarla</button>' +
      '<input type="file" id="file" accept=".json,application/json" hidden>');
    on('#go', 'click', () => {
      if (!document.getElementById('ok').checked) { document.getElementById('err').textContent = 'Marca la casilla para continuar.'; return; }
      tmp = { paso: 0, perfil: { consentimientos: { base: hoy() } } }; configurar();
    });
    on('#ok', 'change', () => document.getElementById('err').textContent = '');
    on('#rest', 'click', () => document.getElementById('file').click());
    on('#file', 'change', e => restaurar(e.target.files[0], true));
  }

  /* ---------- pantalla 1: configuración (3 pasos) ---------- */
  function configurar() {
    const p = tmp.perfil, paso = tmp.paso;
    const top = '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">Paso ' + (paso + 1) + ' de 3</span></div>' + prog(paso, 3);
    if (paso === 0) {
      render(top + '<h2>¿Cómo te llamamos?</h2><p class="muted small">Usa un apodo, no tu nombre real. Así aparecerás en los datos que exportes.</p>' +
        '<input type="text" id="apodo" maxlength="20" autocomplete="nickname" placeholder="Arly" value="' + esc(p.apodo || '') + '">' +
        '<p class="err" id="err"></p><div class="spacer"></div><button class="btn" id="next">Siguiente</button>');
      on('#apodo', 'input', () => document.getElementById('err').textContent = '');
      on('#next', 'click', () => {
        const v = document.getElementById('apodo').value.trim();
        if (!v) { document.getElementById('err').textContent = 'Escribe un apodo para continuar.'; return; }
        if (p.apodo !== v || !p.id_probador) p.id_probador = generarId(v);
        p.apodo = v; tmp.paso = 1; configurar();
      });
      on('#back', 'click', bienvenida);
    } else if (paso === 1) {
      const sn = (k, v) => '<button type="button" class="carta" data-k="' + k + '" data-v="' + v + '" aria-pressed="' + (p[k] === (v === 'si') ? 'true' : 'false') + '">';
      render(top + '<h2>Tu red</h2>' +
        '<p class="lab">¿Tienes una persona a quien llamar en un apuro?</p><div class="mazo dos">' +
          sn('sos', 'si') + '<span class="e">🛟</span><span class="t">Sí</span></button>' + sn('sos', 'no') + '<span class="e">🔍</span><span class="t">Aún no</span></button></div>' +
        '<div id="tel"></div>' +
        '<p class="lab">¿Y un familiar, o alguien que sientas como familia?</p><div class="mazo dos">' +
          sn('familiar', 'si') + '<span class="e">🏡</span><span class="t">Sí</span></button>' + sn('familiar', 'no') + '<span class="e">🔍</span><span class="t">Aún no</span></button></div>' +
        '<div id="nota"></div><p class="err" id="err"></p><div class="spacer"></div><button class="btn" id="next">Siguiente</button>');
      const pinta = () => {
        app.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', String(p[b.dataset.k] === (b.dataset.v === 'si'))));
        document.getElementById('tel').innerHTML = p.sos === true ? '<input type="tel" id="sostel" inputmode="tel" placeholder="Número de tu persona SOS (opcional)" value="' + esc(p.sos_tel || '') + '"><p class="tiny" style="margin-top:6px">Solo queda en este celular, para tenerlo a mano en Ayuda.</p>' : '';
        document.getElementById('nota').innerHTML = (p.sos === false || p.familiar === false) ? '<div class="panel warn small">No resta puntos. Es una misión para después; mientras tanto, en Ayuda tienes líneas que te escuchan.</div>' : '';
      };
      on('[data-k]', 'click', e => { const b = e.currentTarget; const t = document.getElementById('sostel'); if (t) p.sos_tel = t.value.trim(); p[b.dataset.k] = b.dataset.v === 'si'; document.getElementById('err').textContent = ''; pinta(); });
      pinta();
      on('#next', 'click', () => {
        if (p.sos == null || p.familiar == null) { document.getElementById('err').textContent = 'Responde las dos preguntas.'; return; }
        const t = document.getElementById('sostel'); if (t) p.sos_tel = t.value.trim(); if (!p.sos) p.sos_tel = '';
        tmp.paso = 2; configurar();
      });
      on('#back', 'click', () => { tmp.paso = 0; configurar(); });
    } else {
      const rutas = [['explorar', '🧭', 'Explorar', 'Aún no tengo meta'], ['arrancar', '🚩', 'Arrancar', 'Tengo una meta'], ['sostener', '🛤️', 'Sostener', 'Ya la estoy ejecutando']];
      render(top + '<h2>Tu meta ahora mismo</h2><div class="mazo">' +
        rutas.map(r => '<button type="button" class="carta" data-r="' + r[0] + '" aria-pressed="' + (p.ruta_proposito === r[0]) + '"><span class="e">' + r[1] + '</span><span class="t">' + r[2] + '</span><span class="tiny">' + r[3] + '</span></button>').join('') + '</div>' +
        '<div id="dest"></div><p class="err" id="err"></p><div class="spacer"></div><button class="btn" id="next">Listo, empezar</button>');
      const pinta = () => {
        app.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', String(p.ruta_proposito === b.dataset.r)));
        document.getElementById('dest').innerHTML = p.ruta_proposito && p.ruta_proposito !== 'explorar'
          ? '<p class="lab">Tu destino, en pocas palabras (opcional)</p><input type="text" id="destino" maxlength="60" placeholder="Terminar mi carrera" value="' + esc(p.destino || '') + '">' : '';
      };
      on('[data-r]', 'click', e => { const d = document.getElementById('destino'); if (d) p.destino = d.value.trim(); p.ruta_proposito = e.currentTarget.dataset.r; document.getElementById('err').textContent = ''; pinta(); });
      pinta();
      on('#next', 'click', () => {
        if (!p.ruta_proposito) { document.getElementById('err').textContent = 'Elige una opción.'; return; }
        const d = document.getElementById('destino'); p.destino = d ? d.value.trim() : '';
        p.creado = hoy();
        D = nuevo(); D.perfil = p; save();
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        tmp = null; toast('Tu código: ' + p.id_probador); inicio();
      });
      on('#back', 'click', () => { tmp.paso = 1; configurar(); });
    }
  }

  /* ---------- pantalla 2: inicio ---------- */
  function inicio() {
    const f = hoy(), reg = regDe(f), res = D.registros.length ? calcular(f) : null;
    const sem = res || (D.semanas.length ? D.semanas[D.semanas.length - 1] : null);
    const ra = rachaVigente();
    const pats = reg ? patronesActivos(f) : [];
    const pm = pats.length ? C.mensajes_patron[pats[0]] : null;
    const revPend = !ultimaRevision() || diffDays(ultimaRevision().fecha, f) >= 7 || (parse(f).getDay() === 0 && ultimaRevision().fecha !== f);
    const sinCopia = D.registros.length >= 3 && (!D.exportado || diffDays(D.exportado, f) >= 7);
    const misiones = bloqueMisiones();
    const chk = checkinDe(f);
    let frase = null;
    if (ra.rota) frase = 'Nuestra racha se reinició, pero tu progreso sigue intacto. Hoy empezamos una nueva.';
    else if (chk && chk.estado === 'agotado' && !reg && horaActual() < 15) frase = 'Hoy amaneciste agotado. Te dejé misiones cortas para resistir mejor.';
    else if (pm) frase = pm.titulo + '. ' + pm.texto.replace(/^Reto:\s*/, '').replace(/^./, c => c.toUpperCase());
    else if (sinCopia && reg) frase = 'Hagamos una copia de tus datos fuera del celular: Perfil → Datos → Copias.';
    const icono = (id, emo, txt, punto) => '<button class="ico" id="' + id + '" aria-label="' + txt + '"><span aria-hidden="true">' + emo + '</span><small>' + txt + '</small>' + (punto ? '<i class="badge"></i>' : '') + '</button>';
    render(
      barraSuperior() +
      (sem ? bloqueAvatar(sem, reg, res, frase)
           : '<div class="panel gemabox"><button class="avatar" id="avatar" aria-label="Gemys">' + avatarSVG({ nivel: C.niveles[0], animo: 'bien', brillos: 0, base: 'normal', adorno: D.gemas.equipado }, 168) + '</button>' +
             '<p class="burbuja"><span class="quien">Gemys</span>¡Hola! Soy Gemys, tu gema. Registra tu primer día y te muestro en qué nivel empezamos.</p></div>') +
      misiones +
      '<div class="spacer"></div><button class="btn btn3d' + (reg ? ' sec' : '') + '" id="reg">' + (reg ? '✓ EDITAR HOY' : 'REGISTRAR HOY') + '</button>' +
      navInferior('inicio'));
    app.firstElementChild.classList.add('home');
    on('#reg', 'click', () => registro(reg));
    on('#avatar', 'click', e => { const b = e.currentTarget; b.classList.remove('hop'); void b.offsetWidth; b.classList.add('hop'); });
    enlazarBarras(inicio);
    enlazarMisiones(inicio);
    if (history.state && history.state.logemys) history.back();   // el inicio no deja entradas de más en el historial
    revisarNivel();
  }

  /* ---------- pantalla 8: tienda (fragmentos, escudos y adornos) ---------- */
  function tienda() {
    const f = hoy(), res = D.registros.length ? calcular(f) : null, sem = res || (D.semanas.length ? D.semanas[D.semanas.length - 1] : null);
    const G = D.gemas, P = PM(), PR = C.parametros.racha, adOK = desbloqueado('adornos');
    const st = sem ? estadoAvatar(sem, regDe(f)) : { nivel: C.niveles[0], animo: 'bien', brillos: 0, base: 'normal', adorno: G.equipado };
    const puedeEscudo = G.fragmentos >= P.costo_escudo && D.racha.escudos < PR.max_escudos;
    const nAd = (C.progreso.desbloqueos.find(d => d.id === 'adornos') || {}).nivel;
    render(
      barraSuperior() +
      '<h2>Tienda</h2><p class="small muted">Los fragmentos se ganan con misiones. No suben el puntaje: son para Gemys y tu racha.</p>' +
      '<div class="panel"><div class="row between"><p class="small"><b>🛡️ Escudo para tu racha</b><br><span class="muted">Tienes ' + D.racha.escudos + ' de ' + PR.max_escudos + ' · cuesta ' + P.costo_escudo + ' 💠</span></p>' +
        '<button class="pill' + (puedeEscudo ? '' : ' off') + '" id="esc">Canjear</button></div></div>' +
      '<div class="panel gemabox"><div class="avatar">' + avatarSVG(st, 110) + '</div><p class="small muted">Adornos de Gemys</p></div>' +
      (adOK ? '<div class="mazo dos ador">' + C.adornos.map(a => {
        const tiene = G.adornos.includes(a.id), usa = G.equipado === a.id;
        return '<button type="button" class="carta" data-ad="' + a.id + '" aria-pressed="' + usa + '"><span class="t">' + esc(a.nombre) + '</span><span class="tiny">' +
          (usa ? 'En uso · toca para quitar' : tiene ? 'Toca para usar' : a.costo + ' 💠') + '</span></button>';
      }).join('') + '</div>' : '<div class="vacio">🔒 Los adornos se abren en el nivel ' + nAd + '.</div>') + '<div class="spacer"></div>' + navInferior('tienda'));
    enlazarBarras(tienda); setAtras(inicio);
    on('#esc', 'click', () => {
      if (D.racha.escudos >= PR.max_escudos) return toast('Ya tienes el máximo de escudos');
      if (G.fragmentos < P.costo_escudo) return toast('Te faltan ' + (P.costo_escudo - G.fragmentos) + ' 💠');
      G.fragmentos -= P.costo_escudo; D.racha.escudos += 1; save(); toast('🛡️ Escudo canjeado'); tienda();
    });
    on('[data-ad]', 'click', e => {
      const a = C.adornos.find(x => x.id === e.currentTarget.dataset.ad);
      if (G.adornos.includes(a.id)) { G.equipado = G.equipado === a.id ? null : a.id; save(); return tienda(); }
      if (G.fragmentos < a.costo) return toast('Te faltan ' + (a.costo - G.fragmentos) + ' 💠');
      G.fragmentos -= a.costo; G.adornos.push(a.id); G.equipado = a.id; save(); toast('✨ ' + a.nombre + ' para Gemys'); tienda();
    });
  }

  /* ---------- pantalla 12: perfil ---------- */
  let tabPerfil = 'tu', subDatos = 'info', dimSel = null;
  function perfil(tab) {
    if (tab) tabPerfil = tab;
    if (!D.visto.perfil) { D.visto.perfil = hoy(); save(); revisarPrincipal(); }
    const p = D.perfil, nv = nivelXP(xpTotal()), habs = habilidades(), f = hoy(), dp = D.datos_personales || {};
    const res = D.registros.length ? calcular(f) : null, sem = res || (D.semanas.length ? D.semanas[D.semanas.length - 1] : null);
    const st = sem ? estadoAvatar(sem, regDe(f)) : { nivel: C.niveles[0], animo: 'bien', brillos: 0, base: 'normal', adorno: D.gemas.equipado };
    const pv = C.parametros.vinculos, regs7 = ventana(f, 7);
    const estadoCarta = id => { const marc = regs7.filter(r => tiene(r, id)); return marc.filter(r => tiene(r, 'VIN-CON-P3')).length >= pv.dias_cercano ? 'cercano' : marc.length ? 'presente' : 'distante'; };
    const icoEstado = { cercano: '💛 Cercano', presente: '🙂 Presente', distante: '🌫️ Distante' };
    const notas = D.libres.filter(l => l.tags.includes('aprender') && l.nota).slice(-5).reverse();
    const aprendiDias = D.registros.filter(r => tiene(r, 'PRO-MET-S7')).length;
    const logrados = C.progreso.desbloqueos.filter(d => d.activo && nv.n >= d.nivel);
    const rutas = [['explorar', '🧭 Explorar'], ['arrancar', '🚩 Arrancar'], ['sostener', '🛤️ Sostener']];
    const secciones = {
      tu: () => sem ? (dimSel ? bloqueDimension(sem, dimSel, habs) : bloqueDimensiones(sem)) : '<div class="vacio">Registra tu primer día para ver tus dimensiones.</div>',
      datos: () =>
        '<div class="seg tres"><button class="' + (subDatos === 'info' ? 'on' : '') + '" data-sub="info">Información</button><button class="' + (subDatos === 'salud' ? 'on' : '') + '" data-sub="salud">Salud</button><button class="' + (subDatos === 'copias' ? 'on' : '') + '" data-sub="copias">Copias</button></div>' +
        (subDatos === 'copias' ? '<div class="panel stack" style="gap:8px"><p class="small"><b>📦 Copias y exportación</b></p><p class="small muted">Tus datos se guardan solos en este celular. Aquí sacas una copia fuera del celular o envías tu CSV.' +
          (D.exportado ? ' Última copia: ' + esc(fechaLarga(D.exportado)) + '.' : ' Aún no has hecho una copia.') + '</p><button class="btn btn3d" id="abrir-datos">Abrir copias y CSV</button></div>' :
        subDatos === 'salud' ? bloqueDatosPersonales(dp) + bloqueRutas() :
        '<div class="panel stack" style="gap:8px">' +
          '<label class="small">Nombre o apodo<input type="text" id="apodo" maxlength="20" value="' + esc(p.apodo) + '"></label>' +
          '<p class="small">Tu meta ahora</p><div class="chk-ops">' + rutas.map(r => '<button class="pill sm2' + (p.ruta_proposito === r[0] ? ' sel' : '') + '" data-ruta="' + r[0] + '">' + r[1] + '</button>').join('') + '</div>' +
          '<label class="small">Tu destino (opcional)<input type="text" id="destino" maxlength="60" placeholder="Terminar mi carrera" value="' + esc(p.destino || '') + '"></label>' +
          '<label class="small">Número de tu persona SOS (opcional)<input type="tel" id="sostel" inputmode="tel" value="' + esc(p.sos_tel || '') + '"></label>' +
          '<p class="small">Tu situación laboral</p><div class="chk-ops dos">' + C.perfil.laboral.trabajo.map(o => '<button class="pill sm2' + (p.trabajo === o[0] ? ' sel' : '') + '" data-trab="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>' +
          '<p class="small">¿Tienes proyectos propios (emprendimiento, negocio, proyecto personal)?</p><div class="chk-ops dos">' + C.perfil.laboral.proyectos.map(o => '<button class="pill sm2' + (p.proyectos === o[0] ? ' sel' : '') + '" data-proy="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>' +
          '<p class="tiny">Esto habilita habilidades como Trabajo, Compañeros de trabajo y Proyectos propios.</p>' +
          '<p class="tiny">Tu código de probador no cambia aunque cambies tu nombre.</p>' +
          '<button class="btn" id="guardar" style="min-height:46px">Guardar cambios</button></div>'),
      coleccion: () =>
        '<p class="lab">Mejoras</p><div class="stack" style="gap:8px">' + logrados.map(d => '<div class="panel item">✅ ' + esc(d.nombre) + '</div>').join('') +
          (D.gemas.adornos.length ? '<div class="panel item">✨ Adornos: ' + esc(D.gemas.adornos.map(id => (C.adornos.find(a => a.id === id) || {}).nombre).join(', ')) + '</div>' : '') + '</div>' +
        '<p class="lab">Colección de gemas</p><div class="panel"><div class="coleccion">' +
          C.niveles.map(n => '<span><i style="background:' + n.color + '"></i>' + esc(n.nombre) + '</span>').join('') +
          (C.gemas_especiales || []).map(g => { const ok = D.descubiertas.some(d => d.id === g.id); return '<span' + (ok ? '' : ' class="oculta"') + '><i style="background:' + (ok ? g.color : 'var(--line2)') + '"></i>' + (ok ? esc(g.nombre) : '???') + '</span>'; }).join('') +
          '</div><p class="tiny" style="margin-top:6px">' + C.niveles.length + ' gemas según tu semana + gemas escondidas por condiciones especiales. Descubiertas: ' + D.descubiertas.length + ' de ' + (C.gemas_especiales || []).length + '.</p></div>' +
        '<p class="lab">Conocimientos</p><div class="panel"><p class="small">📖 Días en que aprendiste algo: <b>' + aprendiDias + '</b></p>' +
          (notas.length ? notas.map(l => '<p class="small muted" style="margin-top:4px">· ' + esc(l.nota) + ' <span class="tiny">(' + esc(fechaLarga(l.fecha)) + ')</span></p>').join('') : '<p class="tiny" style="margin-top:4px">Usa «Hice algo extra → Aprendí algo» con una nota para guardar lo que aprendes.</p>') + '</div>',
      vinculos: () =>
        '<p class="lab">Tu red</p><div class="grid2">' +
          '<div class="panel vcard"><span class="e">🛟</span><b>Persona SOS</b><small>' + (p.sos ? 'Sí' : 'Aún no') + '</small></div>' +
          '<div class="panel vcard"><span class="e">🏡</span><b>Familia o similar</b><small>' + (p.familiar ? 'Sí' : 'Aún no') + '</small></div></div>' +
        '<p class="lab">Esta semana</p><div class="grid2">' +
          pv.cartas.map(id => { const e = estadoCarta(id); return '<div class="panel vcard v-' + e + '"><span class="e">' + IDX[id].card.emoji + '</span><b>' + esc(IDX[id].card.texto) + '</b><small>' + icoEstado[e] + '</small></div>'; }).join('') + '</div>' +
        '<p class="tiny">Según tus cartas de los últimos 7 días. No tener pareja no resta.</p>'
    };
    const tabs = [['tu', '🧭', 'Dimensiones'], ['datos', '✏️', 'Datos'], ['coleccion', '💎', 'Colección'], ['vinculos', '🛟', 'Mi red']];
    if (!secciones[tabPerfil]) tabPerfil = 'tu';
    render(
      barraSuperior() +
      '<div class="panel perfil-top"><div class="avatar">' + avatarSVG(st, 64) + '</div><div><h2>' + esc(p.apodo) + '</h2><p class="small muted">Código ' + esc(p.id_probador) + ' · ' + nv.xp + ' XP</p></div></div>' +
      '<nav class="tabs-top" aria-label="Secciones del perfil">' + tabs.map(t => '<button class="tab' + (t[0] === tabPerfil ? ' on' : '') + '" data-tab="' + t[0] + '" aria-current="' + (t[0] === tabPerfil) + '"><span aria-hidden="true">' + t[1] + '</span><small>' + t[2] + '</small></button>').join('') + '</nav>' +
      '<div class="perfil-cuerpo">' + secciones[tabPerfil]() + '</div>' +
      '<div class="spacer"></div>' + navInferior('perfil'));
    app.firstElementChild.classList.add('con-tabs');
    enlazarBarras(perfil);
    on('[data-tab]', 'click', e => { dimSel = null; perfil(e.currentTarget.dataset.tab); });
    on('[data-dim]', 'click', e => { dimSel = e.currentTarget.dataset.dim; perfil('tu'); });
    on('#dimback', 'click', () => { dimSel = null; perfil('tu'); });
    on('[data-sub]', 'click', e => { subDatos = e.currentTarget.dataset.sub; perfil(); });
    on('#abrir-datos', 'click', datos);
    setAtras(() => {
      if (dimSel) { dimSel = null; return perfil('tu'); }
      if (tabPerfil !== 'tu') { subDatos = 'info'; return perfil('tu'); }
      tabPerfil = 'tu'; inicio();
    });
    on('[data-ruta]', 'click', e => { app.querySelectorAll('[data-ruta]').forEach(b => b.classList.toggle('sel', b === e.currentTarget)); });
    on('[data-trab]', 'click', e => { app.querySelectorAll('[data-trab]').forEach(b => b.classList.toggle('sel', b === e.currentTarget)); });
    on('[data-proy]', 'click', e => { app.querySelectorAll('[data-proy]').forEach(b => b.classList.toggle('sel', b === e.currentTarget)); });
    on('#guardar', 'click', () => {
      const ap = document.getElementById('apodo').value.trim();
      if (!ap) return toast('Escribe un nombre o apodo');
      const sel = app.querySelector('[data-ruta].sel');
      p.apodo = ap; p.destino = document.getElementById('destino').value.trim(); p.sos_tel = document.getElementById('sostel').value.trim();
      if (p.sos_tel) p.sos = true;
      if (sel) p.ruta_proposito = sel.dataset.ruta;
      const tr = app.querySelector('[data-trab].sel'), py = app.querySelector('[data-proy].sel');
      if (tr) p.trabajo = tr.dataset.trab; if (py) p.proyectos = py.dataset.proy;
      save(); toast('Cambios guardados'); perfil();
    });
    on('#guardardp', 'click', () => {
      const err = document.getElementById('errdp'), out = {};
      if (!document.getElementById('consdp').checked) { err.textContent = 'Para guardar tus datos, marca la autorización.'; return; }
      for (const x of C.perfil.datos_personales) {
        const v = document.getElementById('dp_' + x.id).value.trim();
        if (!v) continue;
        const n = Number(v);
        if (!(n >= x.min && n <= x.max)) { err.textContent = x.nombre + ': escribe un valor entre ' + x.min + ' y ' + x.max + '.'; return; }
        out[x.id] = n;
      }
      if (!Object.keys(out).length) { err.textContent = 'Escribe al menos un dato.'; return; }
      D.datos_personales = Object.assign(out, { actualizado: hoy(), consentimiento: { fecha: hoy(), hora: hora(), version: C.perfil.consentimiento.version } });
      save(); toast('Datos guardados solo en este celular'); perfil();
      const el = document.getElementById('referencia'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    on('#borrardp', 'click', () => {
      D.datos_personales = null; Object.keys(D.rutas || {}).forEach(k => D.rutas[k].activa = false);
      save(); toast('Datos personales borrados y autorización retirada'); perfil();
    });
    on('[data-ruta-on]', 'click', e => {
      const id = e.currentTarget.dataset.rutaOn; D.rutas[id] = { activa: true, desde: hoy() }; save();
      toast('✨ Ruta activada: verás misiones de ' + rutaDef(id).nombre); perfil();
    });
    on('[data-ruta-off]', 'click', e => {
      const id = e.currentTarget.dataset.rutaOff; D.rutas[id] = Object.assign(D.rutas[id] || {}, { activa: false, hasta: hoy() }); save();
      toast('Ruta desactivada'); perfil();
    });
  }
  function bloqueDatosPersonales(dp) {
    const tiene = !!D.datos_personales;
    return '<div class="panel stack" style="gap:8px"><p class="small"><b>Datos personales (opcional)</b></p>' +
      '<div class="dp">' + C.perfil.datos_personales.map(x => '<label class="small">' + esc(x.nombre) + ' (' + esc(x.unidad) + ')<input type="number" inputmode="decimal" id="dp_' + x.id + '" min="' + x.min + '" max="' + x.max + '" value="' + esc(dp[x.id] || '') + '"></label>').join('') + '</div>' +
      '<label class="check small"><input type="checkbox" id="consdp"' + (tiene ? ' checked' : '') + '><span>' + esc(C.perfil.consentimiento.texto) + '</span></label>' +
      (tiene ? '<p class="tiny">Autorizaste el ' + esc(fechaLarga(D.datos_personales.consentimiento ? D.datos_personales.consentimiento.fecha : D.datos_personales.actualizado)) + '. Borrar tus datos también retira la autorización.</p>' : '') +
      '<p class="err" id="errdp"></p><div class="row" style="gap:8px"><button class="btn sec grow" id="guardardp" style="min-height:44px">Guardar datos</button>' +
      (tiene ? '<button class="btn ghost" id="borrardp" style="min-height:44px;width:auto">Borrar</button>' : '') + '</div></div>';
  }
  function bloqueRutas() {
    const info = imcInfo();
    if (!info) return '';
    const I = C.perfil.imc;
    let html = '<div class="panel" id="referencia"><p class="small"><b>Tu referencia</b></p>';
    if (!info.adulto) html += '<p class="small muted" style="margin-top:4px">Los rangos de IMC para adultos no aplican a tu edad o falta tu edad. Si tienes dudas sobre tu peso, habla con un profesional de salud.</p></div>';
    else {
      html += '<p style="margin-top:4px">IMC <b>' + info.imc.toFixed(1).replace('.', ',') + '</b> · ' + esc(info.rango.nombre) + '</p><p class="tiny" style="margin-top:4px">' + esc(I.nota) + '</p></div>';
      (C.rutas || []).forEach(r => {
        const el = elegibleRuta(r), on = D.rutas[r.id] && D.rutas[r.id].activa;
        if (el.ok || on) {
          html += '<div class="panel gold"><p class="small gold-t">' + esc(r.emoji) + ' Ruta especial · Salud</p><p style="font-weight:700;margin-top:2px">' + esc(r.nombre) + '</p>' +
            '<p class="small muted" style="margin-top:2px">' + esc(r.descripcion) + '</p>' +
            '<p class="tiny" style="margin-top:6px">Sus misiones dan +' + r.bono_xp + ' XP extra y alimentan tu dimensión Salud. Premia hábitos, no kilos. Puedes desactivarla cuando quieras.</p>' +
            (on && bloqueoRuta(r) ? '<p class="small" style="margin-top:6px">⏸️ En pausa: esta semana notamos señales de comer poco o saltarte comidas. Antes de seguir, habla con un profesional de salud.</p>' : '') +
            (on ? '<button class="btn sec" data-ruta-off="' + r.id + '" style="margin-top:10px;min-height:44px">Desactivar ruta</button>'
                : '<button class="btn" data-ruta-on="' + r.id + '" style="margin-top:10px;min-height:44px">Activar ruta</button>') + '</div>';
        } else if (el.motivo === 'cautela') {
          html += '<div class="panel warn small">Antes de cualquier plan con tu peso, vale la pena hablar con un profesional de salud: esta semana notamos días de comer poco o saltarte comidas.</div>';
        } else if (el.motivo === 'bajo') {
          html += '<div class="panel warn small">Tu IMC está por debajo del rango de referencia. Te sugerimos consultarlo con tu EPS o un profesional de salud.</div>';
        }
      });
    }
    return html;
  }
  const DESC_DIM = { S: 'Sueño, alimentación, actividad y calma', V: 'Familia, afectos, amistades y comunidad', E: 'Finanzas: gastos, deudas, ahorro e ingreso', P: 'Tu meta, avances, aprendizaje y disfrute' };
  function bloqueDimensiones(sem) {
    const rutas = (C.rutas || []).filter(r => rutaActiva(r.id));
    return '<p class="lab">Tus dimensiones · toca una para ver sus habilidades</p><div class="grid2">' + C.dimensiones.map(d => {
      const v = sem[d.id], r = rutas.filter(x => x.dimension === d.id);
      return '<button class="panel dcard" data-dim="' + d.id + '"><span class="row between"><span class="e">' + d.emoji + '</span><span class="f">' + cara(v) + '</span></span>' +
        '<b>' + esc(d.nombre) + '</b><span class="pct">' + Math.round(v * 100) + '%</span><span class="barra-p"><i style="width:' + Math.round(v * 100) + '%"></i></span>' +
        (r.length ? '<small>' + esc(r.map(x => x.emoji + ' ' + x.nombre).join(', ')) + '</small>' : '') + '</button>';
    }).join('') + '</div>' + (sem.sinE ? '<p class="tiny">Estabilidad se estima hasta que hagas la revisión semanal.</p>' : '');
  }
  function bloqueAprendizajes(dim) {
    const CR = C.comida_rapida; if (!CR) return '';
    const dimDe = k => (CR.situaciones.find(x => x.aprende === k) || {}).dimension;
    const ap = aprendizajesComida().filter(a => dimDe(a.id) === dim);
    if (!ap.length) return '';
    const muchos = aprendizajesComida().filter(a => ['ansiedad', 'exceso'].includes(a.id)).reduce((s2, a) => s2 + a.n, 0) >= CR.umbral_profesional;
    return '<p class="lab">Gemys aprendió de tus comidas (' + CR.ventana_aprendizaje + ' días)</p>' + ap.map(a =>
      '<div class="panel item"><b>' + esc(a.emoji + ' ' + a.texto) + '</b> <span class="tiny">· ' + a.n + ' veces</span><p class="small muted" style="margin-top:4px">' + esc(a.sugerencia) + '</p></div>').join('') +
      (dim === 'S' && muchos ? '<div class="panel warn small">' + esc(CR.nota_profesional) + '</div>' : '');
  }
  function bloqueDimension(sem, id, habs) {
    const d = C.dimensiones.find(x => x.id === id), v = sem[id], hs = habs.filter(h => h.dimension === id);
    const rutas = (C.rutas || []).filter(r => r.dimension === id && rutaActiva(r.id));
    return '<button class="link small" id="dimback">‹ Todas las dimensiones</button>' +
      '<div class="panel dhead"><span class="e">' + d.emoji + '</span><div class="grow"><h2>' + esc(d.nombre) + ' <span class="f">' + cara(v) + '</span></h2><p class="small muted">' + esc(DESC_DIM[id]) + '</p>' +
        '<span class="barra-p" style="margin-top:8px"><i style="width:' + Math.round(v * 100) + '%"></i></span><p class="tiny" style="margin-top:4px">' + Math.round(v * 100) + '% esta semana</p></div></div>' +
      (rutas.length ? rutas.map(r => '<div class="panel gold small">' + esc(r.emoji + ' Ruta activa: ' + r.nombre) + '</div>').join('') : '') +
      bloqueAprendizajes(id) +
      '<p class="lab">Habilidades de ' + esc(d.nombre) + '</p><div class="grid2">' + hs.map(h => h.abierta ?
        '<div class="panel hcard"><span class="row between"><span class="e">' + h.emoji + '</span><span class="tiny">Nv ' + h.n + '</span></span><b>' + esc(h.nombre) + '</b>' +
        '<span class="barra-p"><i style="width:' + h.pct + '%"></i></span><small>' + h.xp + ' XP</small></div>'
        : '<div class="panel hcard bloq"><span class="row between"><span class="e">' + h.emoji + '</span><span class="tiny">🔒</span></span><b>' + esc(h.nombre) + '</b><small>' + esc(h.desbloqueo.texto) + '</small></div>').join('') + '</div>' +
      '<p class="tiny">Suben con las misiones del día, las rutinas y las misiones extra de su tipo.</p>';
  }

  /* ---------- pantalla 9: calendario de racha ---------- */
  function mejorRacha() {
    const fechas = new Set(D.registros.map(r => r.fecha).concat(D.racha.protegidos || []));
    let mejor = 0, act = 0, prev = null;
    [...fechas].sort().forEach(f => { act = prev && diffDays(prev, f) === 1 ? act + 1 : 1; mejor = Math.max(mejor, act); prev = f; });
    return mejor;
  }
  function calendario(mes) {
    const f = hoy(), base = mes || f.slice(0, 7) + '-01', d0 = parse(base), y = d0.getFullYear(), m = d0.getMonth();
    const dias = new Date(y, m + 1, 0).getDate(), lead = (d0.getDay() + 6) % 7;
    const regs = new Set(D.registros.map(r => r.fecha)), prot = new Set(D.racha.protegidos || []);
    const ra = rachaVigente(), PR = C.parametros.racha;
    let celdas = '';
    for (let i = 0; i < lead; i++) celdas += '<span></span>';
    for (let k = 1; k <= dias; k++) {
      const fx = y + '-' + pad(m + 1) + '-' + pad(k);
      const cls = regs.has(fx) ? 'on' : prot.has(fx) ? 'prot' : fx > f ? 'fut' : '';
      celdas += '<span class="dia ' + cls + (fx === f ? ' hoy' : '') + '">' + (regs.has(fx) ? '🔥' : prot.has(fx) ? '🛡️' : k) + '</span>';
    }
    const ant = fmt(new Date(y, m - 1, 1)), sig = fmt(new Date(y, m + 1, 1));
    const nm = d0.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }), nombreMes = nm.charAt(0).toUpperCase() + nm.slice(1);
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span></span></div>' +
      '<div class="panel" style="text-align:center"><p class="ok" style="font-size:44px">🔥</p><p class="nivel">' + ra.dias + ' ' + (ra.dias === 1 ? 'día' : 'días') + ' de racha</p>' +
        '<p class="small muted">Mejor racha: ' + mejorRacha() + ' días · Se cuenta por presentarte, no por ser perfecto.</p></div>' +
      '<div class="panel"><div class="row between" style="margin-bottom:8px"><button class="link" id="ant" aria-label="Mes anterior">‹</button><b>' + esc(nombreMes) + '</b>' +
        '<button class="link" id="sig" aria-label="Mes siguiente"' + (sig > f ? ' disabled' : '') + '>›</button></div>' +
        '<div class="cal">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => '<span class="tiny">' + x + '</span>').join('') + celdas + '</div>' +
        '<p class="tiny" style="margin-top:8px">🔥 Día registrado · 🛡️ Día salvado con escudo</p></div>' +
      '<div class="panel"><div class="row between"><p class="small"><b>🛡️ Escudos: ' + D.racha.escudos + ' de ' + PR.max_escudos + '</b><br><span class="muted">Ganas uno cada ' + PR.dias_por_escudo + ' días o lo canjeas en la tienda. Si un día no registras, te protege la racha.</span></p></div>' +
        '<button class="btn sec" id="tienda" style="margin-top:10px;min-height:44px">💠 Ir a la tienda</button></div>');
    on('#back', 'click', inicio);
    on('#ant', 'click', () => calendario(ant));
    on('#sig', 'click', () => { if (sig <= f) calendario(sig); });
    on('#tienda', 'click', tienda);
  }

  /* ---------- pantalla 10: misión libre (lo que hiciste por tu cuenta) ---------- */
  function libre(volver) {
    const L = C.misiones_libres, sel = [];
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span></span></div>' +
      '<h2>¿Qué hiciste?</h2><p class="small muted">Cuenta como misión aunque no estuviera propuesta. Elige hasta ' + L.max_categorias + '.</p>' +
      '<div class="mazo" id="cats">' + L.categorias.filter(c => !c.requiere || c.requiere.valores.includes((D.perfil || {})[c.requiere.perfil])).map(c => carta(c, false, ' sit')).join('') + '</div>' +
      '<p class="lab">Cuéntalo en pocas palabras (opcional)</p><input type="text" id="nota" maxlength="80" placeholder="Partida de ping pong con un compañero, 20 min">' +
      '<p class="err" id="err"></p><div class="spacer"></div><button class="btn" id="ok">Guardar misión</button>');
    on('#back', 'click', () => volver());
    on('#cats .carta', 'click', e => {
      const id = e.currentTarget.dataset.id, k = sel.indexOf(id);
      if (k >= 0) sel.splice(k, 1); else { if (sel.length >= L.max_categorias) sel.shift(); sel.push(id); }
      app.querySelectorAll('#cats .carta').forEach(b => b.setAttribute('aria-pressed', String(sel.includes(b.dataset.id))));
      document.getElementById('err').textContent = '';
    });
    on('#ok', 'click', () => {
      if (!sel.length) { document.getElementById('err').textContent = 'Elige al menos una opción.'; return; }
      const f = hoy(), tags = sel.map(id => L.categorias.find(c => c.id === id).tag);
      const pendiente = D.misiones.find(m => m.fecha === f && !m.hecha && tags.includes(misionPorId(m.id).tag));
      const premiadasHoy = D.libres.filter(l => l.fecha === f && l.premiada).length;
      const l = { fecha: f, hora: hora(), cats: sel.slice(), tags, nota: document.getElementById('nota').value.trim(), premiada: premiadasHoy < L.max_premiadas_dia, cumplio: pendiente ? pendiente.id : null };
      D.libres.push(l);
      if (pendiente) { marcarMision(pendiente); pendiente.por_libre = true; }
      else if (l.premiada) D.gemas.fragmentos += PM().fragmentos_por_mision;
      save(); revisarPrincipal();
      toast(pendiente ? '✓ Contó para tu misión · +' + C.progreso.xp.mision + ' XP' : l.premiada ? '⭐ Misión extra · +' + C.progreso.xp.libre + ' XP · +1 💠' : '⭐ Misión extra guardada');
      volver(); revisarNivel();
    });
  }

  /* ---------- pantalla 11: resumen de tu progreso ---------- */
  function candidatosPrincipal() {
    const f = hoy(), res = calcular(f) || calcular(addDays(f, -1)); if (!res) return [];
    const puntos = [];
    C.misiones_principales.forEach(d => {
      if (d.id === 'MP-INI' || (d.ruta && !rutaActiva(d.ruta))) return;
      const v = d.ruta ? res.S - 0.01 : d.componente ? res.comp[d.componente] : res[d.dimension];
      if (d.dimension === 'E' && res.sinE) return;
      puntos.push({ id: d.id, v });
    });
    return puntos.sort((a, b) => a.v - b.v).slice(0, 3).map(x => x.id);
  }
  function resumen() {
    if (!D.visto.resumen) { D.visto.resumen = hoy(); save(); revisarPrincipal(); }
    const f = hoy(), nv = nivelXP(xpTotal()), G = D.gemas, sem = D.registros.length ? calcular(f) : null;
    const mp = asegurarPrincipal(), prog = Math.min(progresoPrincipal(mp), mp.meta);
    const cuenta = arr => { const c = {}; arr.forEach(x => c[x] = (c[x] || 0) + 1); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
    const favs = C.mazos.map(m => {
      const top = cuenta(D.registros.map(r => (r.cartas.find(c => c.mazo === m.id && IDX[c.carta] && IDX[c.carta].tipo === 'P') || {}).carta).filter(Boolean))[0];
      return top ? '<div class="fav"><span class="e">' + esc(IDX[top[0]].card.emoji) + '</span><span><small>' + esc(m.titulo) + '</small><b>' + esc(IDX[top[0]].card.texto) + '</b><small>' + top[1] + ' ' + (top[1] === 1 ? 'vez' : 'veces') + '</small></span></div>' : '';
    }).join('');
    const sits = cuenta(D.registros.flatMap(r => r.cartas.filter(c => IDX[c.carta] && IDX[c.carta].tipo === 'S').map(c => c.carta))).slice(0, 3);
    const tagsHechos = cuenta(D.misiones.filter(m => m.hecha).map(m => misionPorId(m.id).tag).concat(D.libres.flatMap(l => l.tags)));
    const tagFav = tagsHechos[0] ? (C.misiones_libres.categorias.find(c => c.tag === tagsHechos[0][0]) || { emoji: '💠', texto: tagsHechos[0][0] }) : null;
    const mejorM = D.semanas.reduce((a, s2) => Math.max(a, s2.M), sem ? sem.M : 0);
    const ganados = D.misiones.filter(m => m.hecha).length * PM().fragmentos_por_mision + D.libres.filter(l => l.premiada && !l.cumplio).length * PM().fragmentos_por_mision + D.principales.filter(m => m.completada).length * PM().fragmentos_por_principal;
    const elegir = desbloqueado('elegir_principal') && !mp.completada && prog === 0 && !mp.elegida ? candidatosPrincipal() : [];
    const hist = desbloqueado('historial') ? D.semanas.slice(-8) : [];
    const num = (n, t) => '<div class="stat"><b>' + n + '</b><small>' + t + '</small></div>';
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="chip gold">Nivel ' + nv.n + '</span></div>' +
      '<div class="panel wrap"><p class="small gold-t">Tu progreso</p><h1>Nivel ' + nv.n + '</h1>' +
        '<span class="barra-p" style="margin:8px 0 4px"><i style="width:' + Math.round(100 * (nv.xp - nv.desde) / (nv.hasta - nv.desde)) + '%"></i></span>' +
        '<p class="small muted">' + nv.xp + ' XP · faltan ' + (nv.hasta - nv.xp) + ' para el nivel ' + (nv.n + 1) + '</p></div>' +
      '<div class="stats">' + num(D.registros.length, 'días registrados') + num(mejorRacha(), 'mejor racha') +
        num(D.misiones.filter(m => m.hecha).length + D.libres.length, 'misiones cumplidas') + num(D.principales.filter(m => m.completada).length, 'misiones de la semana') +
        num(ganados, '💠 ganados') + num(mejorM ? nivelDe(mejorM).nombre : '—', 'mejor gema') + '</div>' +
      '<div class="panel gold"><div class="row between"><p class="small gold-t">💎 Misión de la semana</p><span class="tiny">' + (mp.completada ? '✓ Cumplida' : prog + ' de ' + mp.meta) + '</span></div>' +
        '<p style="font-weight:700;margin-top:2px">' + esc(principalDef(mp).titulo) + '</p><p class="small muted">' + esc(textoPrincipal(mp)) + '</p>' +
        '<span class="barra-p" style="margin-top:8px"><i style="width:' + Math.round(100 * prog / mp.meta) + '%"></i></span>' +
        (principalDef(mp).meta.tipo === 'tutorial' ? '<div style="margin-top:8px">' + pasosTutorial().map(x => '<p class="small" style="margin:3px 0">' + (x.hecho ? '✅ ' : '⬜ ') + esc(x.texto) + '</p>').join('') + '</div>' : '') +
        (elegir.length > 1 ? '<p class="small" style="margin-top:10px"><b>Elige tu misión de esta semana</b></p><div class="stack" style="gap:6px;margin-top:6px">' +
          elegir.map(id => { const d = C.misiones_principales.find(x => x.id === id); return '<button class="pill sm2" data-mp="' + id + '" style="text-align:left">' + (id === mp.id ? '✓ ' : '') + esc(d.titulo) + '</button>'; }).join('') + '</div>' : '') + '</div>' +
      (favs ? '<p class="lab">Lo que más elegiste</p><div class="favs">' + favs + '</div>' : '') +
      (sits.length ? '<div class="panel"><p class="small"><b>Tus situaciones más frecuentes</b></p>' + sits.map(([id, n]) => '<p class="small" style="margin-top:4px">' + esc(IDX[id].card.emoji + ' ' + IDX[id].card.texto) + ' <span class="muted">· ' + n + '</span></p>').join('') + '</div>' : '') +
      (tagFav ? '<div class="panel"><p class="small"><b>Tu tipo de misión favorito</b></p><p style="margin-top:4px">' + esc(tagFav.emoji + ' ' + tagFav.texto) + '</p></div>' : '') +
      (hist.length ? '<div class="panel"><p class="small"><b>Historial de tu moral</b></p><div class="hist">' + hist.map(h => '<div><span style="height:' + Math.max(6, Math.round(h.M)) + '%;background:' + nivelDe(h.M).color + '"></span><small>' + esc(h.semana.slice(-3)) + '</small></div>').join('') + '</div></div>' : '') +
      '<p class="lab">Lo que abres al subir de nivel</p><div class="panel">' + C.progreso.desbloqueos.map(d => {
        const ok = d.activo && nv.n >= d.nivel;
        return '<p class="small" style="margin:4px 0">' + (ok ? '✅' : '🔒') + ' Nivel ' + d.nivel + ' · ' + esc(d.nombre) + (d.activo ? '' : ' <span class="tiny">(en construcción)</span>') + '</p>';
      }).join('') + '<p class="tiny" style="margin-top:6px">XP: registro ' + C.progreso.xp.registro + ' · misión ' + C.progreso.xp.mision + ' · misión de la semana ' + C.progreso.xp.principal + ' · revisión ' + C.progreso.xp.revision + ' · cada 7 días de racha ' + C.progreso.xp.racha7 + '</p></div>');
    on('#back', 'click', inicio);
    on('[data-mp]', 'click', e => {
      const d = C.misiones_principales.find(x => x.id === e.currentTarget.dataset.mp);
      mp.id = d.id; mp.meta = d.meta.n; mp.elegida = true; save(); toast('Misión de la semana: ' + d.titulo); resumen();
    });
  }

  /* ---------- consulta rápida de comida ---------- */
  function comidaRapida(r, volver) {
    const CR = C.comida_rapida, sel = { tipo: null, sits: [] };
    const pinta = () => {
      const suf = sel.tipo ? sufijo(sel.tipo) : null;
      const sits = suf ? CR.situaciones.filter(x => x.aplica_a.includes(suf)) : [];
      sel.sits = sel.sits.filter(id => sits.some(x => x.id === id));
      render('<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">' + esc(rutinaDef(r.id).confirmar || '') + '</span></div>' +
        '<h1>' + esc(CR.titulo) + '</h1>' +
        '<p class="lab">Tipo · elige uno</p><div class="mazo" id="tipos">' + CR.tipos.map(t => carta(t, sel.tipo === t.id)).join('') + '</div>' +
        (suf ? '<p class="lab">¿Qué pasó? · opcional, las que apliquen</p><div class="mazo" id="sits">' + sits.map(x => carta(x, sel.sits.includes(x.id), ' sit')).join('') + '</div>'
             : '<div class="vacio">Elige el tipo para ver las situaciones</div>') +
        '<p class="tiny">Gemys aprende de tus comidas para proponerte mejores decisiones. Sin culpas: es solo información para ti.</p>' +
        '<p class="err" id="err"></p><div class="spacer"></div><button class="btn" id="ok">Guardar</button><button class="link small" id="skip">Solo marcar, sin detalles</button>');
      on('#tipos .carta', 'click', e => { sel.tipo = e.currentTarget.dataset.id; pinta(); });
      on('#sits .carta', 'click', e => { const id = e.currentTarget.dataset.id, k = sel.sits.indexOf(id); if (k >= 0) sel.sits.splice(k, 1); else sel.sits.push(id); e.currentTarget.setAttribute('aria-pressed', String(k < 0)); });
      on('#back', 'click', () => volver());
      const marcar = det => { r.hecha = true; if (det) r.detalle = det; save(); toast('+' + rutinaDef(r.id).xp + ' XP'); volver(); revisarNivel(); };
      on('#ok', 'click', () => { if (!sel.tipo) { document.getElementById('err').textContent = 'Elige el tipo de comida.'; return; } marcar({ tipo: sel.tipo, sits: sel.sits.slice(), hora: hora() }); });
      on('#skip', 'click', () => marcar(null));
    };
    pinta();
  }

  /* ---------- pantalla 3: registro (6 mazos) ---------- */
  function registro(existente) {
    const sel = {};
    C.mazos.forEach(m => sel[m.id] = { p: null, s: [] });
    if (existente) existente.cartas.forEach(c => { const x = IDX[c.carta]; if (!x || !sel[c.mazo]) return; if (x.tipo === 'P') sel[c.mazo].p = c.carta; else sel[c.mazo].s.push(c.carta); });
    // Si ya contó sus comidas del día, se sugiere la carta principal de "Hoy comí" (la más frecuente; en empate, la menos saludable).
    const cm = !existente && C.comida_rapida ? comidasHoy() : [];
    if (cm.length && sel['SAL-COM'] && !sel['SAL-COM'].p) {
      const cnt = {}; cm.forEach(t => cnt[t.principal] = (cnt[t.principal] || 0) + 1);
      sel['SAL-COM'].p = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || IDX[a].card.valor - IDX[b].card.valor)[0];
    }
    tmp = { i: 0, sel, inicio: existente ? existente.inicio : hora(), editar: !!existente, sugeridoComida: cm.length };
    mazo();
  }
  function mazo() {
    const mz = C.mazos.slice().sort((a, b) => a.orden - b.orden), i = tmp.i, m = mz[i], st = tmp.sel[m.id];
    const pSel = st.p ? IDX[st.p].card : null;
    const sits = pSel ? m.situacion.filter(s => s.aplica_a.includes(sufijo(pSel.id))) : [];
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">' + (i + 1) + '/' + mz.length + '</span></div>' + prog(i, mz.length) +
      '<h1>' + esc(m.titulo) + '</h1>' +
      (m.id === 'SAL-COM' && tmp.sugeridoComida ? '<p class="tiny">💡 Sugerida según ' + (tmp.sugeridoComida === 1 ? 'la comida' : 'las ' + tmp.sugeridoComida + ' comidas') + ' que contaste hoy. Puedes cambiarla.</p>' : '') +
      '<p class="lab">Carta principal · elige una</p><div class="mazo" id="pr">' + m.principal.map(c => carta(c, st.p === c.id)).join('') + '</div>' +
      (pSel ? '<p class="lab">Con «' + esc(pSel.texto) + '» · opcional, las que apliquen</p><div class="mazo" id="si">' + sits.map(c => carta(c, st.s.includes(c.id), ' sit')).join('') + '</div>'
            : '<div class="vacio">Elige la carta principal para ver las situaciones</div>') +
      '<p class="err" id="err"></p><div class="spacer"></div>' +
      '<button class="btn" id="ok">' + (i === mz.length - 1 ? 'Terminar' : 'Listo') + '</button>');
    on('#pr .carta', 'click', e => { const id = e.currentTarget.dataset.id; if (st.p !== id) { st.p = id; st.s = []; } mazo(); });
    on('#si .carta', 'click', e => {
      const id = e.currentTarget.dataset.id, k = st.s.indexOf(id);
      if (k >= 0) st.s.splice(k, 1); else st.s.push(id);
      e.currentTarget.setAttribute('aria-pressed', String(k < 0));
      if (k < 0 && IDX[id].card.efecto === 'ayuda') ayuda(mazo, true);
    });
    on('#back', 'click', () => { if (i === 0) { tmp = null; inicio(); } else { tmp.i--; mazo(); } });
    on('#ok', 'click', () => {
      if (!st.p) { document.getElementById('err').textContent = 'Elige la carta principal para seguir.'; return; }
      if (i < mz.length - 1) { tmp.i++; mazo(); } else if (pendientesHoy().length) sondeo(); else terminarRegistro();
    });
  }
  // Sondeo final: confirma misiones y rutinas que se hicieron pero no se marcaron.
  function sondeo() {
    const items = pendientesHoy(), sel = new Set();
    render('<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">Último paso</span></div>' +
      '<h1>Antes de cerrar el día</h1><p class="small muted">¿Hiciste alguna de estas y se te olvidó marcarla? Toca las que sí.</p>' +
      '<div class="stack" style="gap:8px">' + items.map((x, k) => '<button type="button" class="panel sec-card sondeo" data-k="' + k + '" aria-pressed="false"><div class="sec"><span class="e" aria-hidden="true">' + esc(x.emoji || '💠') + '</span><span class="t">' + esc(x.texto) + '</span><span class="marca" aria-hidden="true">○</span></div></button>').join('') + '</div>' +
      '<div class="spacer"></div><button class="btn" id="ok">Terminar</button><button class="link small" id="ninguna">No hice ninguna</button>');
    on('[data-k]', 'click', e => { const b = e.currentTarget, k = +b.dataset.k; if (sel.has(k)) sel.delete(k); else sel.add(k); b.setAttribute('aria-pressed', String(sel.has(k))); b.querySelector('.marca').textContent = sel.has(k) ? '✓' : '○'; });
    on('#back', 'click', () => mazo());
    const cerrar = () => {
      sel.forEach(k => { const x = items[k]; if (x.tipo === 'm') { marcarMision(x.ref); x.ref.por_sondeo = true; } else { x.ref.hecha = true; x.ref.por_sondeo = true; } });
      if (sel.size) save();
      terminarRegistro();
    };
    on('#ok', 'click', cerrar);
    on('#ninguna', 'click', () => { sel.clear(); cerrar(); });
  }
  function terminarRegistro() {
    const f = hoy(), fin = hora();
    const cartas = [];
    C.mazos.forEach(m => { const st = tmp.sel[m.id]; cartas.push({ mazo: m.id, carta: st.p }); st.s.forEach(s => cartas.push({ mazo: m.id, carta: s })); });
    const prev = regDe(f);
    const r = { fecha: f, inicio: tmp.inicio, fin: prev ? prev.fin : fin, segundos: prev ? prev.segundos : Math.max(0, seg(fin) - seg(tmp.inicio)), version_catalogo: C.version, cartas };
    if (prev) { r.editado = hora(); D.registros[D.registros.indexOf(prev)] = r; }
    else { D.registros.push(r); D.registros.sort((a, b) => a.fecha < b.fecha ? -1 : 1); }
    const rac = prev ? { escudoGanado: false, escudosUsados: 0 } : avanzarRacha(f);
    actualizarSemana(); save();
    tmp = null;
    revisarPrincipal();
    cierre(r, rac, !!prev);
    revisarNivel();
  }

  /* ---------- pantalla 4: cierre ---------- */
  function cierre(r, rac, editado) {
    const mp = asegurarPrincipal(), prog = Math.min(progresoPrincipal(mp), mp.meta);
    const pats = patronesActivos(r.fecha), pm = pats.length ? C.mensajes_patron[pats[0]] : null;
    render(
      '<div class="top">' + brand() + '<span></span></div><div class="spacer"></div>' +
      (function () { const sem = calcular(r.fecha); return sem ? '<div class="avatar hop" style="margin:0 auto">' + avatarSVG(estadoAvatar(sem, r), 150) + '</div>' : '<p class="ok" aria-hidden="true">✓</p>'; })() +
      '<h1 style="text-align:center">' + (editado ? 'Registro actualizado' : 'Día registrado') + '</h1>' +
      '<p class="muted" style="text-align:center">🔥 ' + D.racha.dias + ' ' + (D.racha.dias === 1 ? 'día' : 'días') + ' de racha' + (editado ? '' : ' · te tomó ' + r.segundos + ' s') + '</p>' +
      (rac.escudoGanado ? '<div class="panel gold small" style="text-align:center">🛡️ Ganaste un escudo: protege tu racha si un día no alcanzas a registrar.</div>' : '') +
      (rac.escudosUsados ? '<div class="panel gold small" style="text-align:center">🛡️ Usaste ' + rac.escudosUsados + ' escudo' + (rac.escudosUsados > 1 ? 's' : '') + ' y tu racha sigue viva.</div>' : '') +
      (pm ? '<div class="panel"><p class="small" style="font-weight:650">' + esc(pm.titulo) + '</p><p class="small muted" style="margin-top:4px">' + esc(pm.texto) + '</p></div>' : '') +
      '<div class="panel gold"><div class="row between"><p class="small gold-t">💎 ' + esc(principalDef(mp).titulo) + '</p><span class="tiny">' + (mp.completada ? '✓ Cumplida' : prog + ' de ' + mp.meta) + '</span></div>' +
        '<span class="barra-p" style="margin-top:8px"><i style="width:' + Math.round(100 * prog / mp.meta) + '%"></i></span>' +
        '</div>' +
      '<div class="spacer"></div><button class="btn" id="ok">Ir al inicio</button>');
    on('#ok', 'click', inicio);
  }

  /* ---------- pantalla 5: revisión semanal ---------- */
  function revision() {
    const cons = (D.perfil.consentimientos || {}).sensibles;
    const pasos = C.revision.estabilidad.slice();
    if (cons === undefined) pasos.push({ id: '_consent' });
    else if (cons) C.revision.opcionales.forEach(m => pasos.push(m));
    const sel = {};
    pasos.forEach(m => { if (m.opciones) { const r = respuestaRev(m.id); sel[m.id] = r ? r.id : null; } });
    tmp = { i: 0, pasos, sel };
    pasoRevision();
  }
  function pasoRevision() {
    const { i, pasos, sel } = tmp, m = pasos[i], n = pasos.length;
    const top = '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">Revisión ' + (i + 1) + '/' + n + '</span></div>' + prog(i, n);
    const back = () => { if (i === 0) { tmp = null; inicio(); } else { tmp.i--; pasoRevision(); } };
    if (m.id === '_consent') {
      render(top + '<h2>Preguntas opcionales de salud</h2><p class="muted small">Dos preguntas sobre alcohol u otras sustancias y chequeos médicos. Ayudan a afinar tu Salud. Se guardan solo en este celular y puedes cambiar esto en Mis datos.</p>' +
        '<div class="mazo dos"><button type="button" class="carta" id="si"><span class="e">✅</span><span class="t">Sí, incluirlas</span></button><button type="button" class="carta" id="no"><span class="e">🙅</span><span class="t">No, gracias</span></button></div><div class="spacer"></div>');
      on('#si', 'click', () => { D.perfil.consentimientos.sensibles = hoy(); save(); C.revision.opcionales.forEach(o => { const r = respuestaRev(o.id); sel[o.id] = r ? r.id : null; pasos.push(o); }); pasos.splice(i, 1); pasoRevision(); });
      on('#no', 'click', () => { D.perfil.consentimientos.sensibles = false; save(); pasos.splice(i, 1); guardarRevision(); });
      on('#back', 'click', back); return;
    }
    const dos = m.opciones.length === 2;
    render(top + '<h1>' + esc(m.titulo) + '</h1><p class="lab">Elige una</p><div class="mazo' + (dos ? ' dos' : '') + '" id="pr">' + m.opciones.map(c => carta(c, sel[m.id] === c.id)).join('') + '</div>' +
      (m.consentimiento ? '<p class="tiny">Opcional. Se guarda solo en este celular.</p>' : '') +
      '<p class="err" id="err"></p><div class="spacer"></div>' +
      (m.consentimiento ? '<button class="link small" id="skip">Prefiero no responder</button>' : '') +
      '<button class="btn" id="ok">' + (i === n - 1 ? 'Guardar revisión' : 'Listo') + '</button>');
    on('#pr .carta', 'click', e => { sel[m.id] = e.currentTarget.dataset.id; app.querySelectorAll('#pr .carta').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === sel[m.id]))); document.getElementById('err').textContent = ''; });
    const sig = () => { if (i < n - 1) { tmp.i++; pasoRevision(); } else guardarRevision(); };
    on('#skip', 'click', () => { sel[m.id] = null; sig(); });
    on('#ok', 'click', () => { if (!sel[m.id] && !m.consentimiento) { document.getElementById('err').textContent = 'Elige una opción para seguir.'; return; } sig(); });
    on('#back', 'click', back);
  }
  function guardarRevision() {
    const f = hoy(), cartas = [];
    Object.keys(tmp.sel).forEach(k => { if (tmp.sel[k]) cartas.push({ mazo: k, carta: tmp.sel[k] }); });
    const i = D.revisiones.findIndex(r => r.fecha === f), r = { fecha: f, version_catalogo: C.version, cartas };
    if (i >= 0) D.revisiones[i] = r; else D.revisiones.push(r);
    if (D.registros.length) actualizarSemana();
    save(); tmp = null; toast('Revisión guardada'); inicio();
  }

  /* ---------- pantalla 6: mis datos ---------- */
  function datos() {
    const p = D.perfil, n = D.registros.length, cons = (p.consentimientos || {}).sensibles;
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span></span></div>' +
      '<h2>Mis datos</h2>' +
      '<div class="panel"><p class="small muted">Tu código de probador</p><p class="code" style="margin:6px 0">' + esc(p.id_probador) + '</p>' +
        '<p class="small muted">' + esc(p.apodo) + ' · ' + n + ' ' + (n === 1 ? 'registro' : 'registros') + (n ? ' desde el ' + fechaLarga(D.registros[0].fecha) : '') + '</p>' +
        '<p class="tiny" style="margin-top:6px">Guardados solo en este celular.' + (D.exportado ? ' Última copia: ' + fechaLarga(D.exportado) + '.' : ' Aún no has hecho una copia.') + '</p></div>' +
      '<button class="btn sec" id="csv">📤 Enviar CSV diario</button>' +
      '<button class="btn sec" id="csvs">📊 Enviar CSV semanal</button>' +
      '<button class="btn sec" id="json">📦 Copia completa (JSON)</button>' +
      '<button class="btn ghost" id="rest">♻️ Restaurar una copia</button><input type="file" id="file" accept=".json,application/json" hidden>' +
      '<div class="panel stack" style="gap:10px">' +
        '<label class="check"><input type="checkbox" id="pausa"' + (D.racha.pausa ? ' checked' : '') + '><span>Pausar mi racha (enfermedad u otra causa). No se pierde mientras esté en pausa.</span></label>' +
        '<label class="check"><input type="checkbox" id="sens"' + (cons ? ' checked' : '') + '><span>Incluir preguntas opcionales de salud en la revisión semanal.</span></label></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn dan" id="del">Borrar todo</button>' +
      '<p class="tiny" style="text-align:center">Logemys · prototipo · catálogo ' + esc(C.version) + ' · © 2026 Arlington F. Martínez Q.</p>');
    on('#back', 'click', () => perfil('datos'));
    on('#csv', 'click', () => { if (!n) return toast('Aún no hay registros'); compartir(nombreArchivo('', 'csv'), csvDiario(), 'text/csv'); });
    on('#csvs', 'click', () => { if (!D.semanas.length) return toast('Aún no hay semanas calculadas'); compartir(nombreArchivo('_semanal', 'csv'), csvSemanal(), 'text/csv'); });
    on('#json', 'click', () => compartir(nombreArchivo('_copia', 'json'), JSON.stringify(D), 'application/json'));
    on('#rest', 'click', () => document.getElementById('file').click());
    on('#file', 'change', e => restaurar(e.target.files[0], false));
    on('#pausa', 'change', e => { D.racha.pausa = e.target.checked; save(); toast(e.target.checked ? 'Racha en pausa' : 'Racha activa'); });
    on('#sens', 'change', e => { D.perfil.consentimientos.sensibles = e.target.checked ? hoy() : false; if (D.registros.length) actualizarSemana(); save(); });
    let armado = false;
    on('#del', 'click', e => {
      if (!armado) { armado = true; e.currentTarget.textContent = 'Toca otra vez para borrar todo. No se puede deshacer.'; setTimeout(() => { armado = false; const b = document.getElementById('del'); if (b) b.textContent = 'Borrar todo'; }, 5000); return; }
      try { localStorage.removeItem(KEY); } catch (_) {}
      D = null; toast('Datos borrados'); bienvenida();
    });
  }
  function restaurar(file, desdeBienvenida) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const x = JSON.parse(fr.result);
        if (!x || x.version !== 1 || !x.perfil || !x.perfil.id_probador || !Array.isArray(x.registros)) throw new Error('formato');
        D = migrar(x); D.racha = Object.assign(nuevo().racha, x.racha || {});
        save(); toast('Copia restaurada · ' + D.perfil.id_probador); inicio();
      } catch (e) { toast('Ese archivo no es una copia válida de Logemys'); if (desdeBienvenida) bienvenida(); }
    };
    fr.readAsText(file);
  }

  /* ---------- pantalla 7: ayuda ---------- */
  function ayuda(volver, desdeRegistro) {
    const p = D && D.perfil, A = C.ayuda;
    const lineas = A.lineas.map(l => {
      const href = l.whatsapp ? 'https://wa.me/57' + l.numero : 'tel:' + l.numero;
      const num = l.whatsapp ? l.numero.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3') : l.numero;
      return '<a class="panel tel" href="' + esc(href) + '"' + (l.whatsapp ? ' target="_blank" rel="noopener"' : '') + '><div><h3>' + esc(l.nombre) + '</h3><p class="small muted">' + esc(l.detalle) + '</p></div><b>' + esc(num) + '</b></a>';
    }).join('');
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span></span></div>' +
      '<h2>' + (desdeRegistro ? 'No tienes que pasar por esto solo' : 'Ayuda') + '</h2>' +
      '<p class="muted small">Hablar con alguien ayuda. Elige una opción; todas son gratuitas.</p>' +
      (p && p.sos_tel ? '<a class="btn" href="tel:' + esc(p.sos_tel.replace(/[^\d+]/g, '')) + '">🛟 Llamar a mi persona SOS</a>'
        : '<div class="panel small">🛟 Escríbele o llama a tu persona de confianza.</div>') +
      '<div class="stack lineas">' + lineas + '</div>' +
      '<p class="tiny">Si hay riesgo para tu vida o la de alguien, llama al 123. Logemys orienta, no reemplaza a un profesional. Números verificados el ' + esc(fechaLarga(A.verificado)) + ' de 2026.</p>' +
      '<div class="spacer"></div><button class="btn sec" id="ok">' + (desdeRegistro ? 'Volver al registro' : 'Volver') + '</button>');
    on('#back', 'click', () => volver());
    on('#ok', 'click', () => volver());
  }

  /* ---------- arranque ---------- */
  async function arrancar() {
    try {
      const r = await fetch('catalogo.json', { cache: 'no-cache' });
      C = await r.json(); indexar();
    } catch (e) {
      app.innerHTML = '<div class="stack" style="flex:1;justify-content:center;text-align:center"><h2>No se pudo cargar Logemys</h2><p class="muted">Revisa tu conexión y vuelve a abrir la app.</p></div>';
      return;
    }
    D = load();
    if (D && D.perfil) { migrar(D); inicio(); } else { D = null; bienvenida(); }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // Atrás del sistema: si la pantalla tiene flecha, hace lo mismo; en el inicio, sale de la app.
  window.addEventListener('popstate', () => { if (atras) atras(); });
  window.addEventListener('pageshow', e => { if (e.persisted && D && D.perfil && !tmp) inicio(); });
  arrancar();
})();
