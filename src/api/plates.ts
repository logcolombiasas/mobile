import { generateClient } from 'aws-amplify/api';

const client = generateClient();

export interface PlateCheckResult {
  found: boolean;
  plate: string;
  id?: string | null;
  vehicleType?: string | null;
  brand?: string | null;
  line?: string | null;
  color?: string | null;
  modelYear?: string | null;
  reason?: string | null;
  priority?: string | null;
  notes?: string | null;
}

export type DetectionStatus = 'alerta' | 'en_gestion' | 'capturado' | 'falso_positivo';

/** Desde dónde se leyó la placa: celular de un operario o cámara fija (ej. parqueadero) */
export type SourceType = 'movil' | 'fija';

export interface SightingContext {
  sourceType: SourceType;
  sourceName?: string;
  locationName?: string;
  latitude?: number;
  longitude?: number;
  /** Dirección aproximada (calle y número) */
  address?: string;
  /** Precisión del GPS en metros */
  accuracy?: number;
}

const CHECK_PLATE = /* GraphQL */ `
  query CheckPlate($plate: String!) {
    checkPlate(plate: $plate) {
      found plate id vehicleType brand line color modelYear reason priority notes
    }
  }
`;

const REPORT_SIGHTING = /* GraphQL */ `
  mutation ReportSighting(
    $plate: String!, $latitude: Float, $longitude: Float, $locationName: String,
    $address: String, $accuracy: Float, $sourceType: String, $sourceName: String, $rawText: String
  ) {
    reportSighting(
      plate: $plate, latitude: $latitude, longitude: $longitude, locationName: $locationName,
      address: $address, accuracy: $accuracy, sourceType: $sourceType, sourceName: $sourceName, rawText: $rawText
    ) {
      found plate id vehicleType brand line color modelYear reason priority notes
    }
  }
`;

const CREATE_DETECTION = /* GraphQL */ `
  mutation CreatePlateDetection($input: CreatePlateDetectionInput!) {
    createPlateDetection(input: $input) { id status }
  }
`;

const UPDATE_DETECTION = /* GraphQL */ `
  mutation UpdatePlateDetection($input: UpdatePlateDetectionInput!) {
    updatePlateDetection(input: $input) { id status }
  }
`;

async function run<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res: any = await client.graphql({ query, variables, authMode: 'userPool' });
  if (res.errors?.length) throw new Error(res.errors[0].message);
  return res.data as T;
}

/** Consulta el endpoint `checkPlate` del backend Amplify (AppSync + Cognito). */
export async function checkPlate(plate: string): Promise<PlateCheckResult> {
  const data = await run<{ checkPlate: PlateCheckResult }>(CHECK_PLATE, { plate });
  return data.checkPlate;
}

/**
 * Verifica la placa contra el listado y la guarda en el historial de lecturas
 * (endpoint `reportSighting`), esté o no en el listado.
 */
export async function reportSighting(plate: string, rawText: string, ctx: SightingContext): Promise<PlateCheckResult> {
  const data = await run<{ reportSighting: PlateCheckResult }>(REPORT_SIGHTING, {
    plate,
    rawText,
    sourceType: ctx.sourceType,
    sourceName: ctx.sourceName,
    locationName: ctx.locationName,
    latitude: ctx.latitude,
    longitude: ctx.longitude,
    address: ctx.address,
    accuracy: ctx.accuracy,
  });
  return data.reportSighting;
}

export async function createDetection(input: {
  plate: string;
  rawText?: string;
  wantedPlateId?: string | null;
  latitude?: number;
  longitude?: number;
  locationName?: string;
  address?: string;
  accuracy?: number;
  sourceType?: SourceType;
  detectedBy?: string;
}): Promise<string | undefined> {
  const data = await run<{ createPlateDetection: { id: string } }>(CREATE_DETECTION, {
    input: { ...input, status: 'alerta', detectedAt: new Date().toISOString() },
  });
  return data.createPlateDetection?.id;
}

