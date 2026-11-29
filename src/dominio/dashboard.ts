import type { Area, Etapa, Movimiento, Trabajo } from './tipos'
import { diaLocal, diaSemana } from './fechas'
import { resumenListo, type DatosOperacion, type FilaListo } from './listo'
import { fechaHoraSantiago, planesPorTrabajo, recortarFechaHora } from './planificacion'
import { faseDeEtapa, type Fase } from '../pantallas/colorEtapa'

const DIA_MS = 86_400_000
/** Ventana de los despachos y del tiempo promedio en taller. */
export const DIAS_DESPACHO = 7
export const DIAS_PROMEDIO = 30

export interface ResumenArea {
  area: Area
  /** Unidades en cada fase ahora; "despachado" = entregadas en los últimos DIAS_DESPACHO días. */
  unidades: Record<Fase, number>
  /** Trabajos con al menos una unidad en esa fase (un trabajo puede contar en varias). */
  trabajos: Record<Fase, number>
  /** Trabajos con unidades sin entregar. */
  enCurso: number
  /** Días promedio desde la recepción hasta que todo el trabajo quedó listo (trabajos listos en los últimos DIAS_PROMEDIO días); null sin datos. */
  promedioDias: number | null
  /** Cuántos trabajos entran en el promedio. */
  muestras: number
}

export interface FilaUrgente {
  trabajoId: string
  codigo: string
  clienteNombre: string
  area: Area
  /** Unidades que aún no están listas ni entregadas. */
  faltan: number
  total: number
  /** Días desde la recepción (enteros). */
  dias: number
}

export interface EntregaPlan {
  trabajoId: string
  codigo: string
  clienteNombre: string
  area: Area
  /** 'YYYY-MM-DDTHH:mm' de Chile. */
  cuando: string
  tipo: 'total' | 'parcial'
  cantidad?: number
  /** Unidades listas para entregar ahora. */
  listas: number
}

export interface ResumenProduccion {
  areas: ResumenArea[]
  urgentes: FilaUrgente[]
  /** Listos para la ruta propia, pero el cliente no tiene recorrido: nadie los va a llevar. */
  listosSinRecorrido: FilaListo[]
  /** Listos para la ruta propia cuya próxima ruta es hoy. */
  salenHoyEnRuta: FilaListo[]
  /** Entregas planificadas (encuadernación), de hoy y del resto de la semana (hasta el domingo). */
  planHoy: EntregaPlan[]
  planSemana: EntregaPlan[]
  /** Entregas totales planificadas que ya pasaron y el trabajo sigue sin entregar completo. */
  planAtrasado: EntregaPlan[]
}

const ceroFases = (): Record<Fase, number> => ({ recibido: 0, taller: 0, listo: 0, despachado: 0 })

function sumarDias(fecha: string, n: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const s = new Date(Date.UTC(a, m - 1, d + n))
  const dos = (x: number) => String(x).padStart(2, '0')
  return `${s.getUTCFullYear()}-${dos(s.getUTCMonth() + 1)}-${dos(s.getUTCDate())}`
}

/**
 * Instante (ms) en que todas las unidades del trabajo estuvieron listas o entregadas por primera vez,
 * reproduciendo sus movimientos en orden; null si nunca pasó.
 */
function instanteCompleto(movs: Movimiento[], total: number, etapaPorId: Map<string, Etapa>): number | null {
  if (total <= 0) return null
  const hechas = (e: Etapa | undefined) => !!e && (e.esListo || e.esFinal)
  let n = 0
  const orden = movs.map((m, i) => ({ m, i, t: Date.parse(m.creadoEn) })).sort((a, b) => a.t - b.t || a.i - b.i)
  for (const { m, t } of orden) {
    const destino = etapaPorId.get(m.etapaDestinoId)
    const origen = m.etapaOrigenId === null ? undefined : etapaPorId.get(m.etapaOrigenId)
    if (hechas(destino)) n += m.cantidad
    if (hechas(origen)) n -= m.cantidad
    if (n >= total) return t
  }
  return null
}

