import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Repo } from '../../data/repo'
import { DIAS_DESPACHO, DIAS_PROMEDIO, resumenProduccion, type EntregaPlan, type ResumenArea } from '../../dominio/dashboard'
import { etiquetaPlanificada } from '../../dominio/planificacion'
import type { FilaListo } from '../../dominio/listo'
import { useDatosEnVivo } from '../useDatosEnVivo'
import { COLOR_AREA } from '../colorArea'
import { COLOR_FASE, NOMBRE_FASE, type Fase } from '../colorEtapa'

const NOMBRE_AREA = { afilado: 'Afilado', encuadernacion: 'Encuadernación' } as const
const FASES: Fase[] = ['recibido', 'taller', 'listo', 'despachado']
/** Fondo lleno de cada fase para las cifras grandes (clases completas para Tailwind). */
const CIFRA: Record<Fase, string> = {
  recibido: 'bg-blue-50 border-blue-500 text-blue-900',
  taller: 'bg-orange-50 border-orange-500 text-orange-900',
  listo: 'bg-green-50 border-green-500 text-green-900',
  despachado: 'bg-fuchsia-50 border-fuchsia-500 text-fuchsia-900',
}

const u = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`
const tr = (n: number) => `${n} ${n === 1 ? 'trabajo' : 'trabajos'}`
const dias = (n: number) => `${String(n).replace('.', ',')} ${n === 1 ? 'día' : 'días'}`

function TarjetaArea({ r }: { r: ResumenArea }) {
  const area = COLOR_AREA[r.area]
  return (
    <section aria-label={`Resumen ${NOMBRE_AREA[r.area]}`} className={`flex flex-col gap-3 rounded border-l-8 ${area.borde} bg-white p-3 shadow-sm`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold"><span className={area.etiqueta}>{NOMBRE_AREA[r.area]}</span></h2>
        <span className="text-slate-700">{tr(r.enCurso)} en curso</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FASES.map((f) => (
          <div key={f} className={`flex flex-col rounded border-t-4 p-2 ${CIFRA[f]}`}>
            <span className="text-sm font-semibold">{f === 'despachado' ? `Despachado (${DIAS_DESPACHO} días)` : f === 'listo' && r.area === 'encuadernacion' ? 'Terminado' : NOMBRE_FASE[f]}</span>
            <span className="text-3xl font-bold" data-testid={`${r.area}-${f}`}>{r.unidades[f]}</span>
            <span className="text-sm">{r.unidades[f] === 1 ? 'unidad' : 'unidades'} · {tr(r.trabajos[f])}</span>
          </div>
        ))}
      </div>
      <p className="text-slate-700">
        Tiempo promedio en taller:{' '}
        {r.promedioDias === null ? (
          <span className="text-slate-500">sin trabajos terminados en los últimos {DIAS_PROMEDIO} días</span>
        ) : (
          <span className="font-semibold text-slate-900">{dias(r.promedioDias)}</span>
        )}
        {r.promedioDias !== null && <span className="text-sm text-slate-500"> (desde la recepción hasta quedar listo; {tr(r.muestras)} de los últimos {DIAS_PROMEDIO} días)</span>}
      </p>
    </section>
  )
}

function Bloque({ titulo, cuenta, tono, vacio, children }: { titulo: string; cuenta: number; tono: string; vacio: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <div className={`flex items-baseline justify-between gap-2 border-b-4 pb-1 ${tono}`}>
        <h2 className="text-xl font-bold">{titulo}</h2>
        <span className="text-lg font-bold">{cuenta}</span>
      </div>
      {cuenta === 0 ? <p className="text-slate-600">{vacio}</p> : <ul className="flex flex-col gap-2">{children}</ul>}
    </section>
  )
}

function Fila({ area, children, derecha }: { area: keyof typeof COLOR_AREA; children: ReactNode; derecha?: ReactNode }) {
  return (
    <li className={`flex items-start justify-between gap-3 rounded border-l-8 ${COLOR_AREA[area].borde} bg-white p-3 shadow-sm`}>
      <div>{children}</div>
      {derecha && <span className="whitespace-nowrap text-right font-semibold">{derecha}</span>}
    </li>
  )
}

const filaPlan = (e: EntregaPlan, i: number) => (
  <Fila key={`${e.trabajoId}-${e.tipo}-${e.cuando}-${i}`} area={e.area} derecha={etiquetaPlanificada(e.cuando)}>
    <p className="text-lg font-semibold">{e.clienteNombre}</p>
    <p className="text-slate-700">
      Trabajo {e.codigo} · {e.tipo === 'total' ? 'Entrega total' : `Entrega parcial${e.cantidad ? ` de ${u(e.cantidad)}` : ''}`} ·{' '}
      <span className={e.listas > 0 ? 'font-semibold text-green-800' : 'text-slate-600'}>{e.listas > 0 ? `${u(e.listas)} listas` : 'nada listo aún'}</span>
    </p>
  </Fila>
)

const filaListo = (f: FilaListo, derecha?: string) => (
  <Fila key={f.trabajoId} area={f.area} derecha={derecha}>
    <p className="text-lg font-semibold">{f.clienteNombre}</p>
    <p className="text-slate-700">Trabajo {f.codigo} · <span className="font-semibold text-green-800">{u(f.listas)} listas</span> de {f.pendientes} por entregar</p>
  </Fila>
)

/** Se refresca cada minuto para que "hoy", los atrasos y los días se mantengan al día con la pantalla abierta. */
function useAhora(): string {
  const [ahora, setAhora] = useState(() => new Date().toISOString())
  useEffect(() => {
    const id = setInterval(() => setAhora(new Date().toISOString()), 60_000)
    return () => clearInterval(id)
  }, [])
  return ahora
}

/** Tablero de producción (Administración → Producción): vista consolidada del trabajo en curso, en vivo. */
export default function Produccion({ repo }: { repo: Repo }) {
  const { datos, error, conectado } = useDatosEnVivo(repo)
  const ahora = useAhora()
  const r = useMemo(() => (datos ? resumenProduccion(datos, ahora) : null), [datos, ahora])

  if (error && !r) return <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{error}</p>
  if (!r) return <p>Cargando…</p>

  return (
    <div className="flex flex-col gap-6">
      {!conectado && <p role="status" className="text-sm text-amber-700">Reconectando…</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{error}</p>}

      <div className="flex flex-wrap gap-2" aria-label="Colores de estado">
        {FASES.map((f) => <span key={f} className={COLOR_FASE[f].etiqueta}>{NOMBRE_FASE[f]}</span>)}
      </div>

      <div className="flex flex-col gap-3">
        {r.areas.map((a) => <TarjetaArea key={a.area} r={a} />)}
      </div>

      <Bloque titulo="Urgentes pendientes" cuenta={r.urgentes.length} tono="border-red-500" vacio="No hay trabajos urgentes sin terminar.">
        {r.urgentes.map((x) => (
          <Fila key={x.trabajoId} area={x.area} derecha={x.dias === 0 ? 'recibido hoy' : `hace ${dias(x.dias)}`}>
            <p className="text-lg font-semibold">
              {x.clienteNombre}
              <span className="ml-2 rounded bg-red-100 px-2 text-sm font-bold text-red-800">Urgente</span>
            </p>
            <p className="text-slate-700">Trabajo {x.codigo} · faltan {x.faltan} de {u(x.total)}</p>
          </Fila>
        ))}
      </Bloque>

      {r.planAtrasado.length > 0 && (
        <Bloque titulo="Entregas planificadas atrasadas" cuenta={r.planAtrasado.length} tono="border-red-500" vacio="">
          {r.planAtrasado.map(filaPlan)}
        </Bloque>
      )}

      <Bloque titulo="Entregas planificadas hoy" cuenta={r.planHoy.length + r.salenHoyEnRuta.length} tono={COLOR_FASE.despachado.borde} vacio="No hay entregas planificadas para hoy.">
        {r.planHoy.map(filaPlan)}
        {r.salenHoyEnRuta.map((f) => filaListo(f, `Ruta ${f.proximaRuta?.recorridoNombre ?? ''}`))}
      </Bloque>

      <Bloque titulo="Resto de la semana" cuenta={r.planSemana.length} tono={COLOR_FASE.despachado.borde} vacio="No hay más entregas planificadas esta semana.">
        {r.planSemana.map(filaPlan)}
      </Bloque>

      <Bloque titulo="Listos sin recorrido asignado" cuenta={r.listosSinRecorrido.length} tono="border-amber-500" vacio="Todos los trabajos listos para la ruta tienen recorrido.">
        {r.listosSinRecorrido.map((f) => filaListo(f, 'Asignar recorrido'))}
      </Bloque>
      {r.listosSinRecorrido.length > 0 && (
        <p className="-mt-4 text-sm text-slate-600">Salen en ruta propia, pero el cliente no está en ningún recorrido. Asígnalo en la pestaña Clientes.</p>
      )}
    </div>
  )
}
