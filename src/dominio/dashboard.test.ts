import { describe, it, expect } from 'vitest'
import { resumenProduccion } from './dashboard'
import type { DatosOperacion } from './listo'
import type { Asignacion, Cliente, Etapa, Linea, Movimiento, Recorrido, Trabajo } from './tipos'

const etapas: Etapa[] = [
  { id: 'a1', area: 'afilado', orden: 1, nombre: 'Recibido', esListo: false, esFinal: false },
  { id: 'a2', area: 'afilado', orden: 2, nombre: 'En taller', esListo: false, esFinal: false },
  { id: 'a3', area: 'afilado', orden: 3, nombre: 'Afilado', esListo: true, esFinal: false },
  { id: 'a4', area: 'afilado', orden: 4, nombre: 'Entregado', esListo: false, esFinal: true },
  { id: 'b1', area: 'encuadernacion', orden: 1, nombre: 'Recibido', esListo: false, esFinal: false },
  { id: 'b2', area: 'encuadernacion', orden: 2, nombre: 'En producción', esListo: false, esFinal: false },
  { id: 'b3', area: 'encuadernacion', orden: 3, nombre: 'Terminado', esListo: true, esFinal: false },
  { id: 'b4', area: 'encuadernacion', orden: 4, nombre: 'Entregado', esListo: false, esFinal: true },
]
// 2026-11-25 es miércoles; 15:00 UTC = 12:00 en Santiago (verano, UTC-3).
const AHORA = '2026-11-25T15:00:00Z'
const recorridos: Recorrido[] = [{ id: 'r1', nombre: 'Norte', dia: 3, camioneta: 'C1', lejano: false }]
const clientes: Cliente[] = [
  { id: 'c1', nombre: 'Imprenta Sur', rut: '1-9' },
  { id: 'c2', nombre: 'Sin Ruta SpA', rut: '2-7' },
]
const asignaciones: Asignacion[] = [{ clienteId: 'c1', recorridoId: 'r1', fija: true, orden: 0 }]
const trab = (id: string, numeroArea: number, p: Partial<Trabajo> = {}): Trabajo => ({
  id, numero: numeroArea, numeroArea, clienteId: 'c1', area: 'afilado', entrada: 'cliente', salida: 'cliente',
  recibidoEn: '2026-11-20T12:00:00Z', urgente: false, ...p,
})
const lin = (id: string, trabajoId: string, cantidad: number): Linea => ({ id, trabajoId, producto: 'X', cantidad })
let n = 0
const mov = (lineaId: string, cantidad: number, o: string | null, d: string, creadoEn: string): Movimiento => ({
  id: `m${n++}`, lineaId, cantidad, etapaOrigenId: o, etapaDestinoId: d, usuarioId: 'u', creadoEn,
})
const datos = (p: Partial<DatosOperacion>): DatosOperacion => ({
  trabajos: [], lineas: [], movimientos: [], etapas, clientes, recorridos, asignaciones, ...p,
})