/**
 * Tablero de producción para Administración, calculado solo con lo que ya carga la app
 * (cargarTodo): unidades por fase y área, urgentes, tiempo en taller, listos sin recorrido y
 * entregas planificadas. `ahoraIso`: instante actual (ISO).
 */
export function resumenProduccion(datos: DatosOperacion, ahoraIso: string): ResumenProduccion {
  const ahora = Date.parse(ahoraIso)
  const hoy = diaLocal(ahoraIso)
  const ahoraLocal = fechaHoraSantiago(ahoraIso)
  const finSemana = sumarDias(hoy, 7 - diaSemana(hoy))
  const etapaPorId = new Map(datos.etapas.map((e) => [e.id, e]))
  const clientePorId = new Map(datos.clientes.map((c) => [c.id, c]))
  const trabajoPorId = new Map<string, Trabajo>(datos.trabajos.map((t) => [t.id, t]))

  const lineaTrabajo = new Map<string, string>()
  const totalTrabajo = new Map<string, number>()
  for (const l of datos.lineas) {
    if (!trabajoPorId.has(l.trabajoId)) continue
    lineaTrabajo.set(l.id, l.trabajoId)
    totalTrabajo.set(l.trabajoId, (totalTrabajo.get(l.trabajoId) ?? 0) + l.cantidad)
  }

  // Unidades por trabajo y etapa, y movimientos por trabajo.
  const porTrabajo = new Map<string, Map<string, number>>()
  const movsTrabajo = new Map<string, Movimiento[]>()
  const despachadas = new Map<Area, { unidades: number; trabajos: Set<string> }>()
  const desdeDespacho = ahora - DIAS_DESPACHO * DIA_MS
  for (const m of datos.movimientos) {
    const tId = lineaTrabajo.get(m.lineaId)
    if (!tId) continue
    const dist = porTrabajo.get(tId) ?? new Map<string, number>()
    porTrabajo.set(tId, dist)
    dist.set(m.etapaDestinoId, (dist.get(m.etapaDestinoId) ?? 0) + m.cantidad)
    if (m.etapaOrigenId !== null) dist.set(m.etapaOrigenId, (dist.get(m.etapaOrigenId) ?? 0) - m.cantidad)
    const lista = movsTrabajo.get(tId) ?? []
    lista.push(m)
    movsTrabajo.set(tId, lista)

    const t = Date.parse(m.creadoEn)
    if (t < desdeDespacho || t > ahora) continue
    const destino = etapaPorId.get(m.etapaDestinoId)
    const origen = m.etapaOrigenId === null ? undefined : etapaPorId.get(m.etapaOrigenId)
    const area = trabajoPorId.get(tId)!.area
    const d = despachadas.get(area) ?? { unidades: 0, trabajos: new Set<string>() }
    despachadas.set(area, d)
    if (destino?.esFinal && !origen?.esFinal) {
      d.unidades += m.cantidad
      d.trabajos.add(tId)
    }
    if (origen?.esFinal && !destino?.esFinal) d.unidades -= m.cantidad // corrección de una entrega
  }

  const areas: ResumenArea[] = (['afilado', 'encuadernacion'] as const).map((area) => {
    const unidades = ceroFases()
    const trabajos = ceroFases()
    let enCurso = 0
    let sumaDias = 0
    let muestras = 0
    for (const t of datos.trabajos) {
      if (t.area !== area) continue
      const dist = porTrabajo.get(t.id)
      const total = totalTrabajo.get(t.id) ?? 0
      if (dist) {
        let pendientes = 0
        for (const [etapaId, n] of dist) {
          const etapa = etapaPorId.get(etapaId)
          if (!etapa || n <= 0 || etapa.esFinal) continue
          const fase = faseDeEtapa(etapa)
          if (fase === 'despachado') continue
          unidades[fase] += n
          trabajos[fase]++
          pendientes += n
        }
        if (pendientes > 0) enCurso++
      }
      const fin = instanteCompleto(movsTrabajo.get(t.id) ?? [], total, etapaPorId)
      if (fin !== null && fin >= ahora - DIAS_PROMEDIO * DIA_MS && fin <= ahora) {
        sumaDias += Math.max(0, fin - Date.parse(t.recibidoEn)) / DIA_MS
        muestras++
      }
    }
    const d = despachadas.get(area)
    unidades.despachado = Math.max(0, d?.unidades ?? 0)
    trabajos.despachado = d?.trabajos.size ?? 0
    return {
      area, unidades, trabajos, enCurso, muestras,
      promedioDias: muestras > 0 ? Math.round((sumaDias / muestras) * 10) / 10 : null,
    }
  })

  const filas = resumenListo(datos, hoy)
  const filaPorTrabajo = new Map(filas.map((f) => [f.trabajoId, f]))

  const urgentes: FilaUrgente[] = []
  for (const f of filas) {
    const t = trabajoPorId.get(f.trabajoId)!
    if (!t.urgente) continue
    const faltan = f.pendientes - f.listas
    if (faltan <= 0) continue
    urgentes.push({
      trabajoId: f.trabajoId, codigo: f.codigo, clienteNombre: f.clienteNombre, area: f.area, faltan, total: f.total,
      dias: Math.max(0, Math.floor((ahora - Date.parse(t.recibidoEn)) / DIA_MS)),
    })
  }
  urgentes.sort((a, b) => b.dias - a.dias || a.codigo.localeCompare(b.codigo))

  const paraRuta = filas.filter((f) => f.listas > 0 && f.salida === 'ruta_propia')
  const listosSinRecorrido = paraRuta.filter((f) => f.rutas.length === 0)
  const salenHoyEnRuta = paraRuta.filter((f) => f.proximaRuta?.fecha === hoy)
  const masAntiguoPrimero = (a: FilaListo, b: FilaListo) => (a.listoDesde ?? '').localeCompare(b.listoDesde ?? '')
  listosSinRecorrido.sort(masAntiguoPrimero)
  salenHoyEnRuta.sort((a, b) => a.clienteNombre.localeCompare(b.clienteNombre, 'es'))

  const planHoy: EntregaPlan[] = []
  const planSemana: EntregaPlan[] = []
  const planAtrasado: EntregaPlan[] = []
  for (const [trabajoId, plan] of planesPorTrabajo(datos.trabajos, datos.entregasParciales)) {
    const f = filaPorTrabajo.get(trabajoId)
    if (!f) continue // ya entregado completo
    const base = { trabajoId, codigo: f.codigo, clienteNombre: clientePorId.get(f.clienteId)?.nombre ?? f.clienteNombre, area: f.area, listas: f.listas }
    const items: EntregaPlan[] = plan.parciales.map((p) => ({ ...base, cuando: recortarFechaHora(p.planificada), tipo: 'parcial' as const, ...(p.cantidad ? { cantidad: p.cantidad } : {}) }))
    if (plan.entrega) items.push({ ...base, cuando: recortarFechaHora(plan.entrega), tipo: 'total' })
    for (const it of items) {
      const dia = it.cuando.slice(0, 10)
      if (it.tipo === 'total' && it.cuando < ahoraLocal) planAtrasado.push(it)
      else if (dia === hoy) planHoy.push(it)
      else if (dia > hoy && dia <= finSemana) planSemana.push(it)
    }
  }
  const porHora = (a: EntregaPlan, b: EntregaPlan) => a.cuando.localeCompare(b.cuando) || a.codigo.localeCompare(b.codigo)
  for (const l of [planHoy, planSemana, planAtrasado]) l.sort(porHora)

  return { areas, urgentes, listosSinRecorrido, salenHoyEnRuta, planHoy, planSemana, planAtrasado }
}
