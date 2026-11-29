import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Maestros from './Maestros'
import { crearMemoryRepo } from '../../data/memoryRepo'
import type { Etapa } from '../../dominio/tipos'

const etapas: Etapa[] = [
  { id: 'a1', area: 'afilado', orden: 1, nombre: 'Recibido', esListo: false, esFinal: false },
  { id: 'a2', area: 'afilado', orden: 2, nombre: 'Afilado', esListo: true, esFinal: false },
  { id: 'a3', area: 'afilado', orden: 3, nombre: 'Entregado', esListo: false, esFinal: true },
]

describe('Administración → Producción', () => {
  it('muestra el resumen por área, los urgentes y los listos sin recorrido', async () => {
    const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
    const repo = crearMemoryRepo({
      etapas,
      clientes: [{ id: 'c1', nombre: 'Imprenta Sur', rut: '1-9' }],
      trabajos: [
        { id: 't1', numero: 1, numeroArea: 1, clienteId: 'c1', area: 'afilado', entrada: 'cliente', salida: 'ruta_propia', recibidoEn: hace(30), urgente: true },
      ],
      lineas: [{ id: 'l1', trabajoId: 't1', producto: 'Cuchillo', cantidad: 5 }],
      movimientos: [
        { id: 'm1', lineaId: 'l1', cantidad: 5, etapaOrigenId: null, etapaDestinoId: 'a1', usuarioId: 'u', creadoEn: hace(30) },
        { id: 'm2', lineaId: 'l1', cantidad: 2, etapaOrigenId: 'a1', etapaDestinoId: 'a2', usuarioId: 'u', creadoEn: hace(2) },
      ],
    })
    render(<Maestros repo={repo} pestanaInicial="produccion" />)

    expect(await screen.findByTestId('afilado-recibido')).toHaveTextContent('3')
    expect(screen.getByTestId('afilado-listo')).toHaveTextContent('2')
    expect(screen.getByTestId('encuadernacion-recibido')).toHaveTextContent('0')
    const urgentes = screen.getByRole('region', { name: 'Urgentes pendientes' })
    expect(within(urgentes).getByText(/A-001 · faltan 3 de 5 unidades/)).toBeInTheDocument()
    const sinRuta = screen.getByRole('region', { name: 'Listos sin recorrido asignado' })
    expect(within(sinRuta).getByText('Imprenta Sur')).toBeInTheDocument()
  })

  it('la pestaña Producción está en Administración junto a los maestros', async () => {
    render(<Maestros repo={crearMemoryRepo({ etapas })} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Producción' }))
    expect(await screen.findByRole('region', { name: 'Resumen Afilado' })).toBeInTheDocument()
  })
})
