/**
 * The usual repairs of a phone and tablet workshop, without a model. They are
 * created without a price and not available: the owner sets the price and
 * turns them on. The categories are the ones the price list already uses, so
 * the bench minutes feed the suggested price of each model's rate.
 */
export interface DefaultService {
  name: string;
  category: string;
  description: string;
  labourMinutes: number;
  estimatedTime: string;
}

export const DEFAULT_SERVICES: readonly DefaultService[] = [
  {
    name: 'Diagnóstico',
    category: 'Diagnóstico',
    description: 'Revisión del equipo y presupuesto de la reparación',
    labourMinutes: 15,
    estimatedTime: '1-2 días',
  },
  {
    name: 'Cambio de pantalla',
    category: 'Pantalla',
    description: 'Sustitución de la pantalla y el táctil',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
  },
  {
    name: 'Cambio de batería',
    category: 'Batería',
    description: 'Sustitución de la batería',
    labourMinutes: 30,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de conector de carga',
    category: 'Conector de carga',
    description: 'Sustitución del conector o la placa de carga',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
  },
  {
    name: 'Cambio de cámara trasera',
    category: 'Cámara trasera',
    description: 'Sustitución de la cámara trasera',
    labourMinutes: 40,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de cámara frontal',
    category: 'Cámara frontal',
    description: 'Sustitución de la cámara frontal',
    labourMinutes: 40,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de lente de cámara',
    category: 'Lente de cámara',
    description: 'Sustitución del cristal de la cámara',
    labourMinutes: 20,
    estimatedTime: '30 min',
  },
  {
    name: 'Cambio de altavoz',
    category: 'Altavoz',
    description: 'Sustitución del altavoz inferior',
    labourMinutes: 30,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de auricular',
    category: 'Auricular',
    description: 'Sustitución del auricular de llamada',
    labourMinutes: 30,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de micrófono',
    category: 'Micrófono',
    description: 'Sustitución del micrófono',
    labourMinutes: 40,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de tapa trasera',
    category: 'Tapa trasera',
    description: 'Sustitución de la tapa trasera',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
  },
  {
    name: 'Cambio de botón de encendido',
    category: 'Botón encendido',
    description: 'Sustitución del botón o su flex',
    labourMinutes: 40,
    estimatedTime: '1 h',
  },
  {
    name: 'Cambio de botones de volumen',
    category: 'Botones de volumen',
    description: 'Sustitución de los botones o su flex',
    labourMinutes: 40,
    estimatedTime: '1 h',
  },
  {
    name: 'Limpieza por líquido',
    category: 'Daños por líquido',
    description: 'Limpieza de la placa y revisión tras un líquido',
    labourMinutes: 60,
    estimatedTime: '24-48 h',
  },
  {
    name: 'Software y restauración',
    category: 'Software',
    description: 'Actualización, restauración o copia de datos',
    labourMinutes: 30,
    estimatedTime: '1 h',
  },
];