export async function updateDetectionStatus(id: string, status: DetectionStatus, notes?: string) {
  await run(UPDATE_DETECTION, { input: { id, status, ...(notes ? { notes } : {}) } });
}

// ─── Ficha de captura ───────────────────────────────────────────────────────

/** Estado del oficio del juzgado. Solo el administrador lo cambia desde el panel web. */
export type CourtOrderStatus = 'sin_oficio' | 'solicitado' | 'habilitado';

/** Datos de la placa para llenar a mano el formato de inventario impreso */
export interface CaptureSheet {
  id: string;
  plate: string;
  vehicleType?: string | null;
  brand?: string | null;
  line?: string | null;
  color?: string | null;
  modelYear?: string | null;
  owner?: string | null;
  reason?: string | null;
  notes?: string | null;
  service?: string | null;
  bodyType?: string | null;
  engineNumber?: string | null;
  serialNumber?: string | null;
  pledge?: string | null;
  ownerDocument?: string | null;
  ownerPhone?: string | null;
  ownerAddress?: string | null;
  ownerEmail?: string | null;
  court?: string | null;
  processNumber?: string | null;
  reference?: string | null;
  courtOrderNumber?: string | null;
  plaintiff?: string | null;
  plaintiffId?: string | null;
  defendant?: string | null;
  defendantId?: string | null;
  courtOrderPath?: string | null;
}

export interface DetectionState {
  id: string;
  status?: DetectionStatus | null;
  courtOrderStatus?: CourtOrderStatus | null;
  closingPhotos?: string[] | null;
}

const CAPTURE_SHEET = /* GraphQL */ `
  query CaptureSheet($wantedPlateId: ID!) {
    captureSheet(wantedPlateId: $wantedPlateId) {
      id plate vehicleType brand line color modelYear owner reason notes
      service bodyType engineNumber serialNumber pledge
      ownerDocument ownerPhone ownerAddress ownerEmail
      court processNumber reference courtOrderNumber plaintiff plaintiffId defendant defendantId
      courtOrderPath
    }
  }
`;

const GET_DETECTION = /* GraphQL */ `
  query GetPlateDetection($id: ID!) {
    getPlateDetection(id: $id) { id status courtOrderStatus closingPhotos }
  }
`;

const ON_DETECTION_UPDATE = /* GraphQL */ `
  subscription OnUpdatePlateDetection($filter: ModelSubscriptionPlateDetectionFilterInput) {
    onUpdatePlateDetection(filter: $filter) { id status courtOrderStatus closingPhotos }
  }
`;

const CLOSE_DETECTION = /* GraphQL */ `
  mutation CloseDetection($input: UpdatePlateDetectionInput!) {
    updatePlateDetection(input: $input) { id status closingPhotos }
  }
`;

export async function getCaptureSheet(wantedPlateId: string): Promise<CaptureSheet | null> {
  const data = await run<{ captureSheet: CaptureSheet | null }>(CAPTURE_SHEET, { wantedPlateId });
  return data.captureSheet;
}

export async function getDetection(id: string): Promise<DetectionState | null> {
  const data = await run<{ getPlateDetection: DetectionState | null }>(GET_DETECTION, { id });
  return data.getPlateDetection;
}

/** Avisa en vivo cuando el administrador cambia la detección (ej. habilita la captura) */
export function watchDetection(id: string, onChange: (d: DetectionState) => void): () => void {
  const sub = (client.graphql({
    query: ON_DETECTION_UPDATE,
    variables: { filter: { id: { eq: id } } },
    authMode: 'userPool',
  }) as any).subscribe({
    next: ({ data }: any) => {
      const d = data?.onUpdatePlateDetection;
      if (d?.id === id) onChange(d);
    },
    error: (e: unknown) => console.warn('Suscripción de la detección', e),
  });
  return () => sub.unsubscribe();
}

/** Marca la captura como terminada con las fotos de cierre (rutas en Storage) */
export async function closeCapture(id: string, closingPhotos: string[]) {
  await run(CLOSE_DETECTION, {
    input: { id, status: 'capturado', closingPhotos, capturedAt: new Date().toISOString() },
  });
}
