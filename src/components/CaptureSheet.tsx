import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  CaptureSheet as Sheet, closeCapture, CourtOrderStatus, getCaptureSheet, getDetection, watchDetection,
} from '../api/plates';
import { fileUrl, uploadClosingPhoto } from '../storage/files';
import { colors } from '../theme/colors';
import { Button, PlateBadge } from './ui';

/** Revisión periódica del oficio por si la suscripción en vivo se cae (sin señal, app en segundo plano) */
const POLL_MS = 20_000;
const MAX_VEHICLE_PHOTOS = 6;

const ON_SITE = 'llenar en el sitio';

const COURT_ORDER: Record<CourtOrderStatus, { title: string; text: string; bg: string }> = {
  sin_oficio: {
    title: 'Esperando oficio',
    text: 'El administrador ya recibió la alerta y está revisando el oficio del juzgado.',
    bg: '#475569',
  },
  solicitado: {
    title: 'Oficio solicitado al juzgado',
    text: 'Te avisamos aquí apenas el administrador lo reciba y habilite la captura.',
    bg: '#b45309',
  },
  habilitado: {
    title: 'Captura habilitada',
    text: 'El oficio está listo. Puedes verlo y continuar con el inventario.',
    bg: colors.success,
  },
};

type Row = [label: string, value?: string | null, onSite?: boolean];

export interface CaptureContext {
  detectionId: string;
  wantedPlateId?: string | null;
  plate: string;
  /** Dirección o lugar donde se detectó (para el campo CIUDAD del formato) */
  place?: string;
  startedAt: number;
}

/**
 * Ficha para llenar a mano el formato impreso de inventario (Ley 1676 de 2013):
 * muestra los datos en el mismo orden del formato, el estado del oficio en vivo
 * y al final pide las fotos de cierre para marcar el vehículo como capturado.
 */