describe('resumenProduccion', () => {
  it('cuenta unidades y trabajos por fase y área; despachado = entregas de los últimos 7 días', () => {
    const r = resumenProduccion(datos({
      trabajos: [trab('t1', 1), trab('t2', 2), trab('t3', 1, { area: 'encuadernacion' }), trab('t4', 3)],
      lineas: [lin('l1', 't1', 10), lin('l2', 't2', 4), lin('l3', 't3', 5), lin('l4', 't4', 2)],
      movimientos: [
        mov('l1', 10, null, 'a1', '2026-11-20T12:00:00Z'),
        mov('l1', 6, 'a1', 'a2', '2026-11-21T12:00:00Z'),
        mov('l1', 2, 'a2', 'a3', '2026-11-22T12:00:00Z'),
        mov('l2', 4, null, 'a1', '2026-11-20T12:00:00Z'),
        mov('l2', 4, 'a1', 'a3', '2026-11-21T12:00:00Z'),
        mov('l2', 3, 'a3', 'a4', '2026-11-24T12:00:00Z'),
        mov('l3', 5, null, 'b1', '2026-11-20T12:00:00Z'),
        // t4: entregado hace más de 7 días, no cuenta como despachado.
        mov('l4', 2, null, 'a1', '2026-11-01T12:00:00Z'),
        mov('l4', 2, 'a1', 'a3', '2026-11-02T12:00:00Z'),
        mov('l4', 2, 'a3', 'a4', '2026-11-03T12:00:00Z'),
      ],
    }), AHORA)
    const af = r.areas.find((a) => a.area === 'afilado')!
    expect(af.unidades).toEqual({ recibido: 4, taller: 4, listo: 3, despachado: 3 })
    expect(af.trabajos).toEqual({ recibido: 1, taller: 1, listo: 2, despachado: 1 })
    expect(af.enCurso).toBe(2)
    const en = r.areas.find((a) => a.area === 'encuadernacion')!
    expect(en.unidades).toEqual({ recibido: 5, taller: 0, listo: 0, despachado: 0 })
  })

  it('tiempo promedio: días desde la recepción hasta que todo quedó listo, solo de los últimos 30 días', () => {
    const r = resumenProduccion(datos({
      trabajos: [trab('t1', 1, { recibidoEn: '2026-11-20T12:00:00Z' }), trab('t2', 2, { recibidoEn: '2026-11-22T12:00:00Z' }), trab('t3', 3, { recibidoEn: '2026-09-01T12:00:00Z' })],
      lineas: [lin('l1', 't1', 2), lin('l2', 't2', 1), lin('l3', 't3', 1)],
      movimientos: [
        mov('l1', 2, null, 'a1', '2026-11-20T12:00:00Z'),
        mov('l1', 1, 'a1', 'a3', '2026-11-21T12:00:00Z'),
        mov('l1', 1, 'a1', 'a3', '2026-11-24T12:00:00Z'), // 4 días
        mov('l2', 1, null, 'a1', '2026-11-22T12:00:00Z'),
        mov('l2', 1, 'a1', 'a3', '2026-11-23T12:00:00Z'), // 1 día, y luego se entrega (sigue contando)
        mov('l2', 1, 'a3', 'a4', '2026-11-24T12:00:00Z'),
        mov('l3', 1, null, 'a1', '2026-09-01T12:00:00Z'),
        mov('l3', 1, 'a1', 'a3', '2026-09-05T12:00:00Z'), // fuera de la ventana
      ],
    }), AHORA)
    const af = r.areas.find((a) => a.area === 'afilado')!
    expect(af.promedioDias).toBe(2.5)
    expect(af.muestras).toBe(2)
    expect(r.areas.find((a) => a.area === 'encuadernacion')!.promedioDias).toBeNull()
  })

  it('urgentes con unidades sin terminar, el más antiguo primero; un urgente todo listo no aparece', () => {
    const r = resumenProduccion(datos({
      trabajos: [
        trab('t1', 1, { urgente: true, recibidoEn: '2026-11-24T12:00:00Z' }),
        trab('t2', 2, { urgente: true, recibidoEn: '2026-11-20T12:00:00Z', clienteId: 'c2' }),
        trab('t3', 3, { urgente: true }),
        trab('t4', 4),
      ],
      lineas: [lin('l1', 't1', 3), lin('l2', 't2', 2), lin('l3', 't3', 1), lin('l4', 't4', 1)],
      movimientos: [
        mov('l1', 3, null, 'a1', '2026-11-24T12:00:00Z'),
        mov('l1', 1, 'a1', 'a3', '2026-11-24T13:00:00Z'),
        mov('l2', 2, null, 'a1', '2026-11-20T12:00:00Z'),
        mov('l3', 1, null, 'a1', '2026-11-20T12:00:00Z'),
        mov('l3', 1, 'a1', 'a3', '2026-11-21T12:00:00Z'),
        mov('l4', 1, null, 'a1', '2026-11-20T12:00:00Z'),
      ],
    }), AHORA)
    expect(r.urgentes.map((x) => [x.codigo, x.faltan, x.total, x.dias])).toEqual([['A-002', 2, 2, 5], ['A-001', 2, 3, 1]])
  })

  it('listos para la ruta propia: sin recorrido, y los que salen hoy', () => {
    const r = resumenProduccion(datos({
      trabajos: [trab('t1', 1, { salida: 'ruta_propia' }), trab('t2', 2, { salida: 'ruta_propia', clienteId: 'c2' }), trab('t3', 3, { clienteId: 'c2' })],
      lineas: [lin('l1', 't1', 1), lin('l2', 't2', 1), lin('l3', 't3', 1)],
      movimientos: ['l1', 'l2', 'l3'].flatMap((l) => [mov(l, 1, null, 'a1', '2026-11-20T12:00:00Z'), mov(l, 1, 'a1', 'a3', '2026-11-21T12:00:00Z')]),
    }), AHORA)
    expect(r.listosSinRecorrido.map((f) => f.codigo)).toEqual(['A-002'])
    expect(r.salenHoyEnRuta.map((f) => f.codigo)).toEqual(['A-001'])
  })

  it('entregas planificadas: hoy, resto de la semana (hasta el domingo) y totales atrasadas', () => {
    const e = (id: string, numeroArea: number, entregaPlanificada?: string) => trab(id, numeroArea, { area: 'encuadernacion', entregaPlanificada })
    const r = resumenProduccion(datos({
      trabajos: [e('t1', 1, '2026-11-25T16:00'), e('t2', 2, '2026-11-29T10:00'), e('t3', 3, '2026-11-30T10:00'), e('t4', 4, '2026-11-24T10:00'), e('t5', 5)],
      lineas: [1, 2, 3, 4, 5].map((i) => lin(`l${i}`, `t${i}`, 10)),
      movimientos: [1, 2, 3, 4, 5].map((i) => mov(`l${i}`, 10, null, 'b1', '2026-11-20T12:00:00Z')),
      entregasParciales: [{ id: 'p1', trabajoId: 't5', planificada: '2026-11-25T09:00', cantidad: 4 }],
    }), AHORA)
    expect(r.planHoy.map((x) => [x.codigo, x.tipo, x.cuando])).toEqual([['E-005', 'parcial', '2026-11-25T09:00'], ['E-001', 'total', '2026-11-25T16:00']])
    expect(r.planSemana.map((x) => x.codigo)).toEqual(['E-002'])
    expect(r.planAtrasado.map((x) => x.codigo)).toEqual(['E-004'])
  })
})
