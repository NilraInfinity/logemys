/* Logemys · prototipo v1 · © 2026 Arlington Fernando Martínez Quintero. Todos los derechos reservados. */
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
      racha: { dias: 0, escudos: 0, ultimo: null, pausa: false }, retos: [], exportado: null };
  }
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
    return { semana, fecha: fin, S: N.S, V: N.V, E: N.E, P: N.P, Mobj, M, puntaje, sinE, dias: n,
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
      else if (gap <= R.escudos) { R.escudos -= gap; R.dias += 1; out.escudosUsados = gap; }
      else R.dias = 1;
    }
    R.ultimo = f;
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

  // Puerta única para mensajes y retos (v1: motor de reglas; v2: podría usar IA con el mismo contrato).
  function generarMensaje(ctx) { return motorReglas(ctx); }

  // ¿Aplica este reto a la situación actual del usuario?
  function cumpleReto(rt, regs) {
    const si = rt.si; if (!si) return true;
    if (si.carta) return regs.filter(r => tiene(r, si.carta)).length >= si.dias;
    if (si.revision) { const x = IDX[si.revision]; const r = x ? respuestaRev(x.mazo.id) : null; return !!r && r.id === si.revision; }
    if (si.sin_revision) return !ultimaRevision();
    if (si.ruta) return D.perfil.ruta_proposito === si.ruta;
    return false;
  }
  // Aprendizaje: suma si el usuario cumple retos del mismo tipo; resta si este reto no lo ha hecho.
  function aprendizaje(rt) {
    const PR = C.parametros.retos, hist = D.retos.filter(r => r.id);
    const hechos = hist.filter(r => r.cumplido && (r.tag === rt.tag)).length;
    const ignorados = hist.filter(r => r.id === rt.id && !r.cumplido).length;
    return Math.min(PR.max_aprendizaje, hechos) - Math.min(PR.max_aprendizaje, ignorados);
  }
  function motorReglas(ctx) {
    const res = ctx.resultado, fin = ctx.fecha, PR = C.parametros.retos;
    const ayer = D.retos.find(r => r.fecha === addDays(fin, -1));
    const regs = ventana(fin, 7);
    const orden = ['S', 'V', 'E', 'P'].sort((a, b) => res[a] - res[b]);
    const cand = C.retos.filter(rt => cumpleReto(rt, regs) && (!ayer || ayer.id !== rt.id)).map(rt => ({
      id: rt.id,
      puntos: PR.bono_dimension[orden.indexOf(rt.dimension)] + (rt.si ? PR.bono_condicion : 0) + aprendizaje(rt),
      azar: hash(fin + rt.id)
    }));
    cand.sort((x, y) => y.puntos - x.puntos || x.azar - y.azar);
    const opciones = cand.slice(0, PR.opciones).map(c => c.id);
    const pat = ctx.patrones[0], m = pat ? C.mensajes_patron[pat] : null;
    return { titulo: m ? m.titulo : 'Reto de hoy', texto: m ? m.texto : null, reto_id: opciones[0] || null, opciones };
  }
  function retoDeHoy() {
    const f = hoy();
    let r = D.retos.find(x => x.fecha === f);
    if (r) return r;
    if (!D.registros.length) return null;
    const res = calcular(f) || (D.semanas.length ? D.semanas[D.semanas.length - 1] : null);
    if (!res) return null;
    const msg = generarMensaje({ fecha: f, resultado: res, patrones: patronesActivos(f) });
    if (!msg.reto_id) return null;
    r = { fecha: f, id: msg.reto_id, opciones: msg.opciones, tag: retoPorId(msg.reto_id).tag, cumplido: false, cambios: 0 };
    D.retos.push(r); save();
    return r;
  }
  function cambiarReto(r) {
    const ops = r.opciones || [r.id]; if (ops.length < 2) return;
    r.id = ops[(ops.indexOf(r.id) + 1) % ops.length]; r.tag = retoPorId(r.id).tag; r.cumplido = false; r.cambios = (r.cambios || 0) + 1; save();
  }
  const retoPorId = id => C.retos.find(r => r.id === id) || {};
  function textoReto(id) {
    const t = retoPorId(id).texto || '';
    const dest = D.perfil.destino && D.perfil.ruta_proposito !== 'explorar' ? D.perfil.destino.charAt(0).toLowerCase() + D.perfil.destino.slice(1) : C.parametros.retos.destino_por_defecto;
    return t.replace('{destino}', dest);
  }
  function bloqueReto(reto, conBotones) {
    if (!reto) return '';
    const n = (reto.opciones || []).length;
    return '<div class="panel gold"><div class="row between"><p class="small gold-t">💎 Reto de hoy</p>' +
      (n > 1 && !reto.cumplido ? '<button class="link small gold-t" id="otro" style="min-height:32px;padding:0 4px">Otro (' + ((reto.opciones.indexOf(reto.id) + 1) || 1) + '/' + n + ')</button>' : '') + '</div>' +
      '<p style="margin-top:4px">' + esc(textoReto(reto.id)) + '</p>' +
      (conBotones ? '<button class="btn ' + (reto.cumplido ? 'sec' : 'gold') + '" id="reto" style="margin-top:10px;min-height:44px">' + (reto.cumplido ? '✓ Reto cumplido' : 'Lo hice') + '</button>' : '') + '</div>';
  }

  /* ---------- niveles de gema y avatar ---------- */
  function nivelDe(M) { let n = C.niveles[0]; C.niveles.forEach(x => { if (M >= x.min) n = x; }); return n; }
  function siguienteNivel(M) { return C.niveles.find(x => x.min > M) || null; }
  const puntajeDeM = M => Math.round((0.5 + M / 100) * C.parametros.patrimonio);
  const DIMN = { S: 'Salud', V: 'Vínculos', E: 'Estabilidad', P: 'Propósito' };
  function estadoAvatar(sem, reg) {
    const A = C.avatar, hi = A.umbral_alto, lo = A.umbral_bajo;
    const ultimo = D.registros[D.registros.length - 1];
    const dormido = ultimo && diffDays(ultimo.fecha, hoy()) <= 1 && tiene(ultimo, 'SAL-SUE-P1');
    const frena = ['S', 'V', 'E', 'P'].filter(k => !(k === 'E' && sem.sinE)).sort((a, b) => sem[a] - sem[b])[0];
    let frase;
    if (!reg) frase = A.frases.sin_registro;
    else if (D.registros.length < 3) frase = A.frases.inicio;
    else if (sem.M >= 60) frase = A.frases.brillando;
    else if (dormido) frase = A.frases.sueno;
    else frase = A.frases[frena];
    return {
      nivel: nivelDe(sem.M), M: sem.M, frena, frase,
      animo: sem.M >= 60 ? 'feliz' : sem.M >= 45 ? 'bien' : sem.M >= 30 ? 'tranquila' : 'baja',
      dormida: !!dormido, compania: sem.V >= hi, sola: sem.V < lo, rumbo: sem.P >= hi, base: sem.E >= hi ? 'firme' : sem.E < lo ? 'floja' : 'normal',
      brillos: sem.M >= 75 ? 4 : sem.M >= 60 ? 3 : sem.M >= 45 ? 2 : sem.M >= 30 ? 1 : 0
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
    else { ojos = '<circle cx="-12" cy="-2" r="3.5" fill="' + ink + '"/><circle cx="12" cy="-2" r="3.5" fill="' + ink + '"/><path d="M-18 -10 l7 2 M18 -10 l-7 2" stroke="' + ink + '" stroke-width="2.5" stroke-linecap="round"/>'; boca = '<path d="M-7 14 Q0 10 7 14" stroke="' + ink + '" stroke-width="3.2" fill="none" stroke-linecap="round"/>'; }
    const estrella = (x, y, r) => '<path d="M' + x + ' ' + (y - r) + ' Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y + r) + ' Q' + x + ' ' + y + ' ' + (x - r) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y - r) + 'Z" fill="#E3C276"/>';
    const pos = [[-56, -44, 7], [54, -52, 6], [62, -18, 5], [-62, -8, 5]];
    const brillos = pos.slice(0, st.brillos).map(p => estrella(p[0], p[1], p[2])).join('');
    const base = st.base === 'firme' ? '<ellipse cx="0" cy="60" rx="40" ry="7" fill="rgba(19,39,42,.18)"/><rect x="-30" y="54" width="60" height="6" rx="3" fill="#C9A24A"/>'
      : st.base === 'floja' ? '<g transform="rotate(-7 0 60)"><ellipse cx="0" cy="62" rx="34" ry="5" fill="none" stroke="rgba(19,39,42,.3)" stroke-width="2" stroke-dasharray="4 4"/></g>'
      : '<ellipse cx="0" cy="60" rx="36" ry="6" fill="rgba(19,39,42,.15)"/>';
    const compania = st.compania ? '<g transform="translate(60 34) scale(.36)">' + gem('#E3C276') + '</g>' : st.sola ? '<circle cx="-62" cy="30" r="10" fill="none" stroke="rgba(19,39,42,.35)" stroke-width="2" stroke-dasharray="3 3"/>' : '';
    const rumbo = st.rumbo ? '<path d="M0 -42 V-70" stroke="#C9A24A" stroke-width="3" stroke-linecap="round"/><path d="M1 -70 L20 -63 L1 -56Z" fill="#C9A24A"/>' : '';
    const zz = st.dormida ? '<text x="34" y="-46" font-size="16" font-weight="700" fill="#7F8F90">z</text><text x="46" y="-60" font-size="12" font-weight="700" fill="#7F8F90">z</text>' : '';
    return '<svg viewBox="-80 -82 160 152" width="' + size + '" height="' + Math.round(size * 0.95) + '" role="img" aria-label="Tu gema ' + esc(st.nivel.nombre) + '">' +
      base + rumbo + '<g class="cuerpo"' + (st.animo === 'baja' ? ' opacity=".82"' : '') + '>' + gem(col) + ojos + boca + '</g>' + compania + brillos + zz + '</svg>';
  }
  function bloqueAvatar(sem, reg, res) {
    const st = estadoAvatar(sem, reg), sig = siguienteNivel(st.M);
    const falta = sig ? Math.max(1, puntajeDeM(sig.min) - sem.puntaje) : 0;
    const d = C.dimensiones.find(x => x.id === st.frena);
    return '<div class="panel gemabox">' +
      '<button class="avatar" id="avatar" aria-label="Tu gema">' + avatarSVG(st, 168) + '</button>' +
      '<p class="burbuja" id="burbuja">' + esc(st.frase) + '</p>' +
      '<p class="nivel">' + esc(st.nivel.nombre) + '</p>' +
      '<p class="small muted">' + (sig ? 'Te faltan <b>' + falta + '</b> puntos para ' + esc(sig.nombre) : 'Nivel máximo: sigue así') + ' · Puntaje ' + sem.puntaje + '</p>' +
      (d && sig ? '<p class="small" style="margin-top:6px">Lo que más te frena: <b>' + esc(d.emoji + ' ' + d.nombre) + '</b></p>' : '') +
      (res && res.anterior ? '<p class="delta ' + (res.puntaje - res.anterior.puntaje >= 0 ? 'up' : 'down') + '" style="margin-top:4px">' + (res.puntaje - res.anterior.puntaje >= 0 ? '+' : '') + (res.puntaje - res.anterior.puntaje) + ' frente a la semana pasada</p>' : '') +
      (res && res.sinE ? '<p class="tiny" style="margin-top:6px">Estabilidad se estima hasta que hagas la revisión semanal.</p>' : '') + '</div>';
  }

  /* ---------- exportación ---------- */
  const num = v => v == null || v === '' ? '' : String(v).replace('.', ',');
  const cel = v => { const s = String(v == null ? '' : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = filas => '﻿' + filas.map(f => f.map(cel).join(';')).join('\r\n');
  function csvDiario() {
    const p = D.perfil, h = ['id_probador', 'apodo', 'version_catalogo', 'fecha', 'inicio', 'fin', 'segundos', 'dimension', 'mazo', 'carta', 'tipo', 'valor'];
    const filas = [h];
    D.registros.forEach(r => r.cartas.forEach(c => {
      const x = IDX[c.carta]; const v = x && x.tipo === 'P' ? x.card.valor : '';
      filas.push([p.id_probador, p.apodo, r.version_catalogo, r.fecha, r.inicio, r.fin, r.segundos, x ? mazoDim(x.mazo) : '', c.mazo, c.carta, x ? x.tipo : '', num(v)]);
    }));
    D.revisiones.forEach(r => r.cartas.forEach(c => {
      const x = IDX[c.carta]; const v = x && x.card.valor != null ? x.card.valor : '';
      filas.push([p.id_probador, p.apodo, r.version_catalogo, r.fecha, '', '', '', c.mazo.split('-')[0] === 'ESB' ? 'E' : 'S', c.mazo, c.carta, 'R', num(v)]);
    }));
    D.retos.forEach(t => filas.push([p.id_probador, p.apodo, C.version, t.fecha, '', '', '', (retoPorId(t.id).dimension || ''), 'RETO', t.id, 'T', t.cumplido ? 1 : 0]));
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
  function render(html) { app.innerHTML = '<div class="stack fade" style="flex:1">' + html + '</div>'; window.scrollTo(0, 0); }
  function on(sel, ev, fn) { app.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn)); }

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
    const ra = rachaVigente(), reto = retoDeHoy();
    const pats = reg ? patronesActivos(f) : [];
    const pm = pats.length ? C.mensajes_patron[pats[0]] : null;
    const revPend = !ultimaRevision() || diffDays(ultimaRevision().fecha, f) >= 7 || (parse(f).getDay() === 0 && ultimaRevision().fecha !== f);
    const sinCopia = D.registros.length >= 3 && (!D.exportado || diffDays(D.exportado, f) >= 7);
    const dims = C.dimensiones.map(d => '<div class="dim"><div class="f" aria-hidden="true">' + (sem ? cara(sem[d.id]) : '·') + '</div><div class="d">' + esc(d.emoji + ' ' + d.nombre) + '</div></div>').join('');
    render(
      '<div class="top">' + brand() + '<span class="chip gold" title="Racha y escudos">🔥 ' + ra.dias + ' · 🛡️ ' + D.racha.escudos + (D.racha.pausa ? ' · ⏸️' : '') + '</span></div>' +
      '<h2>Hola, ' + esc(D.perfil.apodo) + '</h2>' +
      (ra.rota ? '<div class="panel warn small">Tu racha se reinició, tu progreso sigue intacto. Hoy empieza una nueva.</div>' : '') +
      (sem ? bloqueAvatar(sem, reg, res)
           : '<div class="panel gemabox"><div class="avatar">' + avatarSVG({ nivel: C.niveles[0], animo: 'bien', brillos: 0, base: 'normal' }, 168) + '</div>' +
             '<p class="burbuja">¡Hola! Soy tu gema. Registra tu primer día y te muestro en qué nivel empezamos.</p></div>') +
      '<div class="dims">' + dims + '</div>' +
      bloqueReto(reto, true) +
      (pm ? '<div class="panel"><p class="small" style="font-weight:650">' + esc(pm.titulo) + '</p><p class="small muted" style="margin-top:4px">' + esc(pm.texto) + '</p></div>' : '') +
      (sinCopia ? '<button class="panel warn small" id="copia" style="text-align:left;font:inherit;color:inherit;cursor:pointer">💾 Haz una copia de tus datos: ' + (D.exportado ? 'hace ' + diffDays(D.exportado, f) + ' días' : 'aún no') + ' exportas.</button>' : '') +
      '<div class="spacer"></div>' +
      '<button class="btn' + (reg ? ' sec' : '') + '" id="reg">' + (reg ? '✓ Hoy registrado · Editar' : 'Registrar hoy') + '</button>' +
      '<div class="menu">' +
        '<button class="btn ghost" id="rev"><span>🗓️</span><span>Revisión' + (revPend ? '<i class="badge" aria-label="pendiente"></i>' : '') + '</span></button>' +
        '<button class="btn ghost" id="dat"><span>💾</span><span>Mis datos</span></button>' +
        '<button class="btn ghost" id="ayu"><span>🛟</span><span>Ayuda</span></button></div>');
    on('#reg', 'click', () => registro(reg));
    on('#rev', 'click', () => revision());
    on('#dat', 'click', datos);
    on('#copia', 'click', datos);
    on('#ayu', 'click', () => ayuda(inicio));
    on('#reto', 'click', () => { reto.cumplido = !reto.cumplido; save(); if (reto.cumplido) toast('💎 ¡Reto cumplido!'); inicio(); });
    on('#otro', 'click', () => { cambiarReto(reto); inicio(); });
    on('#avatar', 'click', e => { const b = e.currentTarget; b.classList.remove('hop'); void b.offsetWidth; b.classList.add('hop'); });
  }

  /* ---------- pantalla 3: registro (6 mazos) ---------- */
  function registro(existente) {
    const sel = {};
    C.mazos.forEach(m => sel[m.id] = { p: null, s: [] });
    if (existente) existente.cartas.forEach(c => { const x = IDX[c.carta]; if (!x || !sel[c.mazo]) return; if (x.tipo === 'P') sel[c.mazo].p = c.carta; else sel[c.mazo].s.push(c.carta); });
    tmp = { i: 0, sel, inicio: existente ? existente.inicio : hora(), editar: !!existente };
    mazo();
  }
  function mazo() {
    const mz = C.mazos.slice().sort((a, b) => a.orden - b.orden), i = tmp.i, m = mz[i], st = tmp.sel[m.id];
    const pSel = st.p ? IDX[st.p].card : null;
    const sits = pSel ? m.situacion.filter(s => s.aplica_a.includes(sufijo(pSel.id))) : [];
    render(
      '<div class="top"><button class="back" id="back" aria-label="Volver">←</button>' + brand() + '<span class="tiny">' + (i + 1) + '/' + mz.length + '</span></div>' + prog(i, mz.length) +
      '<h1>' + esc(m.titulo) + '</h1>' +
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
      if (i < mz.length - 1) { tmp.i++; mazo(); } else terminarRegistro();
    });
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
    const reto = retoDeHoy();
    tmp = null;
    cierre(r, rac, reto, !!prev);
  }

  /* ---------- pantalla 4: cierre ---------- */
  function cierre(r, rac, reto, editado) {
    const pats = patronesActivos(r.fecha), pm = pats.length ? C.mensajes_patron[pats[0]] : null;
    render(
      '<div class="top">' + brand() + '<span></span></div><div class="spacer"></div>' +
      (function () { const sem = calcular(r.fecha); return sem ? '<div class="avatar hop" style="margin:0 auto">' + avatarSVG(estadoAvatar(sem, r), 150) + '</div>' : '<p class="ok" aria-hidden="true">✓</p>'; })() +
      '<h1 style="text-align:center">' + (editado ? 'Registro actualizado' : 'Día registrado') + '</h1>' +
      '<p class="muted" style="text-align:center">🔥 ' + D.racha.dias + ' ' + (D.racha.dias === 1 ? 'día' : 'días') + ' de racha' + (editado ? '' : ' · te tomó ' + r.segundos + ' s') + '</p>' +
      (rac.escudoGanado ? '<div class="panel gold small" style="text-align:center">🛡️ Ganaste un escudo: protege tu racha si un día no alcanzas a registrar.</div>' : '') +
      (rac.escudosUsados ? '<div class="panel gold small" style="text-align:center">🛡️ Usaste ' + rac.escudosUsados + ' escudo' + (rac.escudosUsados > 1 ? 's' : '') + ' y tu racha sigue viva.</div>' : '') +
      (pm ? '<div class="panel"><p class="small" style="font-weight:650">' + esc(pm.titulo) + '</p><p class="small muted" style="margin-top:4px">' + esc(pm.texto) + '</p></div>' : '') +
      bloqueReto(reto, false) +
      '<div class="spacer"></div><button class="btn" id="ok">Ir al inicio</button>');
    on('#ok', 'click', inicio);
    on('#otro', 'click', () => { cambiarReto(reto); cierre(r, { escudoGanado: false, escudosUsados: 0 }, reto, editado); });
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
      '<button class="btn sec" id="json">💾 Guardar copia completa (JSON)</button>' +
      '<button class="btn ghost" id="rest">♻️ Restaurar una copia</button><input type="file" id="file" accept=".json,application/json" hidden>' +
      '<div class="panel stack" style="gap:10px">' +
        '<label class="check"><input type="checkbox" id="pausa"' + (D.racha.pausa ? ' checked' : '') + '><span>Pausar mi racha (enfermedad u otra causa). No se pierde mientras esté en pausa.</span></label>' +
        '<label class="check"><input type="checkbox" id="sens"' + (cons ? ' checked' : '') + '><span>Incluir preguntas opcionales de salud en la revisión semanal.</span></label></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn dan" id="del">Borrar todo</button>' +
      '<p class="tiny" style="text-align:center">Logemys · prototipo · catálogo ' + esc(C.version) + ' · © 2026 Arlington F. Martínez Q.</p>');
    on('#back', 'click', inicio);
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
        const base = nuevo(); D = Object.assign(base, x); D.racha = Object.assign(nuevo().racha, x.racha || {});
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
    if (D && D.perfil) inicio(); else { D = null; bienvenida(); }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.addEventListener('pageshow', e => { if (e.persisted && D && D.perfil && !tmp) inicio(); });
  arrancar();
})();