export function CaptureSheet({ ctx, onClose }: { ctx: CaptureContext; onClose: () => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(true);
  const [courtOrder, setCourtOrder] = useState<CourtOrderStatus>('sin_oficio');
  const [formPhoto, setFormPhoto] = useState<string | null>(null);
  const [vehiclePhotos, setVehiclePhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const loadSheet = useCallback(async () => {
    if (!ctx.wantedPlateId) return;
    try {
      setSheet(await getCaptureSheet(ctx.wantedPlateId));
    } catch (e) {
      console.warn('No se pudo cargar la ficha', e);
    }
  }, [ctx.wantedPlateId]);

  const refreshCourtOrder = useCallback(async () => {
    try {
      const d = await getDetection(ctx.detectionId);
      if (d?.courtOrderStatus) setCourtOrder(d.courtOrderStatus);
    } catch {}
  }, [ctx.detectionId]);

  useEffect(() => {
    Promise.all([loadSheet(), refreshCourtOrder()]).finally(() => setLoading(false));
    const stop = watchDetection(ctx.detectionId, d => {
      if (d.courtOrderStatus) setCourtOrder(d.courtOrderStatus);
    });
    const timer = setInterval(refreshCourtOrder, POLL_MS);
    return () => { stop(); clearInterval(timer); };
  }, []);

  // Al habilitar, el admin pudo completar los datos del juzgado o subir el PDF: se recarga la ficha
  useEffect(() => {
    if (courtOrder === 'habilitado') loadSheet();
  }, [courtOrder]);

  const openCourtOrder = async () => {
    if (!sheet?.courtOrderPath) return;
    try {
      await Linking.openURL(await fileUrl(sheet.courtOrderPath));
    } catch {
      setMessage('No se pudo abrir el oficio. Revisa la conexión.');
    }
  };

  const takePhoto = async (): Promise<string | null> => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setMessage('Se necesita permiso de cámara para tomar las fotos de cierre.');
      return null;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
    return result.canceled ? null : result.assets[0]?.uri ?? null;
  };

  const finish = async () => {
    if (!formPhoto) return;
    setSaving(true);
    setMessage('');
    try {
      const paths: string[] = [];
      for (const [i, uri] of [formPhoto, ...vehiclePhotos].entries()) {
        paths.push(await uploadClosingPhoto(ctx.detectionId, uri, i));
      }
      await closeCapture(ctx.detectionId, paths);
      onClose();
    } catch (e) {
      console.warn('No se pudo cerrar la captura', e);
      setMessage('No se pudieron subir las fotos. Revisa la conexión e intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const s = sheet;
  const started = new Date(ctx.startedAt);
  const sections: [title: string, rows: Row[]][] = [
    ['Encabezado', [
      ['Ciudad', ctx.place],
      ['Fecha', started.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' })],
      ['Hora', started.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })],
    ]],
    ['Datos del propietario o conductor', [
      ['Nombre', s?.owner],
      ['C.C.', s?.ownerDocument],
      ['Teléfono / celular', s?.ownerPhone],
      ['E-mail', s?.ownerEmail],
      ['Dirección', s?.ownerAddress],
    ]],
    ['Datos del vehículo', [
      ['Llaves', null, true],
      ['Placa', s?.plate ?? ctx.plate],
      ['Color', s?.color],
      ['Marca', s?.brand],
      ['Servicio', s?.service],
      ['Línea', [s?.line, s?.modelYear].filter(Boolean).join(' · ')],
      ['Carrocería', s?.bodyType ?? s?.vehicleType],
      ['Prenda', s?.pledge],
      ['Puertas', null, true],
      ['No. motor', s?.engineNumber],
      ['Kilometraje', null, true],
      ['No. serie', s?.serialNumber],
      ['Documentos', null, true],
    ]],
    ['Inventario', [
      ['Cantidades y estado (bueno / regular / malo)', null, true],
      ['Estado de pintura y latonería', null, true],
    ]],
    ['Datos de la solicitud', [
      ['Juzgado No.', s?.court],
      ['Proceso', s?.processNumber],
      ['Referencia', s?.reference],
      ['Oficio', s?.courtOrderNumber],
      ['Demandante', s?.plaintiff],
      ['C.C./NIT demandante', s?.plaintiffId],
      ['Demandado', s?.defendant],
      ['C.C./NIT demandado', s?.defendantId],
      ['Rep. Policía Nacional, placa, celular y zona', null, true],
    ]],
  ];

  const order = COURT_ORDER[courtOrder] ?? COURT_ORDER.sin_oficio;
  const enabled = courtOrder === 'habilitado';

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Ficha de captura</Text>
          <PlateBadge plate={ctx.plate} />
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.banner, { backgroundColor: order.bg }]}>
            <Text style={styles.bannerTitle}>{enabled ? '✅ ' : '⏳ '}{order.title}</Text>
            <Text style={styles.bannerText}>{order.text}</Text>
            {enabled && !!s?.courtOrderPath && (
              <Pressable style={styles.bannerButton} onPress={openCourtOrder}>
                <Text style={styles.bannerButtonText}>📄 Ver oficio (PDF)</Text>
              </Pressable>
            )}
          </View>

          <Text style={styles.hint}>
            Copia estos datos en el formato impreso. Lo marcado como "{ON_SITE}" se diligencia con el vehículo.
          </Text>

          {loading ? <ActivityIndicator style={{ marginVertical: 24 }} /> : sections.map(([title, rows]) => (
            <View key={title} style={styles.section}>
              <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
              {rows.map(([label, value, onSite]) => (
                <View key={label} style={styles.row}>
                  <Text style={styles.rowLabel}>{label}</Text>
                  {onSite
                    ? <Text style={styles.onSite}>{ON_SITE}</Text>
                    : <Text selectable style={[styles.rowValue, !value && styles.empty]}>{value || '—'}</Text>}
                </View>
              ))}
            </View>
          ))}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>CIERRE DE LA CAPTURA</Text>
            <Text style={styles.closeText}>
              Cuando el formato esté firmado (propietario, SIA y policía), tómale una foto. Agrega también fotos del vehículo.
            </Text>

            <View style={styles.photos}>
              <PhotoSlot
                label="Formato firmado"
                uri={formPhoto}
                onPress={async () => { const uri = await takePhoto(); if (uri) setFormPhoto(uri); }}
                onRemove={() => setFormPhoto(null)}
              />
              {vehiclePhotos.map((uri, i) => (
                <PhotoSlot
                  key={uri}
                  label={`Vehículo ${i + 1}`}
                  uri={uri}
                  onRemove={() => setVehiclePhotos(prev => prev.filter(p => p !== uri))}
                />
              ))}
              {vehiclePhotos.length < MAX_VEHICLE_PHOTOS && (
                <PhotoSlot
                  label="+ Foto del vehículo"
                  onPress={async () => { const uri = await takePhoto(); if (uri) setVehiclePhotos(prev => [...prev, uri]); }}
                />
              )}
            </View>

            {!!message && <Text style={styles.error}>{message}</Text>}
            {!enabled && (
              <Text style={styles.waitText}>Podrás marcarlo como capturado cuando el administrador habilite la captura.</Text>
            )}
            <Button
              title="Marcar como capturado"
              variant="success"
              onPress={finish}
              loading={saving}
              disabled={!enabled || !formPhoto}
            />
          </View>

          <Button title="Volver al escáner" variant="secondary" onPress={onClose} disabled={saving} style={{ marginTop: 12 }} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function PhotoSlot({ label, uri, onPress, onRemove }: {
  label: string; uri?: string | null; onPress?: () => void; onRemove?: () => void;
}) {
  return (
    <View style={styles.slotWrap}>
      <Pressable style={styles.slot} onPress={onPress} disabled={!onPress}>
        {uri
          ? <Image source={{ uri }} style={styles.slotImage} />
          : <Text style={styles.slotIcon}>📷</Text>}
      </Pressable>
      <Text style={styles.slotLabel} numberOfLines={1}>{label}</Text>
      {uri && onRemove && (
        <Pressable onPress={onRemove} hitSlop={8}><Text style={styles.slotRemove}>Quitar</Text></Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.primaryDark,
  },
  headerTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  content: { padding: 16, paddingBottom: 40 },
  banner: { borderRadius: 14, padding: 14, gap: 4 },
  bannerTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  bannerText: { color: '#fff', fontSize: 14 },
  bannerButton: { marginTop: 8, backgroundColor: '#fff', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  bannerButtonText: { color: colors.text, fontWeight: '800', fontSize: 15 },
  hint: { color: colors.muted, fontSize: 13, marginVertical: 12 },
  section: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 12 },
  sectionTitle: { color: colors.primary, fontWeight: '900', fontSize: 13, letterSpacing: 0.5, marginBottom: 8 },
  row: {
    flexDirection: 'row', gap: 12, paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  rowLabel: { width: 130, color: colors.muted, fontWeight: '600', fontSize: 14 },
  rowValue: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 16 },
  empty: { color: '#cbd5e1' },
  onSite: { flex: 1, color: '#b45309', fontStyle: 'italic', fontSize: 14 },
  closeText: { color: colors.text, fontSize: 14, marginBottom: 12 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  slotWrap: { width: 96, alignItems: 'center' },
  slot: {
    width: 96, height: 96, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.brandGray,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#f8fafc',
  },
  slotImage: { width: '100%', height: '100%' },
  slotIcon: { fontSize: 30 },
  slotLabel: { fontSize: 12, color: colors.muted, marginTop: 4 },
  slotRemove: { fontSize: 12, color: colors.danger, fontWeight: '700' },
  waitText: { color: '#b45309', fontSize: 13, marginBottom: 10 },
  error: { color: colors.danger, fontWeight: '700', marginBottom: 10 },
});
